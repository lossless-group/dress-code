import { PluginSettingTab, type App, type SettingDefinitionItem } from 'obsidian';
import type DressCodePlugin from '../main';

export interface DressCodeSettings {
    brandFolder: string;
    defaultBrand: string;
    exportFolder: string;
    openAfterExport: boolean;
    downloadPictures: boolean;
}

export const DEFAULT_SETTINGS: DressCodeSettings = {
    brandFolder: 'Brands',
    defaultBrand: '',
    exportFolder: 'Exports',
    openAfterExport: true,
    downloadPictures: true,
};

const isKey = (key: string): key is keyof DressCodeSettings => Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key);

export class DressCodeSettingTab extends PluginSettingTab {
    constructor(app: App, readonly plugin: DressCodePlugin) {
        super(app, plugin);
    }

    getControlValue(key: string): unknown {
        return isKey(key) ? this.plugin.settings[key] : undefined;
    }

    async setControlValue(key: string, value: unknown): Promise<void> {
        if (!isKey(key)) return;
        const settings = this.plugin.settings as unknown as Record<string, unknown>;
        if (typeof DEFAULT_SETTINGS[key] === 'boolean') settings[key] = value === true;
        else {
            const text = typeof value === 'string' ? value.trim() : '';
            settings[key] = text === '' ? DEFAULT_SETTINGS[key] : text;
        }
        await this.plugin.saveSettings();
    }

    getSettingDefinitions(): SettingDefinitionItem[] {
        return [
            {
                name: 'Brand folder',
                desc: 'Each brand is a note in this folder. Run the command "Create a starter brand" to make one.',
                control: { type: 'folder', key: 'brandFolder', placeholder: DEFAULT_SETTINGS.brandFolder },
            },
            {
                name: 'Default brand',
                desc: 'The brand\'s name. Leave empty to be asked each time. A note can name its own with a "brand" property.',
                control: { type: 'text', key: 'defaultBrand', placeholder: 'Ask each time' },
            },
            {
                name: 'Save to',
                desc: 'A folder in this vault, or a full path such as ~/OneDrive/Documents.',
                control: { type: 'text', key: 'exportFolder', placeholder: DEFAULT_SETTINGS.exportFolder },
            },
            {
                name: 'Open the file when it is ready',
                control: { type: 'toggle', key: 'openAfterExport' },
            },
            {
                name: 'Download web pictures',
                desc: 'Puts pictures from web links into the file. When this is off, they are left out.',
                control: { type: 'toggle', key: 'downloadPictures' },
            },
        ];
    }
}
