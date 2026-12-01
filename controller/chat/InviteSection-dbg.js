sap.ui.define(["sap/ui/model/Filter", "sap/ui/model/FilterOperator", "../../model/formatter", "../../util/invite"], function (Filter, FilterOperator, __formatter, ____util_invite) {
  "use strict";

  function _interopRequireDefault(obj) {
    return obj && obj.__esModule && typeof obj.default !== "undefined" ? obj.default : obj;
  }
  const formatter = _interopRequireDefault(__formatter);
  const decodeInviteToken = ____util_invite["decodeInviteToken"];
  const CREATE_STATE = {
    expiresInHours: "168",
    maxUses: "0",
    id: "",
    token: "",
    link: "",
    expiresAt: ""
  };
  const JOIN_STATE = {
    token: "",
    name: "",
    description: "",
    memberCount: 0,
    status: "Loading",
    expiresAt: ""
  };

  /**
   * Links de convite de grupo: criar e revogar (dono/admin) na conversa aberta e entrar
   * pela rota #/join/<token>. O link com o token só aparece no retorno da criação;
   * a lista de convites e a prévia vêm direto do OData, sem JSONModel de dados.
   */
  class InviteSection {
    formatter = formatter;
    constructor(controller) {
      this.controller = controller;
    }
    init() {
      // Outro membro entrou pelo link: o contador de usos muda sem ação minha.
      this.controller.getRealtime().on("members.changed", this.onMembersChanged);
    }
    destroy() {
      this.controller.getRealtime().off("members.changed", this.onMembersChanged);
      this.createDialog?.destroy();
      this.joinDialog?.destroy();
    }

    /** Dono/admin abre o diálogo na conversa em tela (o servidor valida o papel). */
    onCreate = async () => {
      if (!this.controller.getOpenConversationId()) {
        return;
      }
      try {
        const dialog = await this.getCreateDialog();
        this.createState().setData({
          ...CREATE_STATE
        });
        await this.refreshInviteList();
        dialog.open();
      } catch (error) {
        await this.controller.handleError(error, "inviteCreateError");
      }
    };
    onCloseCreate = () => {
      // Não guardar o link: o token não pode ser lido de novo depois do retorno da criação.
      this.createState().setData({
        ...CREATE_STATE
      });
      this.createDialog?.close();
    };
    onConfirmCreate = async () => {
      const state = this.createState();
      const dialog = this.createDialog;
      try {
        dialog?.setBusy(true);
        const invite = await this.controller.getChatService().createGroupInvite(this.controller.getOpenConversationId(), Number(state.getProperty("/expiresInHours")), Number(state.getProperty("/maxUses")));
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
    onCopyLink = async () => {
      const link = this.createState().getProperty("/link");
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
    onRevoke = async event => {
      const inviteId = event.getSource().getBindingContext()?.getProperty("ID");
      if (!inviteId || !(await this.controller.confirm("confirmRevokeInvite"))) {
        return;
      }
      const dialog = this.createDialog;
      try {
        dialog?.setBusy(true);
        await this.controller.getChatService().revokeGroupInvite(inviteId);
        if (this.createState().getProperty("/id") === inviteId) {
          this.createState().setData({
            ...CREATE_STATE
          });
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
    onLinkMatched = async token => {
      const decoded = decodeInviteToken(token);
      try {
        const dialog = await this.getJoinDialog();
        this.joinState().setData({
          ...JOIN_STATE,
          token: decoded
        });
        dialog.open();
        const preview = await this.controller.getChatService().previewGroupInvite(decoded);
        this.applyPreview(preview);
      } catch (error) {
        this.joinState().setProperty("/status", "Invalid");
        await this.controller.handleError(error, "invitePreviewError");
      }
    };
    onCloseJoin = () => {
      this.joinDialog?.close();
    };
    onAccept = async () => {
      const token = this.joinState().getProperty("/token");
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
    onMembersChanged = payload => {
      if (payload.ConversationId === this.controller.getOpenConversationId()) {
        void this.refreshInviteList();
      }
    };

    /** Lista OData /GroupInvites: só convites não revogados e ainda válidos do grupo atual. */
    async refreshInviteList() {
      const list = this.controller.getFragmentControl("inviteList");
      const binding = list?.getBinding("items");
      if (!binding) {
        return;
      }
      binding.filter([new Filter("Conversation_ID", FilterOperator.EQ, this.controller.getOpenConversationId()), new Filter("RevokedAt", FilterOperator.EQ, null), new Filter("ExpiresAt", FilterOperator.GT, new Date().toISOString())]);
      if (binding.isSuspended()) {
        binding.resume();
        return;
      }
      await binding.requestRefresh("$auto");
    }
    applyPreview(preview) {
      const state = this.joinState();
      state.setProperty("/name", preview.Name ?? "");
      state.setProperty("/description", preview.Description ?? "");
      state.setProperty("/memberCount", preview.MemberCount ?? 0);
      state.setProperty("/expiresAt", preview.ExpiresAt ?? "");
      state.setProperty("/status", preview.Status ?? "Invalid");
    }
    inviteUrl(token) {
      const url = new URL(window.location.href);
      url.hash = `/join/${encodeURIComponent(token)}`;
      return url.toString();
    }
    createState() {
      return this.createDialog?.getModel("compose");
    }
    joinState() {
      return this.joinDialog?.getModel("compose");
    }
    async getCreateDialog() {
      this.createDialog ??= await this.controller.loadDialog("CreateInviteDialog", this, {
        ...CREATE_STATE
      });
      return this.createDialog;
    }
    async getJoinDialog() {
      this.joinDialog ??= await this.controller.loadDialog("JoinGroupDialog", this, {
        ...JOIN_STATE
      });
      return this.joinDialog;
    }
  }
  return InviteSection;
});
//# sourceMappingURL=InviteSection-dbg.js.map
