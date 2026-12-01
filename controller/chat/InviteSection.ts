import Filter from "sap/ui/model/Filter";
import FilterOperator from "sap/ui/model/FilterOperator";
import type Event from "sap/ui/base/Event";
import type Control from "sap/ui/core/Control";
import type Dialog from "sap/m/Dialog";
import type List from "sap/m/List";
import type JSONModel from "sap/ui/model/json/JSONModel";
import type Context from "sap/ui/model/odata/v4/Context";
import type ODataListBinding from "sap/ui/model/odata/v4/ODataListBinding";
import type { GroupInvitePreview } from "../../service/ChatService";
import type { ConversationChangedPayload } from "../../service/RealtimeEvents";
import type Chat from "../Chat.controller";
import formatter from "../../model/formatter";
import { decodeInviteToken } from "../../util/invite";

const CREATE_STATE = { expiresInHours: "168", maxUses: "0", id: "", token: "", link: "", expiresAt: "" };
const JOIN_STATE = { token: "", name: "", description: "", memberCount: 0, status: "Loading", expiresAt: "" };

/**
 * Links de convite de grupo: criar e revogar (dono/admin) na conversa aberta e entrar
 * pela rota #/join/<token>. O link com o token só aparece no retorno da criação;
 * a lista de convites e a prévia vêm direto do OData, sem JSONModel de dados.
 */
export default class InviteSection {

    public readonly formatter = formatter;

    private createDialog?: Dialog;

    private joinDialog?: Dialog;

    public constructor(private readonly controller: Chat) { }

    public init(): void {
        // Outro membro entrou pelo link: o contador de usos muda sem ação minha.
        this.controller.getRealtime().on("members.changed", this.onMembersChanged);
    }

    public destroy(): void {
        this.controller.getRealtime().off("members.changed", this.onMembersChanged);
        this.createDialog?.destroy();
        this.joinDialog?.destroy();
    }

    /** Dono/admin abre o diálogo na conversa em tela (o servidor valida o papel). */
    public onCreate = async (): Promise<void> => {
        if (!this.controller.getOpenConversationId()) {
            return;
        }

        try {
            const dialog = await this.getCreateDialog();

            this.createState().setData({ ...CREATE_STATE });
            await this.refreshInviteList();
            dialog.open();
        } catch (error) {
            await this.controller.handleError(error, "inviteCreateError");
        }
    };

    public onCloseCreate = (): void => {
        // Não guardar o link: o token não pode ser lido de novo depois do retorno da criação.
        this.createState().setData({ ...CREATE_STATE });
        this.createDialog?.close();
    };

    public onConfirmCreate = async (): Promise<void> => {
        const state = this.createState();
        const dialog = this.createDialog;

        try {
            dialog?.setBusy(true);
            const invite = await this.controller.getChatService().createGroupInvite(
                this.controller.getOpenConversationId(),
                Number(state.getProperty("/expiresInHours")),
                Number(state.getProperty("/maxUses"))
            );

            state.setProperty("/id", invite.ID ?? "");
            state.setProperty("/token", invite.Token ?? "");
            state.setProperty("/link", this.inviteUrl(invite.Token ?? ""));
            state.setProperty("/expiresAt", invite.ExpiresAt ?? "");
            await this.refreshInviteList();
        } catch (error) {
            await this.controller.handleError(error, "inviteCreateError");
        } finally {
            dialog?.setBusy(false);
        }
    };

    public onCopyLink = async (): Promise<void> => {
        const link = this.createState().getProperty("/link") as string;

        if (!link) {
            return;
        }

        try {
            /* eslint-disable fiori-custom/sap-no-navigator -- clipboard é a única API de cópia do navegador */
            if (!navigator.clipboard?.writeText) {
                throw new Error("clipboard unavailable");
            }

            await navigator.clipboard.writeText(link);
            /* eslint-enable fiori-custom/sap-no-navigator */

            this.controller.showToast("inviteLinkCopied");
        } catch {
            this.controller.showToast("inviteCopyError");
        }
    };

    /**
     * Revoga o convite da linha.
     * @param event Evento do botão na linha da lista OData.
     */
    public onRevoke = async (event: Event): Promise<void> => {
        const inviteId = (event.getSource<Control>().getBindingContext() as Context | null)?.getProperty("ID") as string | undefined;

        if (!inviteId || !await this.controller.confirm("confirmRevokeInvite")) {
            return;
        }

        const dialog = this.createDialog;

        try {
            dialog?.setBusy(true);
            await this.controller.getChatService().revokeGroupInvite(inviteId);

            if (this.createState().getProperty("/id") === inviteId) {
                this.createState().setData({ ...CREATE_STATE });
            }

            this.controller.showToast("inviteRevoked");
            await this.refreshInviteList();
        } catch (error) {
            await this.controller.handleError(error, "inviteRevokeError");
        } finally {
            dialog?.setBusy(false);
        }
    };

    /**
     * Rota join: mostra a prévia e deixa entrar; já membro entra sem consumir uso.
     * @param token Token lido da rota (pode vir codificado na URL).
     */
    public onLinkMatched = async (token: string): Promise<void> => {
        const decoded = decodeInviteToken(token);

        try {
            const dialog = await this.getJoinDialog();

            this.joinState().setData({ ...JOIN_STATE, token: decoded });
            dialog.open();

            const preview = await this.controller.getChatService().previewGroupInvite(decoded);

            this.applyPreview(preview);
        } catch (error) {
            this.joinState().setProperty("/status", "Invalid");
            await this.controller.handleError(error, "invitePreviewError");
        }
    };

    public onCloseJoin = (): void => {
        this.joinDialog?.close();
    };

    public onAccept = async (): Promise<void> => {
        const token = this.joinState().getProperty("/token") as string;

        if (!token) {
            return;
        }

        const dialog = this.joinDialog;

        try {
            dialog?.setBusy(true);
            const conversationId = await this.controller.getChatService().acceptGroupInvite(token);

            dialog?.close();
            this.controller.conversations.refresh();
            this.controller.openInvitedConversation(conversationId);
        } catch (error) {
            await this.controller.handleError(error, "inviteJoinError");
        } finally {
            dialog?.setBusy(false);
        }
    };

    /**
     * Atualiza o contador de usos quando outra pessoa entra pelo link.
     * @param payload Evento members.changed do WebSocket.
     */
    private readonly onMembersChanged = (payload: ConversationChangedPayload): void => {
        if (payload.ConversationId === this.controller.getOpenConversationId()) {
            void this.refreshInviteList();
        }
    };

    /** Lista OData /GroupInvites: só convites não revogados e ainda válidos do grupo atual. */
    public async refreshInviteList(): Promise<void> {
        const list = this.controller.getFragmentControl<List>("inviteList");
        const binding = list?.getBinding("items") as ODataListBinding | undefined;

        if (!binding) {
            return;
        }

        binding.filter([
            new Filter("Conversation_ID", FilterOperator.EQ, this.controller.getOpenConversationId()),
            new Filter("RevokedAt", FilterOperator.EQ, null),
            new Filter("ExpiresAt", FilterOperator.GT, new Date().toISOString())
        ]);

        if (binding.isSuspended()) {
            binding.resume();
            return;
        }

        await binding.requestRefresh("$auto");
    }

    private applyPreview(preview: GroupInvitePreview): void {
        const state = this.joinState();

        state.setProperty("/name", preview.Name ?? "");
        state.setProperty("/description", preview.Description ?? "");
        state.setProperty("/memberCount", preview.MemberCount ?? 0);
        state.setProperty("/expiresAt", preview.ExpiresAt ?? "");
        state.setProperty("/status", preview.Status ?? "Invalid");
    }

    private inviteUrl(token: string): string {
        const url = new URL(window.location.href);

        url.hash = `/join/${encodeURIComponent(token)}`;

        return url.toString();
    }

    private createState(): JSONModel {
        return this.createDialog?.getModel("compose") as JSONModel;
    }

    private joinState(): JSONModel {
        return this.joinDialog?.getModel("compose") as JSONModel;
    }

    private async getCreateDialog(): Promise<Dialog> {
        this.createDialog ??= await this.controller.loadDialog("CreateInviteDialog", this, { ...CREATE_STATE });

        return this.createDialog;
    }

    private async getJoinDialog(): Promise<Dialog> {
        this.joinDialog ??= await this.controller.loadDialog("JoinGroupDialog", this, { ...JOIN_STATE });

        return this.joinDialog;
    }

}
