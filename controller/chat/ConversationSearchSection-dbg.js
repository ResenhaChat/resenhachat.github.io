sap.ui.define(["../../util/messageSearch"], function (____util_messageSearch) {
  "use strict";

  const applyMessageSearch = ____util_messageSearch["applyMessageSearch"];
  const SEARCH_DEBOUNCE_MS = 300;

  /**
   * Busca nas mensagens da conversa aberta: barra abaixo do cabeçalho e resultados em /Conversations(<id>)/Messages
   * (binding relativa à página da conversa). Tocar num resultado pula até a mensagem.
   */
  class ConversationSearchSection {
    constructor(controller) {
      this.controller = controller;
    }
    init() {
      this.getField().addEventDelegate({
        onsapescape: event => {
          event.preventDefault();
          this.onClose();
        }
      });
    }
    destroy() {
      window.clearTimeout(this.searchTimer);
    }
    onOpen = () => {
      this.getUi().setProperty("/search/open", true);
      window.setTimeout(() => this.getField().focus(), 0);
    };
    onClose = () => {
      window.clearTimeout(this.searchTimer);
      this.getField().setValue("");
      this.getUi().setProperty("/search/open", false);
      this.setTerm("");
    };

    /** Conversa trocada: a busca da conversa anterior não vale para a nova. */
    reset() {
      this.onClose();
    }
    onSearchChange = event => {
      const term = event.getSource().getValue().trim();
      window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => this.setTerm(term), SEARCH_DEBOUNCE_MS);
    };
    onResultPress = event => {
      const messageId = event.getParameter("listItem")?.getBindingContext()?.getProperty("ID");
      if (messageId) {
        this.onClose();
        void this.controller.messages.jumpTo(messageId);
      }
    };
    setTerm(term) {
      this.getUi().setProperty("/search/term", term);
      applyMessageSearch(this.getBinding(), term, this.controller.getOpenConversationId());
    }
    getUi() {
      return this.controller.getUiModel();
    }
    getField() {
      return this.controller.byId("conversationSearchField");
    }
    getBinding() {
      return this.controller.byId("conversationSearchList").getBinding("items");
    }
  }
  return ConversationSearchSection;
});
//# sourceMappingURL=ConversationSearchSection-dbg.js.map
