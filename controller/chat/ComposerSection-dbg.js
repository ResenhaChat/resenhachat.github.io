sap.ui.define([], function () {
  "use strict";

  /** Campo de mensagem: Enter envia (ou salva a edição), Shift+Enter quebra linha, Esc cancela resposta/edição, "digitando…" e rascunho por conversa. */
  class ComposerSection {
    currentConversationId = "";
    constructor(controller) {
      this.controller = controller;
    }
    init() {
      this.getInput().addEventDelegate({
        // Tecla do teclado virtual vira "Enviar" (celular); Shift+Enter não dispara sapenter e quebra a linha.
        onAfterRendering: () => this.getInput().getFocusDomRef()?.setAttribute("enterkeyhint", "send"),
        onsapenter: event => {
          if (this.isComposing(event)) {
            return;
          }
          event.preventDefault();
          if (!this.controller.mention.pickActive()) {
            void this.onSend();
          }
        },
        onsapescape: event => {
          if (this.controller.mention.dismiss()) {
            event.preventDefault();
            return;
          }
          this.controller.messageActions.cancelCurrent();
        },
        onsapup: event => this.consumeKey(event, () => this.controller.mention.moveHighlight(-1)),
        onsapdown: event => this.consumeKey(event, () => this.controller.mention.moveHighlight(1)),
        onsaptabnext: event => this.consumeKey(event, () => this.controller.mention.pickActive())
      });
    }

    /** Teclas do autocompletar: nada acontece durante a composição de IME (acentos e CJK). */
    consumeKey(event, handle) {
      if (!this.isComposing(event) && handle()) {
        event.preventDefault();
      }
    }

    /** Guarda o rascunho da conversa atual e carrega o da nova; resposta e edição não passam de uma conversa para outra. */
    switchTo(conversationId) {
      const ui = this.controller.getUiModel();
      this.controller.messageActions.resetForConversation();
      this.controller.mention.dismiss();
      this.controller.linkPreview.reset();
      if (this.currentConversationId) {
        ui.setProperty(`/drafts/${this.currentConversationId}`, ui.getProperty("/draft"));
      }
      this.currentConversationId = conversationId;
      ui.setProperty("/draft", ui.getProperty(`/drafts/${conversationId}`) ?? "");
      this.controller.linkPreview.onDraftChange(conversationId);
    }
    onLiveChange = () => {
      const draft = this.controller.getUiModel().getProperty("/draft");
      if (draft.trim() && this.currentConversationId) {
        this.controller.getRealtime().sendTyping(this.currentConversationId);
      }
      this.controller.mention.onDraftChange();
      this.controller.linkPreview.onDraftChange(this.currentConversationId);
    };
    onSend = async () => {
      if (this.controller.getUiModel().getProperty("/editing")) {
        await this.controller.messageActions.onSaveEdit();
        return;
      }
      await this.sendText();
    };

    /** Botão principal: editando salva; com texto envia; com o campo vazio começa a gravar o áudio. */
    onPrimary = () => {
      const ui = this.controller.getUiModel();
      const draft = ui.getProperty("/draft").trim();
      if (draft || ui.getProperty("/editing")) {
        void this.onSend();
      } else {
        void this.controller.audio.onStart();
      }
    };
    async sendText() {
      const ui = this.controller.getUiModel();
      const text = ui.getProperty("/draft").trim();
      const conversationId = this.currentConversationId;
      const replyToId = this.controller.messageActions.getReplyId();
      if (!text || !conversationId || ui.getProperty("/sending") === true) {
        return;
      }
      ui.setProperty("/sending", true);
      try {
        await this.controller.getChatService().sendMessage(conversationId, text, replyToId, undefined, undefined, this.controller.linkPreview.sendOption(conversationId, text));
        ui.setProperty("/draft", "");
        this.controller.linkPreview.forgetDismissal(conversationId);
        this.controller.linkPreview.reset();
        this.controller.messageActions.forgetSentReply(replyToId);
        this.controller.messages.refreshMessages();
        this.controller.conversations.refresh();
      } catch (error) {
        await this.controller.handleError(error, "sendError");
      } finally {
        ui.setProperty("/sending", false);
        this.getInput().focus();
      }
    }

    /** Enter durante a composição de IME (acentos, CJK) confirma a escolha e não envia. */
    isComposing(event) {
      return event.originalEvent?.isComposing === true;
    }
    getInput() {
      return this.controller.byId("composerInput");
    }
  }
  return ComposerSection;
});
//# sourceMappingURL=ComposerSection-dbg.js.map
