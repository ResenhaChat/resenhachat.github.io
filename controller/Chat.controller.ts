import BaseController from "./BaseController";
import Device from "sap/ui/Device";
import type Event from "sap/ui/base/Event";
import type Avatar from "sap/m/Avatar";
import type ODataListBinding from "sap/ui/model/odata/v4/ODataListBinding";
import type { Route$PatternMatchedEvent } from "sap/ui/core/routing/Route";
import ConversationsSection from "./chat/ConversationsSection";
import MessagesSection from "./chat/MessagesSection";
import ComposerSection from "./chat/ComposerSection";
import ProfileSection from "./chat/ProfileSection";
import OnlineSection from "./chat/OnlineSection";
import InstallSection from "./chat/InstallSection";
import NotificationsSection from "./chat/NotificationsSection";
import ConversationActionsSection from "./chat/ConversationActionsSection";
import NewChatSection from "./chat/NewChatSection";
import NewConversationSection from "./chat/NewConversationSection";
import ExploreChannelsSection from "./chat/ExploreChannelsSection";
import MembersSection from "./chat/MembersSection";
import DetailsSection from "./chat/DetailsSection";
import InviteSection from "./chat/InviteSection";
import MediaSection from "./chat/MediaSection";
import PdfViewerSection from "./chat/PdfViewerSection";
import AudioSection from "./chat/AudioSection";
import AudioPlayerSection from "./chat/AudioPlayerSection";
import ViewOnceSection from "./chat/ViewOnceSection";
import MessageActionsSection from "./chat/MessageActionsSection";
import ForwardSection from "./chat/ForwardSection";
import ReactionsSection from "./chat/ReactionsSection";
import MessageInfoSection from "./chat/MessageInfoSection";
import MentionSection from "./chat/MentionSection";
import ConversationSearchSection from "./chat/ConversationSearchSection";
import GlobalSearchSection from "./chat/GlobalSearchSection";
import PinnedSection from "./chat/PinnedSection";
import LinkPreviewSection from "./chat/LinkPreviewSection";
import { isUnauthorized } from "../util/errors";

const MOBILE_LIST = "list";
const MOBILE_CHAT = "chat";
const UNAUTHORIZED_RETRY_GAP_MS = 10_000;

/**
 * @namespace apps.dflc.resenha.controller
 */
export default class Chat extends BaseController {

    public readonly conversations = new ConversationsSection(this);

    public readonly messages = new MessagesSection(this);

    public readonly composer = new ComposerSection(this);

    public readonly profile = new ProfileSection(this);

    public readonly online = new OnlineSection(this);

    public readonly install = new InstallSection(this);

    public readonly notifications = new NotificationsSection(this);

    public readonly actions = new ConversationActionsSection(this);

    public readonly newChat = new NewChatSection(this);

    public readonly newConversation = new NewConversationSection(this);

    public readonly explore = new ExploreChannelsSection(this);

    public readonly members = new MembersSection(this);

    public readonly details = new DetailsSection(this);

    public readonly invite = new InviteSection(this);

    public readonly media = new MediaSection(this);

    public readonly pdfViewer = new PdfViewerSection(this);

    public readonly audio = new AudioSection(this);

    public readonly playback = new AudioPlayerSection(this);

    public readonly viewOnce = new ViewOnceSection(this);

    public readonly messageActions = new MessageActionsSection(this);

    public readonly forward = new ForwardSection(this);

    public readonly reactions = new ReactionsSection(this);

    public readonly info = new MessageInfoSection(this);

    public readonly mention = new MentionSection(this);

    public readonly search = new ConversationSearchSection(this);

    public readonly globalSearch = new GlobalSearchSection(this);

    public readonly pinned = new PinnedSection(this);

    public readonly linkPreview = new LinkPreviewSection(this);

    private lastUnauthorizedRetry = 0;

    public onInit(): void {
        this.getRouter().getRoute("chat")?.attachPatternMatched(this.onChatMatched);
        this.getRouter().getRoute("conversation")?.attachPatternMatched(this.onConversationMatched);
        this.getRouter().getRoute("join")?.attachPatternMatched(this.onJoinMatched);
        this.bindOwnAvatar();

        this.conversations.init();
        this.messages.init();
        this.composer.init();
        this.online.init();
        this.notifications.init();
        this.details.init();
        this.invite.init();
        this.media.init();
        this.playback.init();
        this.messageActions.init();
        this.search.init();
        this.globalSearch.init();
        this.pinned.init();
    }

    public onExit(): void {
        this.getRouter().getRoute("chat")?.detachPatternMatched(this.onChatMatched);
        this.getRouter().getRoute("conversation")?.detachPatternMatched(this.onConversationMatched);
        this.getRouter().getRoute("join")?.detachPatternMatched(this.onJoinMatched);
        this.conversations.destroy();
        this.messages.destroy();
        this.profile.destroy();
        this.online.destroy();
        this.notifications.destroy();
        this.install.destroy();
        this.details.destroy();
        this.invite.destroy();
        this.newChat.destroy();
        this.newConversation.destroy();
        this.explore.destroy();
        this.members.destroy();
        this.media.destroy();
        this.pdfViewer.destroy();
        this.audio.destroy();
        this.playback.destroy();
        this.viewOnce.destroy();
        this.messageActions.destroy();
        this.forward.destroy();
        this.reactions.destroy();
        this.info.destroy();
        this.mention.destroy();
        this.search.destroy();
        this.globalSearch.destroy();
        this.pinned.destroy();
        this.linkPreview.destroy();
    }

    /** Lista de conversas carregada: atualiza o contador de não lidas (título e selo) e trata o 401. */
    public onConversationsDataReceived = (event: Event<{ error?: unknown }>): void => {
        if (!event.getParameter("error")) {
            this.conversations.updateUnread();
        }

        void this.onDataReceived(event);
    };

    /** Binding de lista com 401: renova o token e relê, no máximo uma vez a cada 10 s. */
    public onDataReceived = async (event: Event<{ error?: unknown }>): Promise<void> => {
        if (!isUnauthorized(event.getParameter("error")) || Date.now() - this.lastUnauthorizedRetry < UNAUTHORIZED_RETRY_GAP_MS) {
            return;
        }

        this.lastUnauthorizedRetry = Date.now();

        if (await this.getAuth().handleUnauthorized()) {
            event.getSource<ODataListBinding>().refresh();
        }
    };

    /** Avatar do cabeçalho lê nome e id do próprio usuário em /Me(<id>). */
    private bindOwnAvatar(): void {
        const userId = this.getAuth().getUser()?.ID;

        if (userId) {
            (this.byId("meAvatar") as Avatar).bindElement({ path: `/Me(${userId})` });
        }
    }

    private onChatMatched = (): void => {
        if (!this.hasSession()) {
            return;
        }

        if (Device.system.desktop) {
            void this.openGeneralConversation();
            return;
        }

        this.getUiModel().setProperty("/mobileView", MOBILE_LIST);
        this.stopAudio();
        this.details.onClose();
        this.messages.close();
        this.conversations.syncSelection();
    };

    private onConversationMatched = (event: Route$PatternMatchedEvent): void => {
        if (!this.hasSession()) {
            return;
        }

        const { id } = event.getParameter("arguments") as { id: string };

        this.getUiModel().setProperty("/mobileView", MOBILE_CHAT);
        this.stopAudio();
        this.composer.switchTo(id);
        this.messages.open(id);
        this.pinned.switchTo(id);
        this.search.reset();
        this.details.onConversationOpened();
        this.conversations.syncSelection();
    };

    private onJoinMatched = (event: Route$PatternMatchedEvent): void => {
        if (!this.hasSession()) {
            return;
        }

        const { token } = event.getParameter("arguments") as { token: string };

        this.getUiModel().setProperty("/mobileView", MOBILE_LIST);
        this.stopAudio();
        this.details.onClose();
        this.messages.close();
        this.conversations.syncSelection();
        void this.invite.onLinkMatched(token);
    };

    /** Convite aceito: no celular, a lista vira a entrada anterior para o voltar do sistema cair nela. */
    public openInvitedConversation(conversationId: string): void {
        if (!Device.system.desktop) {
            window.history.replaceState(window.history.state, "", "#/");
            window.history.pushState(null, "", `#/c/${conversationId}`);
        }

        this.navTo("conversation", { id: conversationId }, true);
    }

    /** Desktop abre direto a conversa geral, localizada por Kind = General (não por id fixo). */
    private async openGeneralConversation(): Promise<void> {
        try {
            const id = await this.getChatService().findGeneralConversationId();

            if (id) {
                this.navTo("conversation", { id }, true);
            }
        } catch (error) {
            await this.handleError(error, "conversationsError");
        }
    }

    /** Gravação e reproduções são da conversa em tela: ao trocar ou voltar à lista, o microfone e os áudios param. */
    private stopAudio(): void {
        this.audio.onDiscard();
        this.playback.releaseAll();
    }

    private hasSession(): boolean {
        if (this.getAuth().hasSession()) {
            return true;
        }

        this.navTo("login", {}, true);

        return false;
    }

}
