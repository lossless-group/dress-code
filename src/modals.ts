import { Modal, Setting, SuggestModal, type App } from 'obsidian';
import type { Brand } from './brand';

export interface FoundBrand { brand: Brand; path: string; warnings: string[] }

class BrandModal extends SuggestModal<FoundBrand> {
    private chosen: FoundBrand | null = null;

    constructor(app: App, private readonly brands: FoundBrand[], private readonly done: (brand: FoundBrand | null) => void) {
        super(app);
        this.setPlaceholder('Choose a brand');
    }
    getSuggestions(query: string): FoundBrand[] {
        return this.brands.filter(b => b.brand.name.toLowerCase().includes(query.toLowerCase()));
    }
    renderSuggestion(found: FoundBrand, el: HTMLElement): void { el.setText(found.brand.name); }
    onChooseSuggestion(found: FoundBrand): void { this.chosen = found; }
    onClose(): void {
        // Obsidian can close before it reports the choice.
        window.setTimeout(() => { this.done(this.chosen); }, 0);
    }
}

class ReplaceModal extends Modal {
    private replace = false;

    constructor(app: App, private readonly file: string, private readonly done: (replace: boolean) => void) { super(app); }
    onOpen(): void {
        this.setTitle('Replace this file?');
        this.contentEl.createEl('p', { text: this.file });
        new Setting(this.contentEl)
            .addButton(b => b.setButtonText('Cancel').onClick(() => { this.close(); }))
            .addButton(b => b.setButtonText('Replace').setCta().onClick(() => { this.replace = true; this.close(); }));
    }
    onClose(): void { this.contentEl.empty(); this.done(this.replace); }
}

export const chooseBrand = (app: App, brands: FoundBrand[]): Promise<FoundBrand | null> => new Promise(done => { new BrandModal(app, brands, done).open(); });
export const confirmReplace = (app: App, file: string): Promise<boolean> => new Promise(done => { new ReplaceModal(app, file, done).open(); });
