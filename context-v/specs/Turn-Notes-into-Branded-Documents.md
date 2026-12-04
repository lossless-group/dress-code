---
site_uuid: 9fcc683c-7b9b-441f-a374-2f1dbe5c14fe
hex_code: h2c9d3
title: "Turn Notes into Branded Documents"
lede: "Run one command on a note and get a Word file that looks like your brand."
publish: true
date_authored_initial_draft: 2026-12-03
date_authored_current_draft: 2026-12-03
date_created: 2026-12-03
date_modified: 2026-12-03
authors:
  - Michael Staton
augmented_with:
  - Claude Code on Claude Opus 5.5
type: spec
at_semantic_version: 0.0.0.1
status: Draft
tags:
  - Obsidian-Plugins
  - Brand-Kits
  - Word
---

## The problem

We write in Markdown. Many people we work with use Word, Google Docs, or InDesign. A plain export loses our brand.

Our brand kits can't be copied straight over. They have light, dark, and vibrant modes, gradients, glows, and web fonts. Documents understand much less.

## The answer

Shrink each brand kit to a small **print brand**, then use it to style the document.

```
note → clean up → Pandoc → Word file
                    ↑
DESIGN.md → print brand → Word template
```

## The print brand

One light version. Solid colors only.

| Part | Settings |
|---|---|
| Fonts | headings, body, code, and a backup for each |
| Text colors | main, headings, quiet, links, text on dark |
| Background colors | dark block, pale block, code block |
| Lines | accent, table border |
| Logo | one PNG for white paper |
| Footer | one line of text |

Most of this comes from `DESIGN.md`. People make the choices a computer can't, in a `print:` section of that same file. That section wins.

Three rules came from the test:

1. **Check that text is readable.** An accent that works on the web can be too pale for small print. Text needs a contrast of at least 4.5 to 1. If the accent fails, use a darker brand color and keep the accent for lines.
2. **Gradients become one solid color.** Use the darkest one.
3. **Name the exact font.** Word can get bold wrong when a font comes in many weights. Name the weight, such as "SemiBold".

## Styles

Every brand uses the same style names, so any template works with any note.

- **Text:** Title, Subtitle, Headings 1 to 3, Body, Label, Caption, Footnote, Code
- **Blocks:** Dark Block, Callout, Pull Quote, Quote Attribution
- **Tables:** Brand Table Header, Brand Table Cell
- **Inside a line:** Link, Highlight

## How Markdown changes

| In the note | In Word |
|---|---|
| Wikilink | Plain words |
| `[!hero]` callout | Dark block |
| Any other callout | Table with one cell, so lists stay inside the color |
| Highlight | Pale background |
| Footnote | Real Word footnote |
| `media` block | Link to the video |
| Image | Image with a caption |

## First version

- Computer only. Pandoc must be installed, and the plugin says so if it isn't.
- One command: **Export this note to Word**.
- Choose the brand and the folder. A synced OneDrive or Google Drive folder works, so there's nothing to sign in to.
- It never changes the note. It asks before replacing a file.
- It ships one plain brand, so it works without our brand kits.

## Later

1. **Google Docs:** open the Word file in Drive. Not tested yet.
2. **InDesign:** Pandoc can make an `.icml` file, but it carries style names only. A designer sets the look once. Not tested yet.
3. **Word to Markdown:** bring edits back.

## What we know

We tried one real brand. The logo, footer, headings, callouts, tables, quotes, links, and footnotes all looked right in Word for Mac.

We haven't tried Google Docs, InDesign, Windows, or a computer without the brand's fonts. Without those fonts, Word will pick others.

## Work to do

1. Remove the old Google Docs code.
2. Read `DESIGN.md` and its `print:` section.
3. Build the Word template from the print brand. The test used Python; the plugin must do it in TypeScript.
4. Clean up the note and run Pandoc.
5. Add the command and settings.
6. Test with a second brand, so we know it isn't built around just one.

## Done when

Two different brands export the same note. Both look right in Word, with no hand fixes.
