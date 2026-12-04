export interface Picture { bytes: Uint8Array; type: 'png' | 'jpeg' | 'gif'; width: number; height: number }

/** Size of a PNG, JPEG, or GIF, read from its first bytes. Null for anything else. */
export function readPicture(bytes: Uint8Array): Picture | null {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length > 24 && view.getUint32(0) === 0x89504E47) {
        return { bytes, type: 'png', width: view.getUint32(16), height: view.getUint32(20) };
    }
    if (bytes.length > 10 && view.getUint32(0) === 0x47494638) {
        return { bytes, type: 'gif', width: view.getUint16(6, true), height: view.getUint16(8, true) };
    }
    if (bytes.length > 4 && view.getUint16(0) === 0xFFD8) {
        let at = 2;
        while (at + 9 < bytes.length) {
            if (bytes[at] !== 0xFF) return null;
            const marker = bytes[at + 1] ?? 0;
            if (marker === 0xFF) { at++; continue; }
            if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
                return { bytes, type: 'jpeg', width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
            }
            at += 2 + view.getUint16(at + 2);
        }
    }
    return null;
}
