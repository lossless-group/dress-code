import { normalizePath, requestUrl, TFile, type App } from 'obsidian';
import { readPicture, type Picture } from './images';

const TYPES: Record<string, string> = { svg: 'image/svg+xml', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif' };

/** Word can't show every kind of picture, so redraw the others as PNG. */
async function toPng(data: ArrayBuffer, type: string): Promise<Picture | null> {
    const url = URL.createObjectURL(new Blob([data], { type }));
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const width = image.naturalWidth || 800;
        const height = image.naturalHeight || 600;
        const scale = type === TYPES['svg'] ? Math.max(1, Math.min(4, 1600 / width)) : 1;
        const canvas = activeDocument.createElement('canvas');
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>(done => { canvas.toBlob(done, 'image/png'); });
        if (!blob) return null;
        return { bytes: new Uint8Array(await blob.arrayBuffer()), type: 'png', width, height };
    } finally {
        URL.revokeObjectURL(url);
    }
}

async function decode(data: ArrayBuffer, type: string): Promise<Picture | null> {
    return readPicture(new Uint8Array(data)) ?? (type.startsWith('image/') ? await toPng(data, type) : null);
}

function safeDecode(path: string): string {
    try { return decodeURIComponent(path); } catch { return path; }
}

export function pictureLoader(app: App, fromPath: string, download: boolean): (source: string) => Promise<Picture | null> {
    return async source => {
        try {
            if (/^https?:/i.test(source)) {
                if (!download) return null;
                const answer = await requestUrl({ url: source });
                const header = Object.entries(answer.headers).find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? '';
                return await decode(answer.arrayBuffer, header.split(';')[0]?.trim() ?? '');
            }
            const path = safeDecode(source).replace(/^\.\//, '');
            const type = TYPES[path.split('.').pop()?.toLowerCase() ?? ''] ?? '';
            const file = app.metadataCache.getFirstLinkpathDest(path, fromPath) ?? app.vault.getAbstractFileByPath(normalizePath(path));
            if (file instanceof TFile) return await decode(await app.vault.readBinary(file), type);
            // Folders linked into the vault can be missing from its index.
            const folder = fromPath.includes('/') ? fromPath.slice(0, fromPath.lastIndexOf('/') + 1) : '';
            for (const candidate of [normalizePath(folder + path), normalizePath(path)]) {
                if (!candidate.startsWith('..') && await app.vault.adapter.exists(candidate)) return await decode(await app.vault.adapter.readBinary(candidate), type);
            }
        } catch (error) {
            console.warn('Dress Code could not use a picture', error);
        }
        return null;
    };
}
