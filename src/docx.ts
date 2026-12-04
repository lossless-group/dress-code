import { strToU8, zipSync } from 'fflate';
import type { Blockquote, BlockContent, DefinitionContent, FootnoteDefinition, Image, List, Nodes, PhrasingContent, RootContent, Table } from 'mdast';
import type { Brand } from './brand';
import type { Picture } from './images';
import { EMBED, parse, plainText, prepare, wikilinksToText } from './markdown';
import { esc, fontTableXml, stylesXml, W } from './styles';

export interface DocumentInfo { title: string; subtitle: string; author: string; date: string }
export interface Options {
    info: DocumentInfo;
    brand: Brand;
    logo: Picture | null;
    /** Get a picture by web address or by name. Null when it can't be found or used. */
    loadPicture(source: string): Promise<Picture | null>;
}
export interface Result { bytes: Uint8Array; warnings: string[] }

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS = `${W} xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"`;
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const EMU = 914400;
const PAGE_WIDTH = 6.5; // inches between the margins
const PAGE_TWIPS = PAGE_WIDTH * 1440;

interface Marks { bold?: boolean; italic?: boolean; strike?: boolean; style?: string; highlight?: boolean; plain?: boolean }
interface Place { style: string; listLevel: number; numId?: number; width: number }

const PICTURE_FILE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
const isWeb = (url: string): boolean => /^(https?:|mailto:)/i.test(url);

/** Relationships (links and pictures) for one part of the file. */
class Rels {
    private items: string[] = [];
    add(type: string, target: string, external = false): string {
        const id = `rId${this.items.length + 1}`;
        this.items.push(`<Relationship Id="${id}" Type="${R}/${type}" Target="${esc(target)}"${external ? ' TargetMode="External"' : ''}/>`);
        return id;
    }
    xml(): string { return `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.items.join('')}</Relationships>`; }
}

class Writer {
    readonly warnings = new Set<string>();
    readonly media = new Map<string, Uint8Array>();
    readonly body = new Rels();
    readonly noteRels = new Rels();
    private rels = this.body;
    private readonly footnotes = new Map<string, FootnoteDefinition>();
    private readonly definitions = new Map<string, string>();
    private readonly footnoteIds = new Map<string, number>();
    readonly footnoteXml: string[] = [];
    private lists: { numId: number; start: number; ordered: boolean }[] = [];
    private drawingId = 0;
    private highlighting = false;

    constructor(private readonly o: Options) {}

    run(text: string, m: Marks = {}): string {
        if (text === '') return '';
        const style = m.style ?? (m.highlight ? 'Highlight' : '');
        const props = (style ? `<w:rStyle w:val="${style}"/>` : '') + (m.bold ? '<w:b/><w:bCs/>' : '') + (m.italic ? '<w:i/><w:iCs/>' : '') + (m.strike ? '<w:strike/>' : '')
            + (m.highlight && m.style ? `<w:shd w:val="clear" w:color="auto" w:fill="${this.o.brand.pale}"/>` : '');
        const inner = text.split('\n').map(line => line.split('\t').map(bit => `<w:t xml:space="preserve">${esc(bit)}</w:t>`).join('<w:tab/>')).join('<w:br/>');
        return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${inner}</w:r>`;
    }

    para(style: string, runs: string, extra = ''): string {
        return `<w:p><w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>${runs}</w:p>`;
    }

    drawing(p: Picture, rels: Rels, widthInches: number, alt: string, fileDir = 'media'): string {
        const n = ++this.drawingId;
        const file = `${fileDir}/image${n}.${p.type}`;
        this.media.set(`word/${file}`, p.bytes);
        const id = rels.add('image', file);
        const cx = Math.round(widthInches * EMU);
        const cy = Math.round(cx * p.height / Math.max(p.width, 1));
        return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}" descr="${esc(alt)}"/>`
            + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="Picture ${n}"/><pic:cNvPicPr/></pic:nvPicPr>`
            + `<pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    }

    private async picture(source: string, alt: string, place: Place, width?: number): Promise<string> {
        const p = await this.o.loadPicture(source);
        if (!p || p.width < 1 || p.height < 1) {
            this.warnings.add(`Picture left out: ${source}`);
            return this.run(alt === '' ? '[Picture]' : `[${alt}]`, { italic: true });
        }
        let w = Math.min((width ?? p.width) / 96, place.width);
        // Never taller than a page.
        w = Math.min(w, 8 * p.width / p.height);
        return this.drawing(p, this.rels, w, alt);
    }

    private linkRun(url: string, inner: string): string {
        return `<w:hyperlink r:id="${this.rels.add('hyperlink', url, true)}" w:history="1">${inner}</w:hyperlink>`;
    }

    private async text(value: string, m: Marks, place: Place): Promise<string> {
        let out = '';
        let last = 0;
        for (const match of value.matchAll(EMBED)) {
            out += this.words(value.slice(last, match.index), m);
            last = match.index + match[0].length;
            const target = (match[1] ?? '').trim();
            if (PICTURE_FILE.test(target)) {
                const size = /^(\d+)(?:x\d+)?$/.exec((match[2] ?? '').trim());
                out += await this.picture(target, size ? '' : match[2] ?? '', place, size ? Number(size[1]) : undefined);
            } else {
                this.warnings.add(`Not included: ${target}`);
                out += this.run(match[2] ?? target.split('/').pop() ?? target, { ...m, italic: true });
            }
        }
        return out + this.words(value.slice(last), m);
    }

    /** Text with ==highlights==, which can open in one piece of text and close in another. */
    private words(value: string, m: Marks): string {
        const linked = wikilinksToText(value.replace(/\r?\n/g, ' '));
        if (m.plain) return this.run(linked, m);
        return linked.split('==').map((piece, i) => {
            if (i > 0) this.highlighting = !this.highlighting;
            return this.run(piece, this.highlighting ? { ...m, highlight: true } : m);
        }).join('');
    }

    async inline(nodes: PhrasingContent[], place: Place, m: Marks = {}): Promise<string> {
        // An odd number of == marks, or one with spaces around it, is not a highlight.
        if (m.plain === undefined) {
            const all = nodes.map(n => n.type === 'inlineCode' ? '' : plainText(n)).join('');
            const marks = all.split('==').length - 1;
            m = { ...m, plain: marks === 0 || marks % 2 === 1 || /(^|\s)==(\s|$)|===/.test(all) };
            this.highlighting = false;
        }
        let out = '';
        for (const n of nodes) {
            switch (n.type) {
                case 'text': out += await this.text(n.value, m, place); break;
                case 'strong': out += await this.inline(n.children, place, { ...m, bold: true }); break;
                case 'emphasis': out += await this.inline(n.children, place, { ...m, italic: true }); break;
                case 'delete': out += await this.inline(n.children, place, { ...m, strike: true }); break;
                case 'inlineCode': out += this.run(n.value, { ...m, style: 'CodeText' }); break;
                case 'break': out += '<w:r><w:br/></w:r>'; break;
                case 'html': if (/^<br\s*\/?>$/i.test(n.value)) out += '<w:r><w:br/></w:r>'; break;
                case 'link': case 'linkReference': {
                    const url = n.type === 'link' ? n.url : this.definitions.get(n.identifier) ?? '';
                    const inner = await this.inline(n.children, place, isWeb(url) ? { ...m, style: 'Hyperlink' } : m);
                    out += isWeb(url) && !inner.includes('<w:hyperlink') ? this.linkRun(url, inner) : inner;
                    break;
                }
                case 'image': out += await this.image(n, place); break;
                case 'imageReference': {
                    const url = this.definitions.get(n.identifier);
                    if (url !== undefined) out += await this.image({ type: 'image', url, alt: n.alt ?? '' }, place);
                    break;
                }
                case 'footnoteReference': out += this.footnote(n.identifier); break;
            }
        }
        return out;
    }

    private async image(n: Image, place: Place): Promise<string> {
        // Obsidian writes a width after the description: ![A chart|300](chart.png)
        const size = /^(.*?)\|?(\d+)(?:x\d+)?$/.exec(n.alt ?? '');
        const sized = size !== null && (n.alt ?? '').includes('|') || /^\d+$/.test(n.alt ?? '');
        return this.picture(n.url, sized ? size?.[1] ?? '' : n.alt ?? '', place, sized ? Number(size?.[2]) : undefined);
    }

    private footnote(id: string): string {
        if (!this.footnotes.has(id)) return this.run(`[${id}]`);
        let n = this.footnoteIds.get(id);
        if (n === undefined) {
            n = this.footnoteIds.size + 1;
            this.footnoteIds.set(id, n);
        }
        return `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${n}"/></w:r>`;
    }

    async document(markdown: string): Promise<string> {
        const root = parse(prepare(markdown));
        const collect = (node: Nodes): void => {
            if (node.type === 'footnoteDefinition') this.footnotes.set(node.identifier, node);
            else if (node.type === 'definition') this.definitions.set(node.identifier, node.url);
            if ('children' in node) for (const child of node.children) collect(child);
        };
        collect(root);

        const { title, subtitle, author, date } = this.o.info;
        let out = title ? this.para('Title', this.run(title)) : '';
        if (subtitle) out += this.para('Subtitle', this.run(subtitle));
        if (author) out += this.para('Byline', this.run(author));
        if (date) out += this.para('Byline', this.run(date));
        const blocks = [...root.children];
        const first = blocks.find(b => b.type !== 'definition' && b.type !== 'html');
        // Don't print the title twice.
        if (first?.type === 'heading' && first.depth === 1 && plainText(first).trim() === title.trim()) blocks.splice(blocks.indexOf(first), 1);
        out += await this.blocks(blocks, { style: 'BodyText', listLevel: -1, width: PAGE_WIDTH });

        // A footnote can mention another one, so this set can grow while we loop.
        this.rels = this.noteRels;
        for (const [id, n] of this.footnoteIds) {
            const inner = await this.blocks(this.footnotes.get(id)?.children ?? [], { style: 'FootnoteText', listLevel: -1, width: PAGE_WIDTH });
            const mark = '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>';
            const withMark = inner.startsWith('<w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr>') ? inner.replace('</w:pPr>', `</w:pPr>${mark}`) : this.para('FootnoteText', mark) + inner;
            this.footnoteXml.push(`<w:footnote w:id="${n}">${withMark}</w:footnote>`);
        }
        this.rels = this.body;
        return out;
    }

    async blocks(nodes: (RootContent | BlockContent | DefinitionContent)[], place: Place): Promise<string> {
        let out = '';
        let label = false;
        for (const n of nodes) {
            if (n.type === 'html') {
                if (n.value.includes('dress:label')) label = true;
                else if (n.value.includes('dress:end')) label = false;
                else if (!/^\s*<!--/.test(n.value)) {
                    const bare = n.value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
                    this.warnings.add('HTML became plain text');
                    if (bare) out += this.para(place.style, this.run(bare));
                }
                continue;
            }
            out += await this.block(n, label ? { ...place, style: 'Label' } : place);
        }
        return out;
    }

    private async block(n: RootContent, place: Place): Promise<string> {
        switch (n.type) {
            case 'paragraph': return this.paragraph(n.children, place);
            case 'heading': return this.para(place.style === 'Callout' ? 'CalloutTitle' : `Heading${n.depth}`, await this.inline(n.children, place));
            case 'thematicBreak': return this.para('Rule', '', `<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="${this.o.brand.border}"/></w:pBdr>`);
            case 'list': return this.list(n, place);
            case 'blockquote': return this.quote(n, place);
            case 'table': return this.table(n, place);
            case 'code': return this.code(n.lang ?? '', n.value);
            default: return '';
        }
    }

    private async paragraph(children: PhrasingContent[], place: Place): Promise<string> {
        // A picture on its own gets its description as a caption.
        const [only] = children;
        if (children.length === 1 && only?.type === 'image' && place.listLevel < 0) {
            const runs = await this.image(only, place);
            const alt = (only.alt ?? '').replace(/\|?\d+(x\d+)?$/, '').trim();
            return this.para('Picture', runs) + (alt && runs.includes('<w:drawing>') ? this.para('Caption', this.run(alt)) : '');
        }
        return this.para(place.style, await this.inline(children, place));
    }

    private code(lang: string, value: string): string {
        if (lang === 'media' || lang === 'stenographer') {
            const url = /^\s*url:\s*["']?(\S+?)["']?\s*$/m.exec(value)?.[1] ?? '';
            if (isWeb(url)) return this.para('Caption', this.run('Watch or listen: ') + this.linkRun(url, this.run(url, { style: 'Hyperlink' })));
        }
        if (/^(mermaid|dataview|dataviewjs|base)$/.test(lang)) this.warnings.add(`Shown as code: ${lang}`);
        return this.para('CodeBlock', this.run(value));
    }

    private async list(n: List, place: Place): Promise<string> {
        const level = Math.min(place.listLevel + 1, 8);
        let numId = place.numId;
        const ordered = n.ordered === true;
        // Each ordered list counts on its own. Bullets can share.
        const known = this.lists.find(l => l.numId === numId);
        if (numId === undefined || ordered || known?.ordered !== ordered) {
            numId = this.lists.length + 1;
            this.lists.push({ numId, start: n.start ?? 1, ordered });
        }
        const style = place.style === 'BodyText' ? 'ListText' : place.style;
        let out = '';
        for (const item of n.children) {
            let firstDone = false;
            for (const child of item.children) {
                if (child.type === 'list') { out += await this.list(child, { ...place, style, listLevel: level, numId }); continue; }
                const inner = { ...place, style, listLevel: level, numId };
                if (child.type === 'paragraph') {
                    const box = item.checked === true ? '☑ ' : item.checked === false ? '☐ ' : '';
                    const runs = (firstDone ? '' : this.run(box)) + await this.inline(child.children, inner);
                    const num = firstDone ? `<w:ind w:left="${360 * (level + 1)}"/>` : `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`;
                    out += this.para(style, runs, num);
                } else {
                    if (!firstDone) out += this.para(style, '', `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`);
                    out += await this.block(child, inner);
                }
                firstDone = true;
            }
            if (item.children.length === 0) out += this.para(style, '', `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`);
        }
        return place.listLevel < 0 && style === 'ListText' ? out + this.para('Spacer', '') : out;
    }

    private async quote(n: Blockquote, place: Place): Promise<string> {
        const [first, ...rest] = n.children;
        const lead = first?.type === 'paragraph' ? first.children[0] : undefined;
        const kind = lead?.type === 'text' ? /^\[!([\w-]+)(?:\|[^\]]*)?\][+-]?[ \t]*/.exec(lead.value) : null;
        if (first?.type === 'paragraph' && lead?.type === 'text' && kind) {
            // The title is the first line; the rest of that paragraph is the body.
            const title: PhrasingContent[] = [];
            const body: PhrasingContent[] = [];
            let inBody = false;
            for (const child of [{ ...lead, value: lead.value.slice(kind[0].length) }, ...first.children.slice(1)]) {
                if (inBody) { body.push(child); continue; }
                if (child.type === 'break') { inBody = true; continue; }
                const cut = child.type === 'text' ? child.value.indexOf('\n') : -1;
                if (child.type === 'text' && cut >= 0) {
                    title.push({ ...child, value: child.value.slice(0, cut) });
                    body.push({ ...child, value: child.value.slice(cut + 1) });
                    inBody = true;
                } else title.push(child);
            }
            const name = (kind[1] ?? '').toLowerCase();
            const named = title.map(t => plainText(t)).join('').trim() !== '' || title.some(t => t.type === 'image');
            const blocks = [...(body.length > 0 ? [{ type: 'paragraph' as const, children: body }] : []), ...rest];
            if (name === 'hero') {
                let out = named ? this.para('DarkBlock', await this.inline(title, place)) : '';
                for (const b of blocks) out += b.type === 'paragraph' ? this.para('DarkBlock', await this.inline(b.children, place)) : await this.block(b, place);
                return out;
            }
            const heading = named ? await this.inline(title, place) : this.run(name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, ' '));
            const inner = { ...place, style: 'Callout', listLevel: -1, width: place.width - 0.35 };
            return this.box(this.para('CalloutTitle', heading) + await this.blocks(blocks, inner), place);
        }
        let out = '';
        for (const [i, child] of n.children.entries()) {
            const last = i === n.children.length - 1 && i > 0;
            const signed = last && child.type === 'paragraph' && /^\s*[—–-]\s*\S/.test(plainText(child));
            out += await this.block(child, { ...place, style: signed ? 'QuoteAttribution' : 'PullQuote', width: place.width - 0.3 });
        }
        return out;
    }

    /** One table cell, so lists and pictures stay inside the color. */
    private box(content: string, place: Place): string {
        const { accent, pale } = this.o.brand;
        const width = Math.round(place.width * 1440);
        return `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/><w:tblBorders><w:left w:val="single" w:sz="24" w:space="0" w:color="${accent}"/></w:tblBorders><w:tblLayout w:type="fixed"/>`
            + '<w:tblCellMar><w:top w:w="100" w:type="dxa"/><w:left w:w="200" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="200" w:type="dxa"/></w:tblCellMar></w:tblPr>'
            + `<w:tblGrid><w:gridCol w:w="${width}"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${pale}"/></w:tcPr>`
            // A cell must end with a paragraph.
            + `${content}${content.endsWith('</w:tbl>') ? this.para('Spacer', '') : ''}</w:tc></w:tr></w:tbl>${this.para('Spacer', '')}`;
    }

    private async table(n: Table, place: Place): Promise<string> {
        const { dark, border } = this.o.brand;
        const columns = Math.max(...n.children.map(r => r.children.length), 1);
        const total = Math.min(Math.round(place.width * 1440), PAGE_TWIPS);
        // Wider columns for longer text, within reason.
        const lengths = Array.from({ length: columns }, (_, c) => Math.min(40, Math.max(8, ...n.children.map(r => r.children[c] ? plainText(r.children[c]).length : 0))));
        const sum = lengths.reduce((a, b) => a + b, 0);
        const widths = lengths.map(l => Math.floor(total * l / sum));
        let rows = '';
        for (const [i, row] of n.children.entries()) {
            let cells = '';
            for (let c = 0; c < columns; c++) {
                const cell = row.children[c];
                const align = n.align?.[c];
                const jc = align && align !== 'left' ? `<w:jc w:val="${align}"/>` : '';
                const runs = cell ? await this.inline(cell.children, { ...place, width: (widths[c] ?? total) / 1440 - 0.2 }) : '';
                cells += `<w:tc><w:tcPr><w:tcW w:w="${widths[c] ?? 0}" w:type="dxa"/>${i === 0 ? `<w:shd w:val="clear" w:color="auto" w:fill="${dark}"/>` : ''}</w:tcPr>${this.para(i === 0 ? 'TableHeader' : 'TableCell', i === 0 ? runs.replace(/<w:rStyle w:val="(Hyperlink|CodeText)"\/>/g, '') : runs, jc)}</w:tc>`;
            }
            rows += `<w:tr><w:trPr><w:cantSplit/>${i === 0 ? '<w:tblHeader/>' : ''}</w:trPr>${cells}</w:tr>`;
        }
        return `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:tblBorders><w:bottom w:val="single" w:sz="4" w:space="0" w:color="${border}"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="${border}"/></w:tblBorders><w:tblLayout w:type="fixed"/>`
            + '<w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="110" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tblCellMar></w:tblPr>'
            + `<w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>${this.para('Spacer', '')}`;
    }

    numberingXml(): string {
        const bullets = ['•', '–', '•'];
        const formats = ['decimal', 'lowerLetter', 'lowerRoman'];
        const levels = (ordered: boolean): string => Array.from({ length: 9 }, (_, i) =>
            `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${ordered ? formats[i % 3] : 'bullet'}"/><w:lvlText w:val="${ordered ? `%${i + 1}.` : bullets[i % 3]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${360 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('');
        const abstract = (id: number, ordered: boolean): string => `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${levels(ordered)}</w:abstractNum>`;
        const nums = this.lists.map(l => `<w:num w:numId="${l.numId}"><w:abstractNumId w:val="${l.ordered ? 1 : 0}"/>`
            + (l.ordered ? Array.from({ length: 9 }, (_, i) => `<w:lvlOverride w:ilvl="${i}"><w:startOverride w:val="${l.start}"/></w:lvlOverride>`).join('') : '') + '</w:num>').join('');
        return `${XML}<w:numbering ${W}>${abstract(0, false)}${abstract(1, true)}${nums}</w:numbering>`;
    }
}

export async function makeDocx(markdown: string, options: Options): Promise<Result> {
    const { brand, logo, info } = options;
    const w = new Writer(options);
    const content = await w.document(markdown);

    const headerRels = new Rels();
    const header = logo && logo.width > 0 ? w.para('Header', w.drawing(logo, headerRels, brand.logoWidthInches, `${brand.name} logo`)) : w.para('Header', '');
    const page = '<w:r><w:tab/></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';
    const footer = w.para('Footer', w.run(brand.footer) + page, `<w:tabs><w:tab w:val="right" w:pos="${PAGE_TWIPS}"/></w:tabs>`);

    const [headerId, footerId] = [w.body.add('header', 'header1.xml'), w.body.add('footer', 'footer1.xml')];
    for (const part of ['styles', 'numbering', 'footnotes', 'fontTable', 'settings']) w.body.add(part, `${part}.xml`);
    const section = `<w:sectPr><w:headerReference w:type="default" r:id="${headerId}"/><w:footerReference w:type="default" r:id="${footerId}"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>`;

    const type = (part: string, name: string): string => `<Override PartName="/word/${part}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${name}+xml"/>`;
    const files: Record<string, string> = {
        '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
            + ['png', 'jpeg', 'gif'].map(t => `<Default Extension="${t}" ContentType="image/${t}"/>`).join('')
            + type('document', 'document.main') + type('styles', 'styles') + type('numbering', 'numbering') + type('footnotes', 'footnotes') + type('fontTable', 'fontTable') + type('settings', 'settings') + type('header1', 'header') + type('footer1', 'footer')
            + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>',
        '_rels/.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
        'docProps/core.xml': `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(info.title)}</dc:title><dc:creator>${esc(info.author)}</dc:creator></cp:coreProperties>`,
        'word/document.xml': `${XML}<w:document ${NS}><w:body>${content}${content.endsWith('</w:p>') ? '' : w.para('Spacer', '')}${section}</w:body></w:document>`,
        'word/_rels/document.xml.rels': w.body.xml(),
        'word/styles.xml': stylesXml(brand),
        'word/numbering.xml': w.numberingXml(),
        'word/footnotes.xml': `${XML}<w:footnotes ${NS}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${w.footnoteXml.join('')}</w:footnotes>`,
        'word/_rels/footnotes.xml.rels': w.noteRels.xml(),
        'word/fontTable.xml': fontTableXml(brand),
        'word/settings.xml': `${XML}<w:settings ${W}><w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
        'word/header1.xml': `${XML}<w:hdr ${NS}>${header}</w:hdr>`,
        'word/_rels/header1.xml.rels': headerRels.xml(),
        'word/footer1.xml': `${XML}<w:ftr ${NS}>${footer}</w:ftr>`,
    };
    const zip: Record<string, Uint8Array> = {};
    for (const [name, xml] of Object.entries(files)) zip[name] = strToU8(xml);
    for (const [name, bytes] of w.media) zip[name] = bytes;
    return { bytes: zipSync(zip), warnings: [...w.warnings] };
}
