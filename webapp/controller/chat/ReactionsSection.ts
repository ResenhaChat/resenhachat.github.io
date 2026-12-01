import Fragment from "sap/ui/core/Fragment";
import Localization from "sap/base/i18n/Localization";
import JSONModel from "sap/ui/model/json/JSONModel";
import ToggleButton from "sap/m/ToggleButton";
import type Control from "sap/ui/core/Control";
import type Event from "sap/ui/base/Event";
import type { Button$PressEvent } from "sap/m/Button";
import type { ToggleButton$PressEvent } from "sap/m/ToggleButton";
import type CustomListItem from "sap/m/CustomListItem";
import type ResponsivePopover from "sap/m/ResponsivePopover";
import type SearchField from "sap/m/SearchField";
import type SegmentedButton from "sap/m/SegmentedButton";
import SegmentedButtonItem from "sap/m/SegmentedButtonItem";
import type Context from "sap/ui/model/odata/v4/Context";
import type Chat from "../Chat.controller";
import formatter from "../../model/formatter";
import { EMOJI_CATEGORIES, emojiName, emojisOfCategory, findEmoji, searchEmojis } from "../../util/emojiData";
import type { EmojiCategoryKey, EmojiEntry } from "../../util/emojiData";
import { loadRecentEmojis, rememberEmoji } from "../../util/recentEmojis";
import { attachLongPress } from "../../util/longPress";
import type { LongPress } from "../../util/longPress";

const RECENT_KEY = "recent";
const DEFAULT_CATEGORY: EmojiCategoryKey = "smileys";
const SEARCH_DEBOUNCE_MS = 150;
const QUICK_REACTIONS: { char: string; labelKey: string }[] = [
    { char: "👍", labelKey: "reactLike" },
    { char: "❤️", labelKey: "reactLove" },
    { char: "😂", labelKey: "reactLaugh" },
    { char: "😮", labelKey: "reactWow" },
    { char: "😢", labelKey: "reactSad" },
    { char: "🙏", labelKey: "reactThanks" }
];

interface PickerItem {
    char: string;
    name: string;
}

/**
 * Reações da mensagem: barra rápida (6 emojis + "+"), seletor completo com busca e categorias, e os chips abaixo da bolha.
 * Uma reação por pessoa: escolher outro emoji troca, o mesmo remove. Cliques ignorados enquanto há SetReaction em voo na mensagem.
 * O estado da barra e do seletor é só de UI (JSONModel).
 */
export default class ReactionsSection {

    public readonly formatter = formatter;

    private bar?: ResponsivePopover;

    private picker?: ResponsivePopover;

    /** Mensagem em que a barra ou o seletor foi aberto. */
    private target?: Context;

    /** Controle que ancorou a barra (botão da bolha ou item do menu): o seletor abre no mesmo lugar. */
    private anchor?: Control;

    /** Mensagens com SetReaction em voo: cliques nelas são ignorados até a reação ser relida. */
    private readonly pending = new Set<string>();

    private readonly chipLongPress = new WeakMap<ToggleButton, LongPress>();

    private searchTimer?: number;

    public constructor(private readonly controller: Chat) { }

    public destroy(): void {
        window.clearTimeout(this.searchTimer);
        this.bar?.destroy();
        this.picker?.destroy();
    }

    /** Botão de reagir da bolha (desktop): abre a barra presa à mensagem do próprio botão. */
    public onOpenBar = (event: Button$PressEvent): void => {
        const button = event.getSource();

        void this.openBar(button, button.getBindingContext() as Context);
    };

    /** Item "Reagir" do menu da mensagem (celular e toque longo). */
    public openFromMenu(anchor: Control, message: Context): void {
        void this.openBar(anchor, message);
    }

    /** Mensagem apagada com a barra ou o seletor abertos: os dois fecham. */
    public closeFor(messageId: string): void {
        if (this.target?.getProperty("ID") === messageId) {
            this.bar?.close();
            this.picker?.close();
        }
    }

    public onQuickPick = (event: ToggleButton$PressEvent): void => {
        this.bar?.close();
        void this.react(this.target, event.getSource().getText());
    };

    public onMore = (): void => {
        this.bar?.close();
        void this.openPicker();
    };

    /** O valor é gravado cru (permite espaço no meio do termo); o trim e a busca rodam com debounce. */
    public onSearch = (event: Event): void => {
        this.getPickerState().setProperty("/term", event.getSource<SearchField>().getValue());
        window.clearTimeout(this.searchTimer);
        this.searchTimer = window.setTimeout(() => this.refreshPickerItems(), SEARCH_DEBOUNCE_MS);
    };

    public onCategory = (event: Event): void => {
        this.getPickerState().setProperty("/category", event.getSource<SegmentedButton>().getSelectedKey());
        this.refreshPickerItems();
    };

    public onPickEmoji = (event: Button$PressEvent): void => {
        this.picker?.close();
        void this.react(this.target, event.getSource().getText());
    };

    /** Cria o chip de uma reação (factory do items de ReactionCounts); a minha reação vem do contexto pai, a mensagem. */
    public createChip = (id: string, context: Context): ToggleButton => {
        const message = context.getBinding().getContext() as Context;
        const chip = new ToggleButton(id, {
            text: "{Emoji} {Count}",
            type: "Transparent",
            press: this.onChipPress
        });

        chip.addStyleClass("rsChip");
        this.applyChipState(chip, context.getProperty("Emoji") as string, context.getProperty("Count") as number, message.getProperty("MyReaction") as string | null);
        this.chipLongPress.set(chip, attachLongPress(chip, () => this.openChipInfo(chip)));
        chip.attachBrowserEvent("contextmenu", (browserEvent: MouseEvent) => this.onChipContextMenu(browserEvent, chip));

        return chip;
    };

    /** Após relida a bolha: chip da minha reação pressionado, os outros não, e o nome acessível atualizado. */
    public syncChips(item: CustomListItem): void {
        const mine = ((item.getBindingContext() as Context | null)?.getProperty("MyReaction") as string | null | undefined) ?? null;

        item.findAggregatedObjects(true, (control) => control instanceof ToggleButton)
            .forEach((control) => this.syncChip(control as ToggleButton, mine));
    }

    private syncChip(chip: ToggleButton, mine: string | null): void {
        const context = chip.getBindingContext() as Context | null;

        this.applyChipState(chip, context?.getProperty("Emoji") as string, context?.getProperty("Count") as number, mine);
    }

    private applyChipState(chip: ToggleButton, emoji: string, count: number, mine: string | null): void {
        const isMine = emoji === mine;

        chip.setPressed(isMine);
        chip.setTooltip(this.chipTooltip(emoji, count, isMine));
    }

    /** Nome do emoji, contagem e, se for a minha, "você reagiu" (lido pelo leitor de tela e mostrado no hover). */
    private chipTooltip(emoji: string, count: number, isMine: boolean): string {
        const entry = findEmoji(emoji);
        const name = entry ? emojiName(entry, Localization.getLanguage()) : emoji;
        const text = this.controller.getText("reactionChipTooltip", [name, count]);

        return isMine ? `${text} · ${this.controller.getText("reactedByMe")}` : text;
    }

    /** A mensagem é o contexto pai da lista de reações do chip. */
    private messageOf(chip: ToggleButton): Context | undefined {
        return (chip.getBindingContext() as Context | null)?.getBinding().getContext() as Context | undefined;
    }

    private readonly onChipPress = (event: ToggleButton$PressEvent): void => {
        const chip = event.getSource();

        if (this.chipLongPress.get(chip)?.consume()) {
            return;
        }

        const emoji = (chip.getBindingContext() as Context | null)?.getProperty("Emoji") as string;

        void this.react(this.messageOf(chip), emoji);
    };

    /** Clique direito no chip abre Informações com as reações (o toque longo usa o mesmo caminho). */
    private onChipContextMenu(browserEvent: MouseEvent, chip: ToggleButton): void {
        browserEvent.preventDefault();
        this.openChipInfo(chip);
    }

    private openChipInfo(chip: ToggleButton): void {
        const message = this.messageOf(chip);

        if (message) {
            void this.controller.info.open(message, message.getProperty("Sender/ID") === this.controller.getMyId());
        }
    }

    /** Toggle da minha reação: o mesmo emoji remove, outro troca. Clique com reação em voo na mesma mensagem é ignorado. */
    private async react(message: Context | undefined, emoji: string): Promise<void> {
        if (!message || !emoji) {
            return;
        }

        const messageId = message.getProperty("ID") as string;

        if (this.pending.has(messageId)) {
            return;
        }

        const mine = message.getProperty("MyReaction") as string | null;

        this.pending.add(messageId);

        try {
            await this.sendReaction(messageId, mine === emoji ? "" : emoji);
            await this.controller.messages.refreshReaction(messageId);
        } finally {
            this.pending.delete(messageId);
        }
    }

    /** Só grava o emoji recente com sucesso; erro mostra aviso e a bolha é relida de qualquer jeito. */
    private async sendReaction(messageId: string, reaction: string): Promise<void> {
        try {
            await this.controller.getChatService().setReaction(messageId, reaction);

            if (reaction) {
                rememberEmoji(reaction);
            }
        } catch (error) {
            await this.controller.handleError(error, "reactionError");
        }
    }

    private async openBar(anchor: Control, message: Context): Promise<void> {
        this.target = message;
        this.anchor = anchor;
        this.bar ??= await this.loadPopover("ReactionBar", "reaction", { quick: [] });
        (this.bar.getModel("reaction") as JSONModel).setProperty("/quick", this.quickReactions(message));
        this.bar.openBy(anchor);
    }

    /** Os 6 rápidos marcados conforme a minha reação atual. */
    private quickReactions(message: Context): { char: string; label: string; pressed: boolean }[] {
        const mine = message.getProperty("MyReaction") as string | null;

        return QUICK_REACTIONS.map((quick) => ({
            char: quick.char,
            label: this.controller.getText(quick.labelKey),
            pressed: quick.char === mine
        }));
    }

    private async openPicker(): Promise<void> {
        if (!this.picker) {
            this.picker = await this.loadPopover("EmojiPicker", "picker", { term: "", category: RECENT_KEY, categories: [], items: [] });
            this.bindCategories();
        }

        const category = loadRecentEmojis().length ? RECENT_KEY : DEFAULT_CATEGORY;

        this.getPickerState().setProperty("/categories", this.categories());
        this.getPickerState().setProperty("/term", "");
        this.getPickerState().setProperty("/category", category);
        this.getCategoriesControl().setSelectedKey(category);
        this.refreshPickerItems();

        if (this.anchor) {
            this.picker.openBy(this.anchor);
        }
    }

    private async loadPopover(name: string, modelName: string, state: object): Promise<ResponsivePopover> {
        const view = this.controller.getView();
        const popover = await Fragment.load({
            id: view?.getId(),
            name: `apps.dflc.resenha.view.fragments.${name}`,
            controller: this
        }) as ResponsivePopover;

        popover.setModel(new JSONModel(state), modelName);
        view?.addDependent(popover);

        return popover;
    }

    private getPickerState(): JSONModel {
        return this.picker?.getModel("picker") as JSONModel;
    }

    /** Abas de categoria: o template fica no controller (o XML não aceita template com items bindado). */
    private bindCategories(): void {
        this.getCategoriesControl().bindAggregation("items", {
            path: "picker>/categories",
            template: new SegmentedButtonItem({ key: "{picker>key}", text: "{picker>text}", tooltip: "{picker>tooltip}" })
        });
    }

    private getCategoriesControl(): SegmentedButton {
        return this.controller.getFragmentControl<SegmentedButton>("emojiCategories");
    }

    private refreshPickerItems(): void {
        this.getPickerState().setProperty("/items", this.pickerItems());
    }

    /** Com termo: busca em todas as categorias (sem espaços nas pontas). Sem termo: a categoria escolhida ("Recentes" lê o localStorage). */
    private pickerItems(): PickerItem[] {
        const term = (this.getPickerState().getProperty("/term") as string).trim();
        const category = this.getPickerState().getProperty("/category") as string;

        if (term) {
            return searchEmojis(term).map((entry) => this.toItem(entry));
        }

        if (category === RECENT_KEY) {
            return loadRecentEmojis().map((char) => this.recentItem(char));
        }

        return emojisOfCategory(category as EmojiCategoryKey).map((entry) => this.toItem(entry));
    }

    private categories(): { key: string; text: string; tooltip: string }[] {
        const recent = this.controller.getText("emojiCatRecent");

        return [
            { key: RECENT_KEY, text: "🕘", tooltip: recent },
            ...EMOJI_CATEGORIES.map((category) => ({ key: category.key, text: category.glyph, tooltip: this.controller.getText(category.labelKey) }))
        ];
    }

    private toItem(entry: EmojiEntry): PickerItem {
        return { char: entry.char, name: emojiName(entry, Localization.getLanguage()) };
    }

    private recentItem(char: string): PickerItem {
        const entry = findEmoji(char);

        return entry ? this.toItem(entry) : { char, name: char };
    }

}
