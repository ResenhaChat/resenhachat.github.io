import type CustomListItem from "sap/m/CustomListItem";
import type List from "sap/m/List";
import type { ListBase$UpdateFinishedEvent } from "sap/m/ListBase";
import type ScrollContainer from "sap/m/ScrollContainer";
import type Text from "sap/m/Text";
import type VBox from "sap/m/VBox";
import type ODataListBinding from "sap/ui/model/odata/v4/ODataListBinding";
import type ODataContextBinding from "sap/ui/model/odata/v4/ODataContextBinding";
import type Context from "sap/ui/model/odata/v4/Context";
import Log from "sap/base/Log";
import type Chat from "../Chat.controller";
import type { JumpTarget } from "../../Component";
import formatter from "../../model/formatter";
import { errorDetail, isNotFound, isUnauthorized } from "../../util/errors";
import type { ChatActivity, ConversationChangedPayload, ConversationDeliveredPayload, ConversationLeftPayload, ConversationReadPayload, MessageCreatedPayload, MessageDeletedPayload, MessageReactedPayload, MessageUpdatedPayload, MessageViewedPayload, UserUpdatedPayload } from "../../service/RealtimeEvents";

/** Caminho de side effect do OData V4: propriedade simples ou navegação (ex.: a coleção de reações). */
export type SideEffectPath = string | { $NavigationPropertyPath: string };

interface MessageRow {
    ID: string;
    createdAt: string;
    Kind?: string;
    Sender?: { ID: string };
}

const NEW_MESSAGE_ANIMATION_MS = 400;
const ACCENT_CLASSES = Array.from({ length: 10 }, (_, index) => `rsAccent${index + 1}`);
const MEMBERS_LIMIT = 500;
const NEAR_BOTTOM_PX = 80;
const CONVERSATION_GROUP = "conversation";
/** Vários tiques chegam em rajada (um por leitor): uma única releitura no fim da rajada. */
const RECEIPT_DEBOUNCE_MS = 300;
/** Campos que mudam quando alguém abre uma visualização única (relidos só na mensagem afetada). */
export const VIEW_ONCE_FIELDS = ["ViewedByMe", "ViewCount", "IsExpired"];
/** Prévia de link: pode nascer ou sumir quando o texto muda ou alguém tira a prévia (relida só na mensagem afetada). */
export const LINK_PREVIEW_FIELDS: SideEffectPath[] = [{ $NavigationPropertyPath: "LinkPreview" }, "LinkPreviewDisabled"];
/** Campos que mudam quando alguém edita o texto ou a legenda (relidos só na mensagem afetada). */
export const EDIT_FIELDS: SideEffectPath[] = ["Text", "EditedAt", "CanEdit", ...LINK_PREVIEW_FIELDS];
/** Campos que mudam ao fixar ou desafixar: o alfinete e se eu ainda posso fixar. */
export const PIN_FIELDS: SideEffectPath[] = ["PinnedAt", "CanPin"];
/** Campos que mudam quando alguém reage à mensagem: a minha reação e os contadores dos chips. */
export const REACTION_FIELDS: SideEffectPath[] = ["MyReaction", { $NavigationPropertyPath: "ReactionCounts" }];
/** Tique das minhas mensagens: muda quando o outro recebe ou lê. */
const RECEIPT_FIELDS = ["ReceiptStatus"];
/** Campos que mudam quando a mensagem é apagada para todos: a linha perde texto e anexo e passa a não ter ações. */
const DELETE_PATHS = ["DeletedAt", "Text", "CanEdit", "CanDelete", { $NavigationPropertyPath: "Attachment" }];
/** Citações que mostram uma mensagem apagada. */
const DELETED_QUOTE_PATHS = ["ReplyTo/Text", "ReplyTo/DeletedAt"];
/** Pulo para mensagem mais antiga que isso não carrega a conversa inteira: avisa e para. */
const JUMP_LIMIT = 1000;
/** Carrega algumas mensagens acima do alvo para ele não ficar na borda da lista. */
const JUMP_MARGIN = 10;
/** Tempo para a rolagem suave terminar antes de decidir se o botão "ir para o fim" aparece. */
const SCROLL_SETTLE_MS = 400;
const FLASH_MS = 1200;
const FLASH_CLASS = "rsMsgFlash";

/**
 * Cabeçalho + lista de mensagens da conversa aberta (/Conversations(<id>)/Messages).
 * Dono do contexto /Conversations(<id>) que o painel de detalhes compartilha: é aqui que a conversa é relida.
 */
export default class MessagesSection {

    private conversationId = "";

    /** Conversa que estou deixando: eventos em voo dela não devem mais gerar GET. */
    private leavingConversationId = "";

    private scrollPending = false;

    /** Mensagem que deve ser revelada assim que a lista a tiver carregado. */
    private revealId = "";

    /** Quantas mensagens (a partir da mais nova) precisam estar na lista para o alvo aparecer. */
    private revealCount = 0;

    private settleTimer?: number;

    private endScrollTimer?: number;

    /** Tamanho da lista na última vez que pedimos o restante até o alvo (requestItems soma; não pedir de novo sem mudança). */
    private revealAskedAt = -1;

    private flashTimer?: number;

    private flashedItem?: CustomListItem;

    private scrollFrame?: number;

    /** O ScrollContainer não tem evento de scroll: a rolagem é lida no DOM, no máximo uma vez por quadro. */
    private readonly onNativeScroll = (): void => {
        if (this.scrollFrame === undefined) {
            this.scrollFrame = window.requestAnimationFrame(() => {
                this.scrollFrame = undefined;
                this.updateScrollEndButton();
            });
        }
    };

    private readonly scrollDelegate = {
        onAfterRendering: (): void => this.attachScroll()
    };

    private isFirstRender = true;

    private memberIds: string[] = [];

    /** Fatos do cabeçalho (Kind, par do Direct, nº de membros) lidos da própria página da conversa. */
    private kind = "";

    private peerId: string | null = null;

    private memberCount: number | null = null;

    /** Não lidas da conversa aberta: começa no UnreadCount da página e zera após o MarkAsRead. */
    private unreadCount = 0;

    private readonly seenMessageIds = new Set<string>();

    private readonly names = new Map<string, string>();

    private unsubscribePresence?: () => void;

    private receiptTimer?: number;

    /** Mensagens com releitura de reação em andamento, e as que receberam novo evento durante ela. */
    private readonly reactionsInFlight = new Set<string>();

    private readonly reactionsDirty = new Set<string>();

    /** Mensagem própria não recarrega nem marca como lida: o envio já atualiza a lista. */
    private readonly onMessageCreated = (payload: MessageCreatedPayload): void => {
        if (payload.ConversationId === this.leavingConversationId) {
            return;
        }

        if (payload.SenderId) {
            this.controller.getPresence().clearActivity(payload.ConversationId, payload.SenderId);
        }

        if (payload.ConversationId !== this.conversationId || payload.SenderId === this.controller.getMyId()) {
            return;
        }

        this.unreadCount += 1;

        if (this.isNearBottom()) {
            this.scrollPending = true;
        }

        void this.reloadMessages();
        void this.markAsReadIfVisible();
    };

    /** Só quem está na conversa aberta importa: membro relê os balões; o par do Direct relê também o cabeçalho. Sem rolar. */
    private readonly onUserUpdated = (payload: UserUpdatedPayload): void => {
        if (this.hasMember(payload.UserId)) {
            void this.reloadMessages();
        }

        if (payload.UserId === this.peerId) {
            void this.refreshConversation();
        }
    };

    /** Só o remetente recebe: a mídia de visualização única passou a constar como aberta por alguém. */
    private readonly onMessageViewed = (payload: MessageViewedPayload): void => {
        if (payload.ConversationId === this.conversationId) {
            void this.refreshMessage(payload.MessageId);
        }
    };

    /** Mensagem editada: relê a bolha (se está carregada) e as citações que mostram essa mensagem. */
    private readonly onMessageUpdated = (payload: MessageUpdatedPayload): void => {
        if (payload.ConversationId === this.conversationId) {
            void this.refreshEdited(payload.MessageId);
        }
    };

    /** Mensagem apagada para todos: a bolha e as citações que a mostram são relidas, e o que estava com ela sai. */
    private readonly onMessageDeleted = (payload: MessageDeletedPayload): void => {
        if (payload.ConversationId === this.conversationId) {
            void this.applyDeletion(payload.MessageId);
        }
    };

    private readonly onMessageReacted = (payload: MessageReactedPayload): void => {
        if (payload.ConversationId === this.conversationId) {
            void this.refreshReaction(payload.MessageId);
        }
    };

    /** Alguém leu ou recebeu na conversa aberta: só o tique das minhas mensagens muda. */
    private readonly onReceiptChanged = (payload: ConversationReadPayload | ConversationDeliveredPayload): void => {
        if (payload.ConversationId !== this.conversationId || this.isOnlyMe(payload)) {
            return;
        }

        window.clearTimeout(this.receiptTimer);
        this.receiptTimer = window.setTimeout(() => this.refreshMyReceipts(), RECEIPT_DEBOUNCE_MS);
    };

    /** Evento só sobre mim (MarkAsRead em outra aba, ou entrega só para mim) não muda tique de ninguém. */
    private isOnlyMe(payload: ConversationReadPayload | ConversationDeliveredPayload): boolean {
        const userIds = "UserIds" in payload ? payload.UserIds : [payload.UserId];
        const myId = this.controller.getMyId();

        return userIds.every((userId) => userId === myId);
    }

    private readonly onReconnected = (): void => {
        if (this.conversationId) {
            this.refreshMessages();
            void this.loadUnread(this.conversationId);
        }
    };

    private readonly onVisibilityChange = (): void => {
        void this.markAsReadIfVisible();
    };

    /** Título, membros ou papel mudaram: relê a conversa aberta (uma vez só, aqui). */
    private readonly onConversationChanged = (payload: ConversationChangedPayload): void => {
        if (payload.ConversationId === this.conversationId && payload.ConversationId !== this.leavingConversationId) {
            void this.refreshConversation();
        }
    };

    /**
     * Eu saí ou fui removido: nada mais é lido dessa conversa; ao ser removido, o WS não envia members.changed.
     * @param payload Evento de saída recebido do servidor
     */
    private readonly onConversationLeft = (payload: ConversationLeftPayload): void => {
        if (payload.ConversationId !== this.conversationId || payload.ConversationId === this.leavingConversationId) {
            return;
        }

        this.close();
        this.controller.showToast(payload.Reason === "removed" ? "removedFromConversation" : "leftConversation");
        this.controller.conversations.refresh();
        this.controller.navTo("chat", {}, true);
    };

    public constructor(private readonly controller: Chat) { }

    public init(): void {
        const realtime = this.controller.getRealtime();

        realtime.on("message.created", this.onMessageCreated);
        realtime.on("message.viewed", this.onMessageViewed);
        realtime.on("message.updated", this.onMessageUpdated);
        realtime.on("message.deleted", this.onMessageDeleted);
        realtime.on("message.reacted", this.onMessageReacted);
        realtime.on("conversation.read", this.onReceiptChanged);
        realtime.on("conversation.delivered", this.onReceiptChanged);
        realtime.on("reconnected", this.onReconnected);
        realtime.on("conversation.updated", this.onConversationChanged);
        realtime.on("conversation.left", this.onConversationLeft);
        realtime.on("members.changed", this.onConversationChanged);
        realtime.on("user.updated", this.onUserUpdated);
        this.unsubscribePresence = this.controller.getPresence().onPresenceChange(() => void this.updateSubtitle());
        document.addEventListener("visibilitychange", this.onVisibilityChange);
        (this.controller.byId("messageScroll") as ScrollContainer).addEventDelegate(this.scrollDelegate);
        this.attachScroll();
    }

    public destroy(): void {
        const realtime = this.controller.getRealtime();

        realtime.off("message.created", this.onMessageCreated);
        realtime.off("message.viewed", this.onMessageViewed);
        realtime.off("message.updated", this.onMessageUpdated);
        realtime.off("message.deleted", this.onMessageDeleted);
        realtime.off("message.reacted", this.onMessageReacted);
        realtime.off("conversation.read", this.onReceiptChanged);
        realtime.off("conversation.delivered", this.onReceiptChanged);
        realtime.off("reconnected", this.onReconnected);
        realtime.off("conversation.updated", this.onConversationChanged);
        realtime.off("conversation.left", this.onConversationLeft);
        realtime.off("members.changed", this.onConversationChanged);
        realtime.off("user.updated", this.onUserUpdated);
        window.clearTimeout(this.receiptTimer);
        this.unsubscribePresence?.();
        document.removeEventListener("visibilitychange", this.onVisibilityChange);
        (this.controller.byId("messageScroll") as ScrollContainer).removeEventDelegate(this.scrollDelegate);
        this.getScrollDom()?.removeEventListener("scroll", this.onNativeScroll);
        window.clearTimeout(this.settleTimer);
        window.clearTimeout(this.endScrollTimer);
        window.clearTimeout(this.flashTimer);
        window.cancelAnimationFrame(this.scrollFrame ?? 0);
    }

    public open(conversationId: string): void {
        if (conversationId === this.conversationId) {
            return;
        }

        this.conversationId = conversationId;
        this.memberIds = [];
        this.kind = "";
        this.peerId = null;
        this.memberCount = null;
        this.unreadCount = 0;
        this.seenMessageIds.clear();
        this.isFirstRender = true;
        this.scrollPending = true;

        const ui = this.controller.getUiModel();

        ui.setProperty("/conversationId", conversationId);
        ui.setProperty("/subtitle", "");
        ui.setProperty("/subtitleOnline", false);
        (this.controller.byId("messagesPage") as VBox).bindElement({
            path: `/Conversations(${conversationId})`,
            parameters: { $$updateGroupId: CONVERSATION_GROUP }
        });

        this.clearReveal();
        window.clearTimeout(this.settleTimer);
        window.clearTimeout(this.endScrollTimer);
        this.controller.getUiModel().setProperty("/showScrollEnd", false);
        this.refreshHeader();
        void this.loadUnread(conversationId);
        this.consumeJumpTarget(conversationId);
    }

    /** Membro da conversa aberta (lista carregada no cabeçalho): decide se uma mudança de pessoa afeta os balões. */
    public hasMember(userId: string): boolean {
        return this.memberIds.includes(userId);
    }

    public close(): void {
        this.conversationId = "";
        this.leavingConversationId = "";
        this.memberIds = [];
        this.controller.getUiModel().setProperty("/conversationId", "");
        (this.controller.byId("messagesPage") as VBox).unbindElement();
    }

    /**
     * Chamado antes do DELETE: desvincula a conversa corrente dos eventos que ainda possam chegar.
     * @param conversationId Conversa que está sendo deixada
     */
    public beginLeave(conversationId: string): void {
        this.leavingConversationId = conversationId;
    }

    /** O DELETE falhou: a conversa continua aberta e volta a aceitar eventos. */
    public endLeave(): void {
        this.leavingConversationId = "";
    }

    /** Relê Kind, par do Direct, nº de membros e os membros (para o online) da conversa aberta. */
    public refreshHeader(): void {
        const id = this.conversationId;

        if (id) {
            void this.loadHeader(id);
            void this.loadMembers(id);
        }
    }

    /**
     * Recarrega a conversa aberta uma vez (contexto compartilhado com o painel) e confere MyRole:
     * se não há MyRole ou o servidor responde 404, eu saí ou fui removido e a conversa fecha.
     */
    public async refreshConversation(): Promise<void> {
        const context = (this.controller.byId("messagesPage") as VBox).getBindingContext() as Context | null;

        if (!this.conversationId || !context) {
            return;
        }

        try {
            if (!this.controller.getODataModel().hasPendingChanges(CONVERSATION_GROUP)) {
                await ((this.controller.byId("messagesPage") as VBox).getElementBinding() as ODataContextBinding).requestRefresh();
            }

            if (!await context.requestProperty("MyRole")) {
                this.leaveConversation();
                return;
            }

            this.refreshHeader();
        } catch (error) {
            if (isNotFound(error)) {
                this.leaveConversation();
            } else if (isUnauthorized(error)) {
                await this.controller.handleError(error, "conversationsError");
            }
        }
    }

    // Substitui a conversa no histórico: o voltar do navegador não reabre a conversa.
    public onBack = (): void => this.controller.navTo("chat", {}, true);

    public scrollOnNextUpdate(): void {
        this.scrollPending = true;
    }

    public refreshMessages(): void {
        this.scrollPending = true;
        void this.reloadMessages();
    }

    /** Roda a cada renderização: separador de dia, agrupamento por autor, animação e rolagem. */
    public onUpdateFinished = (event: ListBase$UpdateFinishedEvent): void => {
        const items = this.getList().getItems() as CustomListItem[];
        const isGrowing = event.getParameter("reason") === "Growing";

        items.forEach((item, index) => this.decorate(item, items[index + 1], !this.isFirstRender && !isGrowing));
        this.revealPending();

        if (items.length) {
            this.isFirstRender = false;
        }

        if (this.scrollPending && !isGrowing && !this.revealId) {
            this.scrollPending = false;
            window.clearTimeout(this.endScrollTimer);
            this.endScrollTimer = window.setTimeout(() => this.scrollToEnd(), 0);
        }
    };

    /**
     * Pula até a mensagem: se já está renderizada, revela; senão pede a posição ao servidor, pré-carrega até ela
     * e a revelação acontece quando a lista renderizar (a lista carrega mais se faltar).
     */
    public async jumpTo(messageId: string): Promise<void> {
        if (this.findItem(messageId)) {
            this.reveal(messageId);
            return;
        }

        const conversationId = this.conversationId;

        try {
            const offset = await this.controller.getChatService().messageOffset(messageId);

            if (conversationId !== this.conversationId) {
                return;
            }

            if (offset > JUMP_LIMIT) {
                this.controller.showToast("jumpTooFar");
                return;
            }

            this.revealId = messageId;
            this.revealCount = offset + JUMP_MARGIN;
            this.revealAskedAt = -1;
            await this.getBinding()?.requestContexts(0, this.revealCount);

            if (conversationId === this.conversationId) {
                this.revealPending();
            }
        } catch (error) {
            await this.controller.handleError(error, "messagesError");
        }
    }

    public onScrollToEnd = (): void => {
        this.scrollToEnd();
        this.controller.getUiModel().setProperty("/showScrollEnd", false);
    };

    /** Rola e destaca a mensagem se ela está na lista renderizada; devolve false se não está. */
    public scrollToMessage(messageId: string | undefined): boolean {
        const item = messageId ? this.findItem(messageId) : undefined;

        if (!item) {
            return false;
        }

        item.getDomRef()?.scrollIntoView({ behavior: this.scrollBehavior(), block: "center" });
        this.flash(item);

        return true;
    }

    /** Cancela o scroll para o fim agendado e espera o próximo quadro, em que a lista já renderizou o alvo. */
    private reveal(messageId: string): void {
        this.clearReveal();
        this.scrollPending = false;
        window.clearTimeout(this.endScrollTimer);
        window.requestAnimationFrame(() => this.revealRendered(messageId));
    }

    private revealRendered(messageId: string): void {
        if (!this.scrollToMessage(messageId)) {
            return;
        }

        this.controller.getUiModel().setProperty("/showScrollEnd", true);
        window.clearTimeout(this.settleTimer);
        this.settleTimer = window.setTimeout(() => this.updateScrollEndButton(), SCROLL_SETTLE_MS);
    }

    private consumeJumpTarget(conversationId: string): void {
        const ui = this.controller.getUiModel();
        const target = ui.getProperty("/jumpTarget") as JumpTarget | null;

        ui.setProperty("/jumpTarget", null);

        if (target?.conversationId === conversationId) {
            void this.jumpTo(target.messageId);
        }
    }

    /**
     * Chamado a cada renderização enquanto há um alvo: revela quando ele aparece; senão pede à lista
     * o restante (uma vez por tamanho carregado, porque requestItems soma) e desiste se já chegou ao limite.
     */
    private revealPending(): void {
        if (!this.revealId) {
            return;
        }

        if (this.findItem(this.revealId)) {
            this.reveal(this.revealId);
            return;
        }

        const loaded = this.getList().getItems().length;

        if (loaded >= this.revealCount) {
            this.clearReveal();
            return;
        }

        if (loaded !== this.revealAskedAt) {
            this.revealAskedAt = loaded;
            this.getList().requestItems(this.revealCount - loaded);
        }
    }

    private clearReveal(): void {
        this.revealId = "";
        this.revealCount = 0;
        this.revealAskedAt = -1;
    }

    private flash(item: CustomListItem): void {
        window.clearTimeout(this.flashTimer);
        this.flashedItem?.removeStyleClass(FLASH_CLASS);
        item.addStyleClass(FLASH_CLASS);
        this.flashedItem = item;
        this.flashTimer = window.setTimeout(() => item.removeStyleClass(FLASH_CLASS), FLASH_MS);
    }

    private scrollBehavior(): ScrollBehavior {
        return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    }

    private updateScrollEndButton(): void {
        const ui = this.controller.getUiModel();
        const far = !this.isNearBottom();

        if (ui.getProperty("/showScrollEnd") !== far) {
            ui.setProperty("/showScrollEnd", far);
        }
    }

    private attachScroll(): void {
        this.getScrollDom()?.addEventListener("scroll", this.onNativeScroll, { passive: true });
    }

    private getScrollDom(): HTMLElement | null {
        return (this.controller.byId("messageScroll") as ScrollContainer).getDomRef() as HTMLElement | null;
    }

    private leaveConversation(): void {
        this.close();
        this.controller.showToast("removedFromConversation");
        this.controller.conversations.refresh();
        this.controller.navTo("chat", {}, true);
    }

    private decorate(item: CustomListItem, older: CustomListItem | undefined, animate: boolean): void {
        const message = item.getBindingContext()?.getObject() as MessageRow | undefined;
        const previous = older?.getBindingContext()?.getObject() as MessageRow | undefined;

        if (!message) {
            return;
        }

        this.controller.messageActions.markQuote(item);
        this.controller.reactions.syncChips(item);

        const isSystem = message.Kind === "System";
        const startsDay = !previous || !formatter.sameDay(message.createdAt, previous.createdAt);
        const separator = (item.getContent()[0] as VBox).getItems()[0] as Text;

        separator.setVisible(startsDay);
        separator.setText(formatter.dayLabel(message.createdAt));
        const accentClass = `rsAccent${formatter.accentIndex(message.Sender?.ID)}`;

        ACCENT_CLASSES.forEach((cssClass) => item.toggleStyleClass(cssClass, !isSystem && cssClass === accentClass));
        item.toggleStyleClass("rsGrouped", !isSystem && !startsDay && previous?.Sender?.ID === message.Sender?.ID);

        if (animate && !this.seenMessageIds.has(message.ID)) {
            item.addStyleClass("rsNew");
            window.setTimeout(() => item.removeStyleClass("rsNew"), NEW_MESSAGE_ANIMATION_MS);
        }

        this.seenMessageIds.add(message.ID);
    }

    private scrollToEnd(): void {
        const scroller = this.controller.byId("messageScroll") as ScrollContainer;
        const dom = scroller.getDomRef();

        if (dom) {
            scroller.scrollTo(0, dom.scrollHeight, 0);
        }
    }

    private getList(): List {
        return this.controller.byId("messageList") as List;
    }

    private getBinding(): ODataListBinding | undefined {
        return this.getList().getBinding("items") as ODataListBinding | undefined;
    }

    private isNearBottom(): boolean {
        const dom = (this.controller.byId("messageScroll") as ScrollContainer).getDomRef();

        return !dom || dom.scrollHeight - dom.scrollTop - dom.clientHeight < NEAR_BOTTOM_PX;
    }

    /** Só a mensagem afetada relê os campos pedidos; se ela não está na lista carregada, relê a lista. */
    public async refreshMessage(messageId: string, fields: SideEffectPath[] = VIEW_ONCE_FIELDS): Promise<void> {
        const context = this.findContext(messageId);

        if (!context) {
            await this.reloadMessages();
            return;
        }

        await context.requestSideEffects(fields, "$auto");
    }

    private async refreshEdited(messageId: string): Promise<void> {
        if (this.findContext(messageId)) {
            await this.refreshMessage(messageId, EDIT_FIELDS).catch(() => undefined);
        }

        this.refreshQuotesOf(messageId);
    }

    /** Mensagem apagada (minha ou recebida): solta o que estava com ela e relê a linha e as citações que a mostram. */
    public async applyDeletion(messageId: string): Promise<void> {
        this.controller.messageActions.forgetMessage(messageId);
        this.controller.playback.releaseMessage(messageId);
        this.controller.media.closeViewerOf(messageId);
        this.controller.pdfViewer.closeOf(messageId);
        this.controller.forward.closeFor(messageId);
        this.controller.info.closeFor(messageId);
        this.controller.reactions.closeFor(messageId);
        this.refreshQuotesOf(messageId, DELETED_QUOTE_PATHS);
        await this.findContext(messageId)?.requestSideEffects(DELETE_PATHS, "$auto").catch(() => undefined);
    }

    /** A citação de outras mensagens (ReplyTo/Text) também muda quando a original é editada ou apagada. */
    private refreshQuotesOf(messageId: string, paths: string[] = ["ReplyTo/Text"]): void {
        this.getBinding()?.getAllCurrentContexts()
            .filter((context) => context.getProperty("ReplyTo/ID") === messageId)
            .forEach((context) => void context.requestSideEffects(paths, "$auto").catch(() => undefined));
    }

    public findContext(messageId: string): Context | undefined {
        return this.getBinding()?.getAllCurrentContexts().find((context) => context.getProperty("ID") === messageId);
    }

    public findItem(messageId: string): CustomListItem | undefined {
        return (this.getList().getItems() as CustomListItem[]).find((item) => item.getBindingContext()?.getProperty("ID") === messageId);
    }

    /** Reação mudou (minha ou de outro): relê a bolha, sincroniza os chips e o diálogo de Informações. Uma releitura por mensagem; evento durante ela pede só mais uma. */
    public async refreshReaction(messageId: string): Promise<void> {
        if (this.reactionsInFlight.has(messageId)) {
            this.reactionsDirty.add(messageId);
            return;
        }

        this.reactionsInFlight.add(messageId);

        try {
            do {
                this.reactionsDirty.delete(messageId);
                await this.reloadReaction(messageId);
            } while (this.reactionsDirty.has(messageId));
        } finally {
            this.reactionsInFlight.delete(messageId);
        }

        this.controller.info.onReactionsChanged(messageId);
    }

    private async reloadReaction(messageId: string): Promise<void> {
        if (!this.findContext(messageId)) {
            return;
        }

        await this.refreshMessage(messageId, REACTION_FIELDS).catch((error: unknown) => Log.warning("Falha ao reler a reação da mensagem", errorDetail(error)));
        this.refreshChips(messageId);
    }

    /** Os chips de reação seguem a minha reação: sincroniza o estado "pressed" depois que a bolha é relida. */
    private refreshChips(messageId: string): void {
        const item = this.findItem(messageId);

        if (item) {
            this.controller.reactions.syncChips(item);
        }
    }

    /** Tique das minhas mensagens: um único side effect no header context da lista, e só se há mensagem minha ainda não lida (o tique nunca volta de Lida). */
    public refreshMyReceipts(): void {
        const binding = this.getBinding();
        const myId = this.controller.getMyId();
        const hasPending = binding?.getAllCurrentContexts().some((context) => context.getProperty("Sender/ID") === myId && context.getProperty("ReceiptStatus") !== "Read") ?? false;

        if (!hasPending) {
            return;
        }

        void binding?.getHeaderContext()?.requestSideEffects(RECEIPT_FIELDS, "$auto")
            .catch((error: unknown) => Log.warning("Falha ao reler os tiques", errorDetail(error)));
        this.controller.info.refreshReceipts();
    }

    /** Recarrega a lista pelo próprio binding ($$ownRequest) para trazer mensagens novas. */
    public async reloadMessages(): Promise<void> {
        const binding = this.getBinding();

        try {
            if (binding) {
                // "$auto" explícito: sem ele o pedido herda o update group "conversation" (deferred) da página e fica preso
                // até um submitBatch que nunca vem. requestRefresh espera o request e é suportado desde UI5 1.122.
                if (typeof binding.requestRefresh === "function") {
                    await binding.requestRefresh("$auto");
                } else {
                    binding.refresh("$auto");
                }
            }
        } catch (error) {
            if (isUnauthorized(error)) {
                await this.controller.handleError(error, "messagesError");
            }
        }
    }

    /** Lê UnreadCount do contexto da página; sem contexto (ou falha) assume uma não lida para não perder a marcação. */
    private async loadUnread(conversationId: string): Promise<void> {
        const context = (this.controller.byId("messagesPage") as VBox).getBindingContext() as Context | null;
        let unread = 1;

        try {
            unread = context ? (await context.requestProperty("UnreadCount") as number | null) ?? 0 : 1;
        } catch {
            // sem contagem: a próxima mensagem recebida volta a marcar como lida
        }

        if (conversationId === this.conversationId) {
            this.unreadCount = Math.max(this.unreadCount, unread);
            await this.markAsReadIfVisible();
        }
    }

    /** MarkAsRead só quando a conversa aberta tem não lidas e a aba está visível. */
    private async markAsReadIfVisible(): Promise<void> {
        const id = this.conversationId;

        if (!id || this.unreadCount <= 0 || document.visibilityState !== "visible") {
            return;
        }

        const pending = this.unreadCount;

        this.unreadCount = 0;

        try {
            await this.controller.getChatService().markAsRead(id);
        } catch (error) {
            if (id === this.conversationId) {
                this.unreadCount = pending;
            }

            if (isUnauthorized(error)) {
                await this.controller.handleError(error, "markReadError");
            }

            return;
        }

        // Sucesso: zera o selo e o contador agora; o conversation.read do WS só reforça.
        await this.controller.conversations.refreshNow().catch(() => undefined);
    }

    private async loadMembers(conversationId: string): Promise<void> {
        const binding = this.controller.getODataModel().bindList(
            `/Conversations(${conversationId})/Members`, undefined, undefined, undefined, { $select: "User_ID" }
        );
        let memberIds: string[] = [];

        try {
            const contexts = await binding.requestContexts(0, MEMBERS_LIMIT);

            memberIds = contexts.map((context) => context.getProperty("User_ID") as string);
        } catch {
            memberIds = [];
        } finally {
            binding.destroy();
        }

        if (conversationId === this.conversationId) {
            this.memberIds = memberIds;
            void this.updateSubtitle();
        }
    }

    private async updateSubtitle(): Promise<void> {
        const id = this.conversationId;

        if (!id) {
            return;
        }

        const presence = this.controller.getPresence();
        const activities = presence.getActivities(id);
        const dominant = formatter.dominantActivity(activities);
        const ui = this.controller.getUiModel();

        if (dominant) {
            const userIds = Object.keys(activities).filter((userId) => activities[userId] === dominant);
            const label = await this.activityLabel(dominant, userIds);

            if (id === this.conversationId) {
                ui.setProperty("/typingLabel", label);
                ui.setProperty("/isTyping", true);
            }

            return;
        }

        const status = this.statusLine();

        ui.setProperty("/isTyping", false);
        ui.setProperty("/subtitleOnline", status.online);
        ui.setProperty("/subtitle", status.text);
    }

    /** Direct: online ou visto por último da outra pessoa. Grupo e canal: nº de membros e quantos estão online. */
    private statusLine(): { text: string; online: boolean } {
        const presence = this.controller.getPresence();

        if (formatter.isDirect(this.kind) && this.peerId) {
            const isOnline = presence.isOnline(this.peerId);

            return { text: formatter.directStatus(isOnline, presence.getLastSeen(this.peerId) ?? null), online: isOnline };
        }

        if (this.memberCount === null) {
            return { text: "", online: false };
        }

        const myId = this.controller.getMyId();
        const online = this.memberIds.filter((userId) => userId !== myId && presence.isOnline(userId)).length;

        return { text: formatter.memberSummary(this.memberCount, online), online: online > 0 };
    }

    /** Kind, par do Direct e nº de membros vêm da própria página da conversa (sem request extra). */
    private async loadHeader(conversationId: string): Promise<void> {
        const context = (this.controller.byId("messagesPage") as VBox).getBindingContext() as Context | null;

        if (!context) {
            return;
        }

        try {
            const [kind, peerId, memberCount] = await context.requestProperty(["Kind", "DirectPeer_ID", "MemberCount"]) as [string, string | null, number | null];

            if (conversationId === this.conversationId) {
                this.kind = kind;
                this.peerId = peerId;
                this.memberCount = memberCount;
                void this.loadPeerLastSeen(conversationId);
                void this.updateSubtitle();
            }
        } catch (error) {
            if (isUnauthorized(error)) {
                await this.controller.handleError(error, "conversationsError");
            }
        }
    }

    /** "Visto por último" do Direct vem de /People; o presence.changed mantém o valor atualizado depois. */
    private async loadPeerLastSeen(conversationId: string): Promise<void> {
        const peerId = this.peerId;

        if (!peerId || !formatter.isDirect(this.kind)) {
            return;
        }

        const binding = this.controller.getODataModel().bindContext(`/People(${peerId})`, undefined, { $select: "LastSeenAt" });

        try {
            const person = await binding.requestObject() as { LastSeenAt: string | null } | undefined;

            this.controller.getPresence().rememberLastSeen(peerId, person?.LastSeenAt);
        } catch (error) {
            if (isUnauthorized(error)) {
                await this.controller.handleError(error, "conversationsError");
            }
        } finally {
            binding.destroy();
        }

        if (conversationId === this.conversationId) {
            void this.updateSubtitle();
        }
    }

    /** Chaves por atividade no formato <atividade>One, <atividade>Two e <atividade>Many. */
    private async activityLabel(activity: ChatActivity, userIds: string[]): Promise<string> {
        if (userIds.length > 2) {
            return this.controller.getText(`${activity}Many`);
        }

        const names = await Promise.all(userIds.map((userId) => this.resolveName(userId)));
        const size = names.length === 1 ? "One" : "Two";

        return this.controller.getText(`${activity}${size}`, names);
    }

    private async resolveName(userId: string): Promise<string> {
        const cached = this.names.get(userId);

        if (cached) {
            return cached;
        }

        const binding = this.controller.getODataModel().bindContext(`/People(${userId})`, undefined, { $select: "DisplayName" });

        try {
            const person = await binding.requestObject() as { DisplayName?: string } | undefined;
            const name = person?.DisplayName ?? this.controller.getText("someone");

            this.names.set(userId, name);

            return name;
        } catch {
            return this.controller.getText("someone");
        } finally {
            binding.destroy();
        }
    }

}
