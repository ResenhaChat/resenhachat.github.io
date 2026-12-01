import CoreElement from "sap/ui/core/Element";
import type Control from "sap/ui/core/Control";
import type CustomListItem from "sap/m/CustomListItem";
import type List from "sap/m/List";
import type Menu from "sap/m/Menu";
import type MenuItem from "sap/m/MenuItem";
import type { MenuItem$PressEvent } from "sap/m/MenuItem";
import type { Button$PressEvent } from "sap/m/Button";
import type TextArea from "sap/m/TextArea";
import type VBox from "sap/m/VBox";
import type Context from "sap/ui/model/odata/v4/Context";
import type Chat from "../Chat.controller";
import type { EditingState, ReplyState } from "../../Component";
import formatter from "../../model/formatter";
import MenuItemSync from "../../util/MenuItemSync";
import { isUnauthorized } from "../../util/errors";
import { EDIT_FIELDS } from "./MessagesSection";

const LONG_PRESS_MS = 450;
const MOVE_TOLERANCE_PX = 10;
const EDIT_WINDOW_MS = 15 * 60 * 1000;
const ITEM_SELECTOR = ".rsMsgItem";
const BUBBLE_SELECTOR = ".rsBubble";
const QUOTE_SELECTOR = ".rsQuote";
const QUOTE_KEYS = ["Enter", " "];
/** Alvos com gesto próprio (botão, mídia, áudio, visualização única): o toque longo não abre o menu neles. */
const OWN_GESTURE_TARGETS = "button, a, input, textarea, .sapMBtn, .sapMSlider, .rsMedia, .rsAudio, .rsViewOnce";

interface PressStart {
    x: number;
    y: number;
    bubble: HTMLElement;
}

/**
 * Ações da mensagem: menu da bolha (botão, toque longo, clique direito e teclado), resposta com citação, cópia e edição.
 * Resposta e edição são estado de UI (JSONModel "ui"); o texto editado vai pela action EditMessage.
 */
export default class MessageActionsSection {

    private readonly delegate = { onAfterRendering: () => this.bindGestures() };

    private gestureRoot?: HTMLElement;

    private menuItems?: MenuItemSync;

    private pressStart?: PressStart;

    private pressTimer?: number;

    /** Toque longo já abriu o menu: o contextmenu e o clique que o navegador disparam em seguida não repetem a ação. */
    private longPressFired = false;

    /** Controle que ancorou o último menu: a barra de reações abre no mesmo lugar. */
    private menuAnchor?: Control;

    public constructor(private readonly controller: Chat) { }

    public init(): void {
        this.getList().addEventDelegate(this.delegate);
    }

    public destroy(): void {
        this.cancelPress();
        this.unbindGestures();
        this.getList().removeEventDelegate(this.delegate);
        this.menuItems?.destroy();
    }

    /** Botão de ações da bolha: o menu recebe o contexto da mensagem. */
    public onOpenMenu = (event: Button$PressEvent): void => {
        const button = event.getSource();

        this.openMenu(button, button.getBindingContext() as Context);
    };

    public onReply = (event: MenuItem$PressEvent): void => {
        this.startReply(this.contextOf(event));
    };

    public onEdit = (event: MenuItem$PressEvent): void => {
        this.startEdit(this.contextOf(event));
    };

    public onCopy = (event: MenuItem$PressEvent): void => {
        void this.copy(this.contextOf(event));
    };

    public onForward = (event: MenuItem$PressEvent): void => {
        void this.controller.forward.open(this.contextOf(event).getProperty("ID") as string);
    };

    public onReact = (event: MenuItem$PressEvent): void => {
        if (this.menuAnchor) {
            this.controller.reactions.openFromMenu(this.menuAnchor, this.contextOf(event));
        }
    };

    public onInfo = (event: MenuItem$PressEvent): void => {
        void this.controller.info.open(this.contextOf(event), true);
    };

    public onReactions = (event: MenuItem$PressEvent): void => {
        void this.controller.info.open(this.contextOf(event), false);
    };

    public onDelete = (event: MenuItem$PressEvent): void => {
        void this.deleteForAll(this.contextOf(event));
    };

    public onCancelReply = (): void => {
        this.clearReply();
        this.focusInput();
    };

    public onCancelEdit = (): void => {
        this.cancelEdit();
        this.focusInput();
    };

    /** Esc no campo: sai da edição ou cancela a resposta, o que estiver ativo. */
    public cancelCurrent(): void {
        if (this.isEditing()) {
            this.onCancelEdit();
        } else if (this.getReplyId()) {
            this.onCancelReply();
        }
    }

    /** Troca de conversa: a resposta e a edição são da conversa anterior. */
    public resetForConversation(): void {
        this.cancelEdit();
        this.clearReply();
    }

    /** Mensagem apagada: sai da barra de resposta e da edição se for ela. */
    public forgetMessage(messageId: string): void {
        if (this.getReplyId() === messageId) {
            this.clearReply();
        }

        if ((this.controller.getUiModel().getProperty("/editing") as EditingState | null)?.id === messageId) {
            this.cancelEdit();
        }
    }

    public getReplyId(): string | undefined {
        return (this.controller.getUiModel().getProperty("/reply") as ReplyState | null)?.id;
    }

    /** Depois de enviar, limpa a resposta só se ela ainda é a que foi enviada (o usuário pode ter escolhido outra). */
    public forgetSentReply(sentReplyId: string | undefined): void {
        if (sentReplyId && this.getReplyId() === sentReplyId) {
            this.clearReply();
        }
    }

    public isEditing(): boolean {
        return this.controller.getUiModel().getProperty("/editing") !== null;
    }

    /** Marca a citação da bolha como controle de teclado: a view não aceita tabindex nem role. */
    public markQuote(item: CustomListItem): void {
        const quote = item.getDomRef()?.querySelector(QUOTE_SELECTOR);
        const context = item.getBindingContext() as Context | null;

        if (quote) {
            quote.setAttribute("tabindex", "0");
            quote.setAttribute("role", "button");
            quote.setAttribute("aria-label", this.controller.getText("goToQuoted"));
            quote.setAttribute("data-rs-accent", formatter.quoteAccent(context?.getProperty("ReplyTo/ID") as string | null, context?.getProperty("ReplyTo/Sender/ID") as string | null));
        }
    }

    /** Salvar a edição (Enter ou botão): sem mudança só sai do modo edição; erro mantém a edição aberta. */
    public async onSaveEdit(): Promise<void> {
        const ui = this.controller.getUiModel();
        const editing = ui.getProperty("/editing") as EditingState | null;
        const text = (ui.getProperty("/draft") as string).trim();

        if (!editing || this.isSending() || (!text && !editing.allowEmpty)) {
            return;
        }

        if (text === editing.original.trim()) {
            this.cancelEdit();
            return;
        }

        await this.saveEdited(editing.id, text);
    }

    private bindGestures(): void {
        const root = this.getList().getDomRef() as HTMLElement | null;

        if (!root) {
            return;
        }

        this.unbindGestures();
        this.gestureRoot = root;
        root.addEventListener("pointerdown", this.onPointerDown);
        root.addEventListener("pointermove", this.onPointerMove);
        root.addEventListener("pointerup", this.cancelPress);
        root.addEventListener("pointercancel", this.cancelPress);
        root.addEventListener("contextmenu", this.onContextMenu);
        root.addEventListener("click", this.onClick);
        root.addEventListener("keydown", this.onKeyDown);
    }

    private unbindGestures(): void {
        const root = this.gestureRoot;

        if (!root) {
            return;
        }

        root.removeEventListener("pointerdown", this.onPointerDown);
        root.removeEventListener("pointermove", this.onPointerMove);
        root.removeEventListener("pointerup", this.cancelPress);
        root.removeEventListener("pointercancel", this.cancelPress);
        root.removeEventListener("contextmenu", this.onContextMenu);
        root.removeEventListener("click", this.onClick);
        root.removeEventListener("keydown", this.onKeyDown);
        this.gestureRoot = undefined;
    }

    private readonly onPointerDown = (event: PointerEvent): void => {
        this.cancelPress();
        this.longPressFired = false;

        const bubble = this.gestureBubble(event.target);

        if (!bubble || event.pointerType === "mouse") {
            return;
        }

        this.pressStart = { x: event.clientX, y: event.clientY, bubble };
        this.pressTimer = window.setTimeout(this.onLongPress, LONG_PRESS_MS);
        document.addEventListener("scroll", this.cancelPress, true);
    };

    private readonly onPointerMove = (event: PointerEvent): void => {
        const start = this.pressStart;

        if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVE_TOLERANCE_PX) {
            this.cancelPress();
        }
    };

    private readonly onLongPress = (): void => {
        const start = this.pressStart;

        this.cancelPress();

        if (start) {
            this.longPressFired = true;
            this.openForBubble(start.bubble);
        }
    };

    private readonly cancelPress = (): void => {
        window.clearTimeout(this.pressTimer);
        this.pressTimer = undefined;
        this.pressStart = undefined;
        document.removeEventListener("scroll", this.cancelPress, true);
    };

    /** Clique direito, ou Shift+F10 com a linha focada (o alvo é a própria linha). */
    private readonly onContextMenu = (event: MouseEvent): void => {
        const bubble = this.gestureBubble(event.target);

        if (!bubble) {
            return;
        }

        event.preventDefault();
        this.cancelPress();

        if (!this.longPressFired) {
            this.openForBubble(bubble);
        }
    };

    /** Clique simples na citação rola até a original; depois de um toque longo o clique não rola. */
    private readonly onClick = (event: MouseEvent): void => {
        const quote = this.quoteOf(event.target);

        if (quote && !this.longPressFired) {
            this.scrollToMessage(this.quotedIdOf(quote));
        }
    };

    private readonly onKeyDown = (event: KeyboardEvent): void => {
        const quote = this.quoteOf(event.target);

        if (quote && QUOTE_KEYS.includes(event.key)) {
            event.preventDefault();
            this.scrollToMessage(this.quotedIdOf(quote));
        }
    };

    /** Bolha sob o alvo, se o alvo não tem gesto próprio. Na linha focada, a bolha é a da própria linha. */
    private gestureBubble(target: EventTarget | null): HTMLElement | undefined {
        if (!(target instanceof Element) || target.closest(OWN_GESTURE_TARGETS)) {
            return undefined;
        }

        const bubble = target.matches(ITEM_SELECTOR) ? target.querySelector(BUBBLE_SELECTOR) : target.closest(BUBBLE_SELECTOR);

        return bubble instanceof HTMLElement ? bubble : undefined;
    }

    private quoteOf(target: EventTarget | null): Element | null {
        return target instanceof Element ? target.closest(QUOTE_SELECTOR) : null;
    }

    /** O menu abre preso à linha da mensagem (o sap.m.Menu só ancora em controle). */
    private openForBubble(bubble: HTMLElement): void {
        const item = this.itemOf(bubble);
        const context = item?.getBindingContext() as Context | null | undefined;

        if (item && context) {
            this.openMenu(item, context);
        }
    }

    private openMenu(anchor: Control, context: Context): void {
        const menu = this.controller.byId("messageMenu") as Menu;

        menu.setBindingContext(context);
        this.menuItems ??= new MenuItemSync(menu);
        this.menuItems.sync((item) => this.isVisibleInMenu(item, context));

        if (menu.getItems().length === 0) {
            this.controller.showToast("noMessageActions");
            return;
        }

        this.menuAnchor = anchor;
        menu.openBy(anchor);
    }

    private isVisibleInMenu(item: MenuItem, context: Context): boolean {
        if (item === this.controller.byId("messageMenuReply")) {
            return this.offersReply(context);
        }

        if (item === this.controller.byId("messageMenuEdit")) {
            return this.offersEdit(context);
        }

        if (item === this.controller.byId("messageMenuForward")) {
            return this.offersForward(context);
        }

        if (item === this.controller.byId("messageMenuDelete")) {
            return this.offersDelete(context);
        }

        if (item === this.controller.byId("messageMenuReact")) {
            return this.offersReact(context);
        }

        if (item === this.controller.byId("messageMenuInfo")) {
            return this.offersInfo(context);
        }

        if (item === this.controller.byId("messageMenuReactions")) {
            return this.offersReactions(context);
        }

        if (item === this.controller.byId("messageMenuPin")) {
            return this.offersPin(context);
        }

        if (item === this.controller.byId("messageMenuRemovePreview")) {
            return this.offersRemovePreview(context);
        }

        return this.offersCopy(context);
    }

    /** Reagir vale para qualquer mensagem viva (não aviso do sistema nem apagada). */
    private offersReact(context: Context): boolean {
        return this.isLive(context);
    }

    /** Informações da minha mensagem: leitura e reações. */
    private offersInfo(context: Context): boolean {
        return this.isLive(context) && this.isMine(context);
    }

    /** Reações de outra pessoa só aparecem quando há alguma reação para ver. */
    private offersReactions(context: Context): boolean {
        return this.isLive(context) && !this.isMine(context) && ((context.getObject("ReactionCounts") as unknown[] | undefined)?.length ?? 0) > 0;
    }

    /** Fixar é decisão do servidor (CanPin); mensagem apagada ou aviso do sistema não se fixa. */
    private offersPin(context: Context): boolean {
        return this.isLive(context) && context.getProperty("CanPin") === true;
    }

    /** Só a prévia da minha mensagem sai pelo menu: a de outra pessoa não é minha para tirar. */
    private offersRemovePreview(context: Context): boolean {
        return this.isLive(context) && this.isMine(context) && formatter.hasLinkPreview(
            context.getProperty("LinkPreview/ID") as string | null,
            context.getProperty("LinkPreview/Status") as string | null,
            context.getProperty("DeletedAt") as string | null
        );
    }

    private isLive(context: Context): boolean {
        return formatter.isReplyable(context.getProperty("Kind") as string, context.getProperty("DeletedAt") as string | null);
    }

    private isMine(context: Context): boolean {
        return context.getProperty("Sender/ID") === this.controller.getMyId();
    }

    private offersReply(context: Context): boolean {
        return this.canPostHere() && !this.isSending() && formatter.isReplyable(context.getProperty("Kind") as string, context.getProperty("DeletedAt") as string | null);
    }

    /** CanEdit vem do servidor; aqui também conferimos o prazo de 15 min (conveniência) e a gravação, que esconde o composer. */
    private offersEdit(context: Context): boolean {
        return this.canPostHere() && !this.isSending() && context.getProperty("CanEdit") === true && !this.isRecording() && this.isWithinEditWindow(context);
    }

    /** Visualização única nunca tem texto copiado: o conteúdo só é visto uma vez. */
    private offersCopy(context: Context): boolean {
        return !!context.getProperty("Text") && !context.getProperty("DeletedAt") && !context.getProperty("IsViewOnce");
    }

    /** Encaminhar copia o conteúdo: não vale para aviso do sistema, mensagem apagada nem visualização única. */
    private offersForward(context: Context): boolean {
        return formatter.isReplyable(context.getProperty("Kind") as string, context.getProperty("DeletedAt") as string | null) && !context.getProperty("IsViewOnce");
    }

    /** Apagar para todos vale só quando o servidor diz que eu posso (remetente, dono ou admin) e a mensagem ainda existe. */
    private offersDelete(context: Context): boolean {
        return context.getProperty("CanDelete") === true && !context.getProperty("DeletedAt");
    }

    private isWithinEditWindow(context: Context): boolean {
        const createdAt = context.getProperty("createdAt") as string | undefined;

        return !!createdAt && Date.now() - Date.parse(createdAt) < EDIT_WINDOW_MS;
    }

    private canPostHere(): boolean {
        const page = (this.controller.byId("messagesPage") as VBox).getBindingContext() as Context | null;

        return formatter.canPostHere(page?.getProperty("OnlyAdminsCanPost") as boolean | null, page?.getProperty("MyRole") as string | null);
    }

    private startReply(context: Context): void {
        const reply: ReplyState = {
            id: context.getProperty("ID") as string,
            senderName: (context.getProperty("Sender/DisplayName") as string | null) ?? "",
            snippet: this.snippetOf(context)
        };

        this.cancelEdit();
        this.controller.getUiModel().setProperty("/reply", reply);
        this.focusInput();
    }

    private startEdit(context: Context): void {
        const ui = this.controller.getUiModel();
        const current = ui.getProperty("/editing") as EditingState | null;
        const text = (context.getProperty("Text") as string | null) ?? "";
        const editing: EditingState = {
            id: context.getProperty("ID") as string,
            original: text,
            allowEmpty: context.getProperty("Kind") !== "Text",
            draftBeforeEdit: current?.draftBeforeEdit ?? (ui.getProperty("/draft") as string)
        };

        this.clearReply();
        this.controller.linkPreview.reset();
        ui.setProperty("/editing", editing);
        ui.setProperty("/draft", text);
        this.focusInput();
    }

    /** Restaura o rascunho que estava no campo antes de começar a editar. */
    private cancelEdit(): void {
        const ui = this.controller.getUiModel();
        const editing = ui.getProperty("/editing") as EditingState | null;

        if (editing) {
            ui.setProperty("/draft", editing.draftBeforeEdit);
            ui.setProperty("/editing", null);
            this.controller.linkPreview.onDraftChange(this.controller.getOpenConversationId());
        }
    }

    /** Confirma e apaga para todos; o feedback é local (a lista de conversas chega pelo evento message.deleted). */
    private async deleteForAll(context: Context): Promise<void> {
        const messageId = context.getProperty("ID") as string;

        if (!(await this.controller.confirm("deleteConfirm"))) {
            return;
        }

        try {
            await this.controller.getChatService().deleteMessage(messageId);
        } catch (error) {
            await this.controller.handleError(error, "deleteError");
            return;
        }

        this.controller.showToast("deletedToast");
        await this.controller.messages.applyDeletion(messageId);
    }

    private async saveEdited(messageId: string, text: string): Promise<void> {
        const ui = this.controller.getUiModel();

        ui.setProperty("/sending", true);

        try {
            await this.controller.getChatService().editMessage(messageId, text);
        } catch (error) {
            await this.controller.handleError(error, "editError");

            if (!isUnauthorized(error)) {
                this.endEdit(messageId);
            }

            return;
        } finally {
            ui.setProperty("/sending", false);
        }

        this.endEdit(messageId);
    }

    /** Sai do modo edição só se ainda é esta mensagem e relê a linha (Text, CanEdit) se ela está carregada. */
    private endEdit(messageId: string): void {
        const editing = this.controller.getUiModel().getProperty("/editing") as EditingState | null;

        if (editing?.id === messageId) {
            this.cancelEdit();
        }

        if (this.controller.messages.findContext(messageId)) {
            void this.controller.messages.refreshMessage(messageId, EDIT_FIELDS).catch(() => undefined);
        }

        this.focusInput();
    }

    private clearReply(): void {
        this.controller.getUiModel().setProperty("/reply", null);
    }

    private async copy(context: Context): Promise<void> {
        try {
            /* eslint-disable fiori-custom/sap-no-navigator -- clipboard é a única API de cópia do navegador */
            if (!navigator.clipboard?.writeText) {
                throw new Error("clipboard unavailable");
            }

            await navigator.clipboard.writeText((context.getProperty("Text") as string | null) ?? "");
            /* eslint-enable fiori-custom/sap-no-navigator */
            this.controller.showToast("copied");
        } catch {
            this.controller.showToast("copyError");
        }
    }

    /** Rola e destaca a mensagem citada; quando ela não está carregada, o aviso é o mesmo de antes. */
    private scrollToMessage(messageId: string | undefined): void {
        if (!this.controller.messages.scrollToMessage(messageId)) {
            this.controller.showToast("quoteNotLoaded");
        }
    }

    private quotedIdOf(quote: Element): string | undefined {
        return this.itemOf(quote)?.getBindingContext()?.getProperty("ReplyTo/ID") as string | undefined;
    }

    private itemOf(element: Element): CustomListItem | undefined {
        const row = element.closest(ITEM_SELECTOR);

        return row ? CoreElement.getElementById(row.id) as CustomListItem | undefined : undefined;
    }

    private snippetOf(context: Context): string {
        return formatter.replySnippet(
            context.getProperty("Kind") as string,
            context.getProperty("Text") as string | null,
            context.getProperty("Attachment/FileName") as string | null,
            context.getProperty("DeletedAt") as string | null,
            context.getProperty("IsViewOnce") as boolean
        );
    }

    private isSending(): boolean {
        return this.controller.getUiModel().getProperty("/sending") === true;
    }

    private isRecording(): boolean {
        return this.controller.getUiModel().getProperty("/recorder/active") === true;
    }

    private contextOf(event: MenuItem$PressEvent): Context {
        return event.getSource<MenuItem>().getBindingContext() as Context;
    }

    private focusInput(): void {
        (this.controller.byId("composerInput") as TextArea | undefined)?.focus();
    }

    private getList(): List {
        return this.controller.byId("messageList") as List;
    }

}
