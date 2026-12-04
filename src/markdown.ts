import type { Nodes, Root } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';

/** Remove frontmatter and %%comments%%, and mark :::label blocks, leaving code alone. */
export function prepare(source: string): string {
    const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '');
    let fence = '';
    let comment = false;
    const out: string[] = [];
    for (const line of body.split(/\r?\n/)) {
        const mark = /^\s*(?:>\s*)*(`{3,}|~{3,})(.*)$/.exec(line);
        if (!comment && mark?.[1]) {
            if (fence === '') fence = mark[1];
            else if (mark[1][0] === fence[0] && mark[1].length >= fence.length && mark[2]?.trim() === '') fence = '';
            out.push(line);
            continue;
        }
        if (fence !== '') { out.push(line); continue; }
        // Odd parts are inline code. A comment can start and end on different lines.
        let kept = '';
        for (const [i, part] of line.split(/(`+[^`]*`+)/).entries()) {
            if (i % 2 === 1) { if (!comment) kept += part; continue; }
            for (const [j, piece] of part.split('%%').entries()) {
                if (j > 0) comment = !comment;
                if (!comment) kept += piece;
            }
        }
        const directive = /^\s*:{3,}\s*(.*)$/.exec(kept);
        if (directive) {
            const name = /^\{?\.?([\w-]+)/.exec(directive[1] ?? '')?.[1] ?? '';
            out.push('', name === 'label' ? '<!--dress:label-->' : '<!--dress:end-->', '');
        } else out.push(kept);
    }
    return out.join('\n');
}

export function parse(markdown: string): Root {
    return fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
}

/** An embed such as ![[picture.png|300]]. Markdown has no node for it. */
export const EMBED = /!\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\\?\|([^\]]*))?\]\]/g;
const WIKILINK = /\[\[([^\]|]+?)(?:\\?\|([^\]]+))?\]\]/g;

export function wikilinksToText(text: string): string {
    return text.replace(WIKILINK, (_all, target: string, alias?: string) => {
        if (alias) return alias;
        const [path = '', heading] = target.split('#');
        const name = path.split('/').pop() ?? path;
        const part = heading?.replace(/^\^/, '');
        return name === '' ? part ?? '' : name;
    });
}

export function plainText(node: Nodes): string {
    if ('value' in node) return node.type === 'html' ? '' : node.value;
    if ('children' in node) return node.children.map(child => plainText(child)).join('');
    return '';
}
