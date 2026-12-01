sap.ui.define(["../../util/messageSearch"], function (____util_messageSearch) {
  "use strict";

  const applyMessageSearch = ____util_messageSearch["applyMessageSearch"];
  /**
   * Mensagens de todas as minhas conversas, abaixo da lista de conversas (mesmo campo de busca).
   * Tocar num resultado abre a conversa e pula até a mensagem.
   */
  class GlobalSearchSection {
    constructor(controller) {
      this.controller = controller;
    }
    init() {
      const realtime = this.controller.getRealtime();
      realtime.on("message.updated", this.onMessageChanged);
      realtime.on("message.deleted", this.onMessageChanged);
    }
    destroy() {
      const realtime = this.controller.getRealtime();
      realtime.off("message.updated", this.onMessageChanged);
      realtime.off("message.deleted", this.onMessageChanged);
    }

    /** Chamado pela busca da lista de conversas, já sem espaços nas pontas. */
    onTermChange(term) {
      this.getUi().setProperty("/globalSearch/term", term);
      applyMessageSearch(this.getBinding(), term);
    }
    onResultPress = event => {
      const context = event.getParameter("listItem")?.getBindingContext();
      const conversationId = context?.getProperty("Conversation_ID");
      const messageId = context?.getProperty("ID");
      if (!conversationId || !messageId) {
        return;
      }
      if (conversationId === this.controller.getOpenConversationId()) {
        void this.controller.messages.jumpTo(messageId);
        return;
      }
      const target = {
        conversationId,
        messageId
      };
      this.getUi().setProperty("/jumpTarget", target);
      this.controller.navTo("conversation", {
        id: conversationId
      });
    };

    /** Mensagem editada ou apagada muda o resultado: relê a lista só se ela está em uso (não suspensa). */
    onMessageChanged = () => {
      const binding = this.getBinding();
      if (binding && !binding.isSuspended()) {
        binding.refresh();
      }
    };
    getUi() {
      return this.controller.getUiModel();
    }
    getBinding() {
      return this.controller.byId("globalSearchList").getBinding("items");
    }
  }
  return GlobalSearchSection;
});
//# sourceMappingURL=GlobalSearchSection-dbg.js.map
