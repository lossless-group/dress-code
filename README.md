# Dress Code

**Turn notes into Word documents that match your brand.**

You write a plain note. Dress Code makes a Word file with your logo, fonts, and colors.

## How to use it

1. Run **Create a starter brand**. This makes a note in your `Brands` folder.
2. Change its fonts, colors, logo, and footer.
3. Open any note and run **Export this note to Word**.

You don't need to install anything else. There's also a plain brand, so you can export right away.

## What your note becomes

| In your note | In Word |
|---|---|
| Title, subtitle, author, date | The top of the document |
| Wikilink | Plain words |
| Callout | A colored box |
| `[!hero]` callout | A dark banner |
| Quote | A pull quote |
| Highlight | A pale background |
| Footnote | A real Word footnote |
| Table | A table with a header in your brand color |
| Picture | The picture, with its description as a caption |
| `media` block | A link to the video |

## Make a brand

A brand is a note with a `print:` section:

```yaml
---
print:
  name: My brand
  heading_font: Arial
  body_font: Arial
  accent: "#2f5fa8"
  dark: "#1b2a41"
  pale: "#e9eff8"
  logo: logo.png
  footer: Confidential
---
```

If your accent color is too pale for small text, Dress Code uses a darker shade for the words. It also warns you about other colors that are hard to read.

If a font comes in many weights, name the exact one, such as `Inter SemiBold`, and set `heading_bold: false`.

Already have a `DESIGN.md`? Add a `print:` section. Its colors can use names from your `colors` or `named_colors` list.

To choose a brand for one note, add `brand: My brand` to its properties.

## Good to know

- **Desktop only.** The save folder can be outside your vault, such as OneDrive. Dress Code writes to that folder only, and it asks before replacing a file.
- **Internet:** it downloads pictures that your note links to on the web. You can turn this off. Nothing is uploaded, and there's no account or tracking.
- **Other people's fonts:** if a reader doesn't have your fonts, Word uses your backup font or picks another.
- **Not included:** notes embedded in other notes. Diagrams are shown as code.
- Tested in Word for Mac. Not yet tested in Word for Windows or Google Docs.

## Work on it

```bash
pnpm install
pnpm test
pnpm build
```

[The spec](context-v/specs/Turn-Notes-into-Branded-Documents.md) explains the design. Free to use for anything, under [the Unlicense](LICENSE).
