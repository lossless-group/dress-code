import type { Brand } from './brand';

export const esc = (s: string): string => s
    // Word refuses to open a file holding control characters.
    .replace(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

const fontXml = (font: string): string => {
    const f = esc(font);
    return `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/>`;
};

interface Look {
    font?: string; size?: number; color?: string; bold?: boolean; caps?: boolean; spacing?: number; fill?: string;
    before?: number; after?: number; line?: number; indent?: number; left?: string; box?: string; keep?: boolean; outline?: number;
}

// Element order inside w:pPr and w:rPr is fixed by the file format.
function paragraphProps(k: Look): string {
    let x = k.keep ? '<w:keepNext/><w:keepLines/>' : '';
    if (k.left ?? k.box) {
        const side = (name: string, color: string, size: number): string => `<w:${name} w:val="single" w:sz="${size}" w:space="8" w:color="${color}"/>`;
        x += '<w:pBdr>' + (k.box ? side('top', k.box, 4) : '') + side('left', k.left ?? k.box ?? '', k.left ? 24 : 4)
            + (k.box ? side('bottom', k.box, 4) + side('right', k.box, 4) : '') + '</w:pBdr>';
    }
    if (k.fill) x += `<w:shd w:val="clear" w:color="auto" w:fill="${k.fill}"/>`;
    x += `<w:spacing w:before="${(k.before ?? 0) * 20}" w:after="${(k.after ?? 0) * 20}" w:line="${Math.round((k.line ?? 1.2) * 240)}" w:lineRule="auto"/>`;
    if (k.indent !== undefined) x += `<w:ind w:left="${Math.round(k.indent * 1440)}" w:right="${Math.round(k.indent * 1440)}"/>`;
    if (k.outline !== undefined) x += `<w:outlineLvl w:val="${k.outline}"/>`;
    return `<w:pPr>${x}</w:pPr>`;
}

function runProps(k: Look): string {
    return '<w:rPr>' + (k.font ? fontXml(k.font) : '') + (k.bold === undefined ? '' : k.bold ? '<w:b/><w:bCs/>' : '<w:b w:val="0"/><w:bCs w:val="0"/>')
        + (k.caps ? '<w:caps/>' : '') + (k.color ? `<w:color w:val="${k.color}"/>` : '') + (k.spacing ? `<w:spacing w:val="${k.spacing}"/>` : '')
        + (k.size ? `<w:sz w:val="${k.size * 2}"/><w:szCs w:val="${k.size * 2}"/>` : '') + '</w:rPr>';
}

export function stylesXml(b: Brand): string {
    const para = (id: string, name: string, k: Look): string =>
        `<w:style w:type="paragraph" w:styleId="${id}"${BUILT_IN.has(id) ? '' : ' w:customStyle="1"'}><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:qFormat/>${paragraphProps(k)}${runProps(k)}</w:style>`;
    const char = (id: string, name: string, rPr: string): string =>
        `<w:style w:type="character" w:styleId="${id}"${BUILT_IN.has(id) ? '' : ' w:customStyle="1"'}><w:name w:val="${name}"/>${rPr}</w:style>`;
    const heading = { font: b.headingFont, bold: b.headingBold, color: b.heading, line: 1.1, keep: true };
    const body = { font: b.bodyFont, color: b.text };

    const parts = [
        para('Title', 'Title', { ...heading, size: 30, after: 6 }),
        para('Subtitle', 'Subtitle', { ...body, color: b.quiet, size: 13, after: 12, line: 1.3 }),
        para('Byline', 'Byline', { ...body, color: b.quiet, size: 9.5, after: 2 }),
        ...[[22, 22, 8], [16, 18, 6], [12.5, 12, 4], [11, 12, 4], [10.5, 10, 4], [10.5, 10, 4]].map(([size = 11, before = 10, after = 4], i) =>
            para(`Heading${i + 1}`, `heading ${i + 1}`, { ...heading, size, before, after, outline: i })),
        para('BodyText', 'Body Text', { ...body, size: 10.5, after: 8, line: 1.35 }),
        para('ListText', 'List Text', { ...body, size: 10.5, after: 4, line: 1.25 }),
        para('Label', 'Label', { ...body, color: b.accentText, size: 8.5, bold: true, caps: true, spacing: 30, before: 14, after: 2, keep: true }),
        para('CalloutTitle', 'Callout Title', { ...heading, size: 10.5, before: 2, after: 2, line: 1.3 }),
        para('Callout', 'Callout', { ...body, size: 10, after: 4, line: 1.35 }),
        para('DarkBlock', 'Dark Block', { ...heading, color: b.onDark, size: 17, before: 14, after: 16, line: 1.2, fill: b.dark, box: b.dark, indent: 0.15 }),
        para('PullQuote', 'Pull Quote', { font: b.headingFont, bold: false, color: b.heading, size: 14, before: 10, after: 4, line: 1.3, left: b.accent, indent: 0.15 }),
        para('QuoteAttribution', 'Quote Attribution', { ...body, color: b.quiet, size: 9, after: 12, indent: 0.15 }),
        para('CodeBlock', 'Code Block', { font: b.codeFont, color: b.text, size: 9, before: 6, after: 10, fill: b.codeBackground, indent: 0.1 }),
        para('Caption', 'caption', { ...body, color: b.quiet, size: 9, bold: false, before: 4, after: 10 }),
        para('Picture', 'Picture', { before: 14, after: 2, line: 1, keep: true }),
        para('FootnoteText', 'footnote text', { ...body, color: b.quiet, size: 8.5, after: 2 }),
        para('TableHeader', 'Brand Table Header', { ...body, color: b.onDark, size: 9.5, bold: true, keep: true }),
        para('TableCell', 'Brand Table Cell', { ...body, size: 9.5 }),
        para('Header', 'header', { size: 9, after: 12 }),
        para('Footer', 'footer', { ...body, color: b.quiet, size: 8 }),
        para('Spacer', 'Spacer', { size: 4, after: 4, line: 1 }),
        para('Rule', 'Rule', { size: 4, after: 10, line: 1 }),
        char('Hyperlink', 'Hyperlink', `<w:rPr><w:color w:val="${b.accentText}"/><w:u w:val="single"/></w:rPr>`),
        char('CodeText', 'Code Text', `<w:rPr>${fontXml(b.codeFont)}<w:color w:val="${b.accentText}"/></w:rPr>`),
        char('Highlight', 'Highlight', `<w:rPr><w:shd w:val="clear" w:color="auto" w:fill="${b.pale}"/></w:rPr>`),
        char('FootnoteReference', 'footnote reference', '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr>'),
        '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/></w:tblPr></w:style>',
    ];
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr>${fontXml(b.bodyFont)}<w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:rPrDefault></w:docDefaults>`
        + `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/>${runProps({ ...body, size: 10.5 })}</w:style>${parts.join('')}</w:styles>`;
}

const BUILT_IN = new Set(['Title', 'Subtitle', 'Heading1', 'Heading2', 'Heading3', 'Heading4', 'Heading5', 'Heading6', 'BodyText', 'Caption', 'FootnoteText', 'Header', 'Footer', 'Hyperlink', 'FootnoteReference']);

/** Tells Word which font to use when the brand's font is not installed. */
export function fontTableXml(b: Brand): string {
    const font = (name: string): string => `<w:font w:name="${esc(name)}"><w:altName w:val="${esc(b.backupFont)}"/></w:font>`;
    const names = [...new Set([b.headingFont, b.bodyFont])].filter(n => n !== b.backupFont);
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:fonts ${W}>${names.map(font).join('')}</w:fonts>`;
}
