import UIComponent from "sap/ui/core/UIComponent";
import JSONModel from "sap/ui/model/json/JSONModel";
import ODataModel from "sap/ui/model/odata/v4/ODataModel";
import Device from "sap/ui/Device";
import type ResourceModel from "sap/ui/model/resource/ResourceModel";
import type ResourceBundle from "sap/base/i18n/ResourceBundle";
import AuthService from "./auth/AuthService";
import type { AuthSession } from "./auth/AuthService";
import { getRuntimeConfig, loadRuntimeConfig } from "./auth/RuntimeConfig";
import ChatService from "./service/ChatService";
import MediaService from "./service/MediaService";
import PushService from "./service/PushService";
import RealtimeService from "./service/RealtimeService";
import PresenceModel from "./model/PresenceModel";
import { setFormatterTextProvider } from "./model/formatter";
import ThemeManager from "./util/ThemeManager";
import { createPwaModel } from "./util/pwa";
import { createNotificationsModel } from "./util/notifications";
import { listenOpenConversation, registerServiceWorker } from "./util/push";
import { rememberPendingInvite } from "./util/invite";

export interface ReplyState {
    id: string;
    senderName: string;
    snippet: string;
}

export interface EditingState {
    id: string;
    original: string;
    allowEmpty: boolean;
    draftBeforeEdit: string;
}

/** Cartão de prévia do composer: estado de UI da URL do rascunho (a prévia vem da função PreviewLink). */
export interface LinkPreviewCardState {
    visible: boolean;
    loading: boolean;
    url: string;
    id: string;
    title: string;
    description: string;
    site: string;
    hasImage: boolean;
}

/** Alvo de um pulo pedido antes da conversa abrir (busca global). */
export interface JumpTarget {
    conversationId: string;
    messageId: string;
}

export interface UiState {
    mobileView: "list" | "chat";
    darkMode: boolean;
    conversationId: string;
    draft: string;
    drafts: Record<string, string>;
    sending: boolean;
    subtitle: string;
    subtitleOnline: boolean;
    typingLabel: string;
    isTyping: boolean;
    detailsOpen: boolean;
    showArchived: boolean;
    detailsDirty: boolean;
    dragging: boolean;
    reply: ReplyState | null;
    editing: EditingState | null;
    recorder: {
        active: boolean;
        starting: boolean;
        live: boolean;
        uploading: boolean;
        progress: number;
        seconds: number;
        viewOnce: boolean;
    };
    search: { open: boolean; term: string };
    globalSearch: { term: string };
    mentionAllVisible: boolean;
    showScrollEnd: boolean;
    jumpTarget: JumpTarget | null;
    /** Faixa de fixadas: posição da mostrada e total (a faixa some com total 0). */
    pinned: { index: number; total: number; label: string };
    linkPreview: LinkPreviewCardState;
    /** URL cuja prévia foi recusada, por conversa ("" = nenhuma). */
    linkPreviewDismissed: Record<string, string>;
    login: {
        mode: "login" | "register";
        login: string;
        password: string;
        email: string;
        username: string;
        displayName: string;
        error: string;
    };
}

const LOGIN_HASH = "/login";
const CONVERSATION_HASH = /^#\/c\/[^/?]+/;

/**
 * @namespace apps.dflc.resenha
 */
export default class Component extends UIComponent {

    public static metadata = {
        manifest: "json",
        interfaces: ["sap.ui.core.IAsyncContentCreation"]
    };

    private chatService?: ChatService;

    private mediaService?: MediaService;

    private pushService?: PushService;

    private realtime?: RealtimeService;

    private chatModel?: ODataModel;

    private lastAccessToken = "";

    private stopOpenConversation?: () => void;

    public init(): void {
        super.init();

        ThemeManager.init();
        setFormatterTextProvider((key, parameters) => this.getBundle().getText(key, parameters as string[]) ?? key);
        void this.start();
    }

    public getAuth(): AuthService {
        return AuthService.getInstance();
    }

    public getChatService(): ChatService {
        if (!this.chatService) {
            throw new Error("Chat service is not available before login");
        }

        return this.chatService;
    }

    public getMediaService(): MediaService {
        if (!this.mediaService) {
            throw new Error("Media service is not available before login");
        }

        return this.mediaService;
    }

    public getPushService(): PushService {
        if (!this.pushService) {
            throw new Error("Push service is not available before login");
        }

        return this.pushService;
    }

    public getRealtime(): RealtimeService {
        if (!this.realtime) {
            throw new Error("Realtime service is not available before login");
        }

        return this.realtime;
    }

    public getPresence(): PresenceModel {
        return this.getModel("presence") as PresenceModel;
    }

    public getBundle(): ResourceBundle {
        return (this.getModel("i18n") as ResourceModel).getResourceBundle() as ResourceBundle;
    }

    public isSessionStarted(): boolean {
        return !!this.chatModel;
    }

    public destroy(): void {
        this.realtime?.stop();
        this.stopOpenConversation?.();
        super.destroy();
    }

    private async start(): Promise<void> {
        await loadRuntimeConfig();

        this.setModel(new JSONModel(Device), "device");
        this.setModel(new JSONModel({ user: {}, mediaToken: "" }), "session");
        this.setModel(new PresenceModel(), "presence");
        this.setModel(this.createUiModel(), "ui");
        this.setModel(createPwaModel(), "pwa");
        this.setModel(createNotificationsModel(), "notifications");

        const auth = this.getAuth();

        if (auth.hasSession() && await auth.ensureFreshSession()) {
            this.startSession(auth.getSession());
        }

        auth.onChange((session) => this.onAuthChanged(session));

        if (!this.isSessionStarted() && window.location.hash !== `#${LOGIN_HASH}`) {
            rememberPendingInvite(window.location.hash);
            window.location.replace(`#${LOGIN_HASH}`);
        }

        if (this.isSessionStarted() && !Device.system.desktop && CONVERSATION_HASH.test(window.location.hash)) {
            // No celular, a entrada atual vira a lista e a conversa vira uma nova entrada, então o voltar do sistema cai na lista.
            // O roteador inicializa já no hash da conversa, sem renderizar a lista no meio.
            const conversationHash = window.location.hash;

            window.history.replaceState(window.history.state, "", "#/");
            window.history.pushState(null, "", conversationHash);
        }

        this.getRouter().initialize();
        this.stopOpenConversation = listenOpenConversation((conversationId) => this.getRouter().navTo("conversation", { id: conversationId }));
    }

    private createUiModel(): JSONModel {
        const state: UiState = {
            mobileView: "list",
            darkMode: ThemeManager.isDark(),
            conversationId: "",
            draft: "",
            drafts: {},
            sending: false,
            subtitle: "",
            subtitleOnline: false,
            typingLabel: "",
            isTyping: false,
            detailsOpen: false,
            showArchived: false,
            detailsDirty: false,
            dragging: false,
            reply: null,
            editing: null,
            recorder: { active: false, starting: false, live: false, uploading: false, progress: 0, seconds: 0, viewOnce: false },
            search: { open: false, term: "" },
            globalSearch: { term: "" },
            mentionAllVisible: false,
            showScrollEnd: false,
            jumpTarget: null,
            pinned: { index: 0, total: 0, label: "" },
            linkPreview: { visible: false, loading: false, url: "", id: "", title: "", description: "", site: "", hasImage: false },
            linkPreviewDismissed: {},
            login: { mode: "login", login: "", password: "", email: "", username: "", displayName: "", error: "" }
        };

        const model = new JSONModel(state);

        ThemeManager.onChange((dark) => model.setProperty("/darkMode", dark));

        return model;
    }

    private onAuthChanged(session: AuthSession | null): void {
        if (!session) {
            this.realtime?.stop();

            if (this.chatModel) {
                window.location.hash = LOGIN_HASH;
                // recarrega para descartar modelos, WebSocket e estados da sessao encerrada
                // eslint-disable-next-line fiori-custom/sap-no-location-reload
                window.location.reload();
            }

            return;
        }

        if (!this.chatModel) {
            this.startSession(session);
            return;
        }

        this.chatModel.changeHttpHeaders({ Authorization: `Bearer ${session.AccessToken}` });
        this.syncMediaToken(session);

        if (session.AccessToken !== this.lastAccessToken) {
            this.lastAccessToken = session.AccessToken;
            this.realtime?.renew();
        }
    }

    private startSession(session: AuthSession | null): void {
        if (!session || this.chatModel) {
            return;
        }

        const userId = session.User.ID;

        (this.getModel("session") as JSONModel).setProperty("/user", { ID: userId });
        this.syncMediaToken(session);
        this.getPresence().setSelf(userId);
        this.lastAccessToken = session.AccessToken;

        this.chatModel = new ODataModel({
            serviceUrl: getRuntimeConfig().chatService,
            httpHeaders: { Authorization: `Bearer ${session.AccessToken}` },
            operationMode: "Server",
            autoExpandSelect: true,
            earlyRequests: true
        });

        this.setModel(this.chatModel);
        this.chatService = new ChatService(this.chatModel);
        this.mediaService = new MediaService(this.chatService, this.getAuth());
        this.pushService = new PushService(this.chatModel);
        this.startRealtime();
        void registerServiceWorker();
        void this.pushService.sync().catch(() => false);
    }

    /** Token de mídia no modelo session (/mediaToken) para os formatters montarem as URLs de avatar e anexo. */
    private syncMediaToken(session: AuthSession): void {
        (this.getModel("session") as JSONModel).setProperty("/mediaToken", session.MediaToken ?? "");
    }

    private startRealtime(): void {
        const realtime = new RealtimeService((forceRefresh) => this.buildWsUrl(forceRefresh));
        const presence = this.getPresence();

        realtime.on("presence.snapshot", (payload) => presence.setSnapshot(payload.OnlineUserIds ?? []));
        realtime.on("presence.changed", (payload) => presence.setUserOnline(payload.UserId, payload.IsOnline, payload.LastSeenAt));
        realtime.on("typing", (payload) => presence.markActivity(payload.ConversationId, payload.UserId, payload.Activity ?? "typing"));

        this.realtime = realtime;
        realtime.start();
    }

    private async buildWsUrl(forceRefresh: boolean): Promise<string | null> {
        const auth = this.getAuth();
        const hasSession = forceRefresh ? await auth.handleUnauthorized() : await auth.ensureFreshSession();

        if (!hasSession) {
            return null;
        }

        const { wsUrl } = getRuntimeConfig();
        const separator = wsUrl.includes("?") ? "&" : "?";

        return `${wsUrl}${separator}token=${encodeURIComponent(auth.getAccessToken() ?? "")}`;
    }

}
