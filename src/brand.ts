/** The small print version of a brand: one light look, solid colors. Colors are six hex digits. */
export interface Brand {
    name: string;
    headingFont: string;
    headingBold: boolean;
    bodyFont: string;
    codeFont: string;
    backupFont: string;
    text: string;
    heading: string;
    quiet: string;
    accent: string;
    accentText: string;
    dark: string;
    onDark: string;
    pale: string;
    codeBackground: string;
    border: string;
    logo: string;
    logoWidthInches: number;
    footer: string;
}

export const PLAIN_BRAND: Brand = {
    name: 'Plain',
    headingFont: 'Arial',
    headingBold: true,
    bodyFont: 'Arial',
    codeFont: 'Courier New',
    backupFont: 'Arial',
    text: '222222',
    heading: '111111',
    quiet: '666666',
    accent: '2F5FA8',
    accentText: '2F5FA8',
    dark: '1B2A41',
    onDark: 'FFFFFF',
    pale: 'E9EFF8',
    codeBackground: 'F1F2F4',
    border: 'D5D8DD',
    logo: '',
    logoWidthInches: 1.7,
    footer: '',
};

const COLOR_KEYS = ['text', 'heading', 'quiet', 'accent', 'accentText', 'dark', 'onDark', 'pale', 'codeBackground', 'border'] as const;
const TEXT_KEYS = ['name', 'headingFont', 'bodyFont', 'codeFont', 'backupFont', 'logo', 'footer'] as const;

const snake = (key: string): string => key.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function luminance(hex: string): number {
    const channel = (i: number): number => {
        const v = parseInt(hex.slice(i, i + 2), 16) / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

export function contrast(a: string, b: string): number {
    const [x, y] = [luminance(a), luminance(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Darken a color step by step until small text in it can be read on white. */
export function readableOnWhite(hex: string): string {
    let color = hex;
    for (let i = 0; i < 40 && contrast(color, 'FFFFFF') < 4.5; i++) {
        color = [0, 2, 4].map(at => Math.round(parseInt(color.slice(at, at + 2), 16) * 0.94).toString(16).padStart(2, '0')).join('').toUpperCase();
    }
    return color;
}

/** DESIGN.md lists colors as a map, or as a list of one-color maps. */
function colorNames(value: unknown): Map<string, string> {
    const names = new Map<string, string>();
    for (const part of Array.isArray(value) ? value as unknown[] : [value]) {
        if (!isRecord(part)) continue;
        for (const [name, color] of Object.entries(part)) if (typeof color === 'string') names.set(name, color);
    }
    return names;
}

function toHex(value: string): string | null {
    const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
    if (!match?.[1]) return null;
    const hex = match[1].length === 3 ? [...match[1]].map(c => c + c).join('') : match[1];
    return hex.toUpperCase();
}

/** Read a brand from a note's frontmatter. Null when it has no `print:` section. */
export function readBrand(frontmatter: unknown, fallbackName: string): { brand: Brand; warnings: string[] } | null {
    if (!isRecord(frontmatter) || !isRecord(frontmatter['print'])) return null;
    const print = frontmatter['print'];
    const named = new Map([...colorNames(frontmatter['colors']), ...colorNames(frontmatter['named_colors'])]);
    const brand: Brand = { ...PLAIN_BRAND, name: fallbackName };
    const warnings: string[] = [];

    for (const key of TEXT_KEYS) {
        const value = print[snake(key)];
        if (typeof value === 'string' && value.trim() !== '') brand[key] = value.trim();
    }
    for (const key of COLOR_KEYS) {
        const value = print[snake(key)];
        if (value === undefined || value === null) continue;
        // YAML reads an unquoted 123456 as a number.
        const raw = typeof value === 'number' ? String(value).padStart(6, '0') : value;
        const hex = typeof raw === 'string' ? toHex(named.get(raw) ?? raw) : null;
        if (hex === null) warnings.push(`${snake(key)} is not a color`);
        else brand[key] = hex;
    }
    if (print['accent_text'] === undefined) brand.accentText = readableOnWhite(brand.accent);
    if (typeof print['heading_bold'] === 'boolean') brand.headingBold = print['heading_bold'];
    const width = print['logo_width_inches'];
    if (typeof width === 'number' && width > 0 && width <= 6) brand.logoWidthInches = width;

    const pairs: [string, string, string][] = [
        ['text', brand.text, 'FFFFFF'], ['heading', brand.heading, 'FFFFFF'], ['quiet', brand.quiet, 'FFFFFF'],
        ['accent_text', brand.accentText, 'FFFFFF'], ['on_dark', brand.onDark, brand.dark], ['text on pale', brand.text, brand.pale],
    ];
    for (const [label, fg, bg] of pairs) if (contrast(fg, bg) < 4.5) warnings.push(`${label} is hard to read`);
    return { brand, warnings };
}

export const STARTER_BRAND = `---
print:
  name: My brand
  heading_font: Arial
  heading_bold: true
  body_font: Arial
  code_font: Courier New
  backup_font: Arial
  text: "#222222"
  heading: "#111111"
  quiet: "#666666"
  accent: "#2f5fa8"
  dark: "#1b2a41"
  on_dark: "#ffffff"
  pale: "#e9eff8"
  code_background: "#f1f2f4"
  border: "#d5d8dd"
  logo: ""
  logo_width_inches: 1.7
  footer: ""
---

Change the values above to match your brand. For the logo, use the path to a PNG or JPEG in this vault.
`;
