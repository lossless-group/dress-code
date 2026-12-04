import { shell } from 'electron';
import { access, mkdir, writeFile } from 'fs/promises';
import { homedir } from 'os';
import { isAbsolute, join } from 'path';
import { FileSystemAdapter, Notice, Plugin, normalizePath, parseYaml, TFile } from 'obsidian';
import { PLAIN_BRAND, readBrand, STARTER_BRAND } from './src/brand';
import { makeDocx } from './src/docx';
import { chooseBrand, confirmReplace, type FoundBrand } from './src/modals';
import { pictureLoader } from './src/pictures';
import { DEFAULT_SETTINGS, DressCodeSettingTab, type DressCodeSettings } from './src/settings';

function frontmatterOf(text: string): Record<string, unknown> {
    const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
    const parsed: unknown = match?.[1] ? parseYaml(match[1]) : null;
    return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : {};
}

function words(value: unknown): string {
    if (typeof value === 'string') return value.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').trim();
    if (typeof value === 'number') return String(value);
    if (Array.isArray(value)) return value.map(v => words(v)).filter(v => v !== '').join(', ');
    return '';
}

const firstOf = (data: Record<string, unknown>, ...keys: string[]): string => keys.map(k => words(data[k])).find(v => v !== '') ?? '';
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

export default class DressCodePlugin extends Plugin {
    declare settings: DressCodeSettings;
    private busy = false;

    async onload(): Promise<void> {
        this.settings = { ...DEFAULT_SETTINGS, ...(await this.loadData()) as Partial<DressCodeSettings> | null };
        this.addSettingTab(new DressCodeSettingTab(this.app, this));
        this.addCommand({
            id: 'export-word',
            name: 'Export this note to Word',
            checkCallback: checking => {
                const file = this.app.workspace.getActiveFile();
                if (file?.extension !== 'md') return false;
                if (!checking) void this.export(file);
                return true;
            },
        });
        this.addCommand({ id: 'create-brand', name: 'Create a starter brand', callback: () => { void this.createBrand(); } });
        this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
            if (!(file instanceof TFile) || file.extension !== 'md') return;
            menu.addItem(item => item.setTitle('Export to Word').setIcon('file-output').onClick(() => { void this.export(file); }));
        }));
    }

    async saveSettings(): Promise<void> { await this.saveData(this.settings); }

    private async brands(): Promise<FoundBrand[]> {
        const { adapter } = this.app.vault;
        const folder = normalizePath(this.settings.brandFolder);
        const found: FoundBrand[] = [];
        if (await adapter.exists(folder)) {
            for (const path of (await adapter.list(folder)).files.filter(f => f.endsWith('.md'))) {
                const name = path.split('/').pop()?.replace(/\.md$/, '') ?? path;
                try {
                    const read = readBrand(frontmatterOf(await adapter.read(path)), name);
                    if (read) found.push({ ...read, path });
                } catch (error) {
                    new Notice(`Dress Code could not read the brand "${name}": ${message(error)}`);
                }
            }
        }
        if (!found.some(f => f.brand.name.toLowerCase() === 'plain')) found.push({ brand: PLAIN_BRAND, path: '', warnings: [] });
        return found;
    }

    private async pickBrand(named: string): Promise<FoundBrand | null> {
        const all = await this.brands();
        const wanted = named || this.settings.defaultBrand;
        const match = all.find(f => f.brand.name.toLowerCase() === wanted.toLowerCase() || f.path.endsWith(`/${wanted}.md`));
        if (wanted !== '' && match) return match;
        if (wanted !== '') new Notice(`No brand is named "${wanted}".`);
        const [only] = all;
        return all.length === 1 && only ? only : chooseBrand(this.app, all);
    }

    private async export(file: TFile): Promise<void> {
        if (this.busy) { new Notice('An export is already running.'); return; }
        this.busy = true;
        let working: Notice | null = null;
        try {
            const text = await this.app.vault.read(file);
            const data = frontmatterOf(text);
            const found = await this.pickBrand(words(data['brand']));
            if (!found) return;
            const { brand } = found;
            const target = this.targetFor(`${file.basename}.docx`);
            if (await target.exists() && !await confirmReplace(this.app, target.label)) return;

            working = new Notice('Making your Word file…', 0);
            const loadPicture = pictureLoader(this.app, file.path, this.settings.downloadPictures);
            const logo = brand.logo === '' ? null : await pictureLoader(this.app, found.path, this.settings.downloadPictures)(brand.logo);
            const result = await makeDocx(text, {
                brand, logo, loadPicture,
                info: {
                    title: firstOf(data, 'title') || file.basename,
                    subtitle: firstOf(data, 'subtitle', 'lede'),
                    author: firstOf(data, 'authors', 'author'),
                    date: firstOf(data, 'date'),
                },
            });
            await target.write(result.bytes);

            const warnings = [...found.warnings, ...result.warnings];
            if (brand.logo !== '' && !logo) warnings.push('The logo was not found');
            working.hide();
            new Notice([`Saved ${target.label}`, ...warnings.slice(0, 6)].join('\n'), warnings.length > 0 ? 12000 : 5000);
            if (this.settings.openAfterExport) {
                const problem = await shell.openPath(target.fullPath);
                if (problem !== '') new Notice(`Could not open the file: ${problem}`);
            }
        } catch (error) {
            console.error('Dress Code export failed', error);
            new Notice(`Export failed: ${message(error)}`, 10000);
        } finally {
            working?.hide();
            this.busy = false;
        }
    }

    /** Where the file goes: inside the vault, or anywhere on the computer. */
    private targetFor(name: string): { label: string; fullPath: string; exists(): Promise<boolean>; write(bytes: Uint8Array): Promise<void> } {
        const setting = this.settings.exportFolder;
        const folder = /^~(?=[/\\]|$)/.test(setting) ? join(homedir(), setting.slice(1)) : setting;
        if (isAbsolute(folder)) {
            const fullPath = join(folder, name);
            return {
                label: fullPath, fullPath,
                exists: () => access(fullPath).then(() => true, () => false),
                write: async bytes => { await mkdir(folder, { recursive: true }); await writeFile(fullPath, bytes); },
            };
        }
        const { adapter } = this.app.vault;
        if (!(adapter instanceof FileSystemAdapter)) throw new Error('This vault is not a folder on this computer.');
        const inVault = normalizePath(folder);
        if (inVault.split('/').includes('..')) throw new Error('Choose a folder inside the vault, or a full path.');
        const path = normalizePath(`${inVault}/${name}`);
        return {
            label: path, fullPath: adapter.getFullPath(path),
            exists: () => adapter.exists(path),
            write: async bytes => {
                if (!await adapter.exists(inVault)) await adapter.mkdir(inVault);
                await adapter.writeBinary(path, bytes.slice().buffer);
            },
        };
    }

    private async createBrand(): Promise<void> {
        try {
            const { adapter } = this.app.vault;
            const folder = normalizePath(this.settings.brandFolder);
            if (!await adapter.exists(folder)) await adapter.mkdir(folder);
            let path = normalizePath(`${folder}/My brand.md`);
            for (let n = 2; await adapter.exists(path); n++) path = normalizePath(`${folder}/My brand ${n}.md`);
            await this.app.vault.create(path, STARTER_BRAND);
            await this.app.workspace.openLinkText(path, '', false);
        } catch (error) {
            new Notice(`Could not create the brand: ${message(error)}`);
        }
    }
}
