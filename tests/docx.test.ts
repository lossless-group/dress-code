import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { contrast, PLAIN_BRAND, readableOnWhite, readBrand } from '../src/brand';
import { makeDocx } from '../src/docx';
import { prepare } from '../src/markdown';

const png = { bytes: new Uint8Array([1]), type: 'png' as const, width: 200, height: 100 };
async function make(md: string, title = 'T') {
    const r = await makeDocx(md, { info: { title, subtitle: '', author: '', date: '' }, brand: PLAIN_BRAND, logo: null, loadPicture: async s => s.includes('missing') ? null : png });
    const files = Object.fromEntries(Object.entries(unzipSync(r.bytes)).map(([k, v]) => [k, strFromU8(v)]));
    return { doc: files['word/document.xml'] ?? '', files, warnings: r.warnings, text: (files['word/document.xml'] ?? '').replace(/<\/w:p>/g, '\n').replace(/<[^>]*>/g, '') };
}

test('wikilinks, comments and frontmatter', async () => {
    const { text } = await make('---\na: 1\n---\nSee [[Folder/Note|this]] and [[Folder/Other#Part]] %%secret%% `%%kept%%`\n\n%%\ngone\n%%\n\nend');
    assert.match(text, /See this and Other/); assert.doesNotMatch(text, /secret|gone|a: 1/); assert.match(text, /%%kept%%/);
});
test('escapes text and drops control characters', async () => {
    const { text, doc } = await make('A & B \\<tag> "q" \u0001x');
    assert.match(text, /A &amp; B &lt;tag&gt; &quot;q&quot; x/); assert.doesNotMatch(doc, /\u0001/);
});
test('highlights across bold, but not a == b', async () => {
    assert.match((await make('==a **b** c== d')).doc, /Highlight"\/><w:b\/>/);
    const plain = await make('if a == b or c == d');
    assert.doesNotMatch(plain.doc, /Highlight/); assert.match(plain.text, /a == b or c == d/);
});
test('callout with a list stays in one cell', async () => {
    const { doc, text } = await make('> [!note]- Why\n> body\n> - one\n> - two');
    assert.equal(doc.split('<w:tc>').length, 2); assert.match(text, /Why\nbody\none\ntwo/);
});
test('hero, quote attribution, label', async () => {
    const { doc } = await make('> [!hero] Big\n\n> Quote\n>\n> — Person\n\n::: label\nOur view\n:::\n\nafter');
    for (const s of ['DarkBlock', 'PullQuote', 'QuoteAttribution', 'Label']) assert.ok(doc.includes(`w:val="${s}"`), s);
    assert.match(doc, /BodyText"\/><\/w:pPr><w:r><w:t xml:space="preserve">after/);
});
test('footnotes, including one used twice', async () => {
    const { doc, files } = await make('a[^x] b[^x]\n\n[^x]: Source <https://e.com>');
    assert.equal(doc.split('footnoteReference w:id="1"').length, 3);
    assert.equal((files['word/footnotes.xml'] ?? '').split('w:id="1"').length, 2);
    assert.match(files['word/_rels/footnotes.xml.rels'] ?? '', /e\.com/);
});
test('each numbered list starts over', async () => {
    const { files } = await make('1. a\n2. b\n\ntext\n\n5. c');
    assert.match(files['word/numbering.xml'] ?? '', /startOverride w:val="5"/);
});
test('pictures: embed size, missing, caption', async () => {
    const r = await make('![[a.png|96]]\n\n![Cap](b.png)\n\n![[missing.png]]');
    assert.match(r.doc, /cx="914400" cy="457200"/); assert.match(r.text, /Cap/); assert.deepEqual(r.warnings, ['Picture left out: missing.png']);
});
test('table, media link and repeated title', async () => {
    const r = await make('# T\n\n| a | b |\n|--|--:|\n| [[x\\|y]] | 2 |\n\n```media\nurl: https://y.com/1\n```');
    assert.equal(r.text.match(/^T$/gm)?.length, 1); assert.match(r.doc, /w:jc w:val="right"/); assert.match(r.text, /Watch or listen: https:\/\/y.com\/1/); assert.match(r.text, /\ny\n/);
});
test('code is left alone', () => { assert.equal(prepare('```\n::: x\n%%y%%\n```'), '```\n::: x\n%%y%%\n```'); });
test('brand: names from DESIGN.md, safe colors, warnings', () => {
    assert.equal(readBrand({ a: 1 }, 'x'), null);
    const r = readBrand({ named_colors: [{ green: '#29a380' }], print: { accent: 'green', text: 'zzz', dark: '#123' } }, 'x');
    assert.equal(r?.brand.accent, '29A380'); assert.equal(r?.brand.dark, '112233'); assert.ok(contrast(r!.brand.accentText, 'FFFFFF') >= 4.5);
    assert.ok(r?.warnings.includes('text is not a color')); assert.equal(readableOnWhite('000000'), '000000');
});
