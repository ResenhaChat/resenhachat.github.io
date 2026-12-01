sap.ui.define(["sap/ui/model/Filter", "sap/ui/model/FilterOperator", "sap/m/MessageBox", "../../model/formatter", "./MessagesSection", "../../util/errors"], function (Filter, FilterOperator, MessageBox, __formatter, ___MessagesSection, ____util_errors) {
  "use strict";

  function _interopRequireDefault(obj) {
    return obj && obj.__esModule && typeof obj.default !== "undefined" ? obj.default : obj;
  }
  const formatter = _interopRequireDefault(__formatter);
  const PIN_FIELDS = ___MessagesSection["PIN_FIELDS"];
  const errorDetail = ____util_errors["errorDetail"];
  const isConflict = ____util_errors["isConflict"];
  /**
   * Faixa de fixadas abaixo do cabeçalho: /Messages filtrado pela conversa aberta e PinnedAt ne null, da mais nova para a mais antiga.
   * Uma por vez: tocar pula até a mensagem e mostra a próxima; o X desafixa. Fixar/desafixar pelo menu também passa aqui.
   */
  class PinnedSection {
    conversationId = "";

    /** Mensagem mostrada agora: a lista pode reordenar, então a posição segue o ID. */
    shownId = "";
    onMessagePinned = payload => {
      if (payload.ConversationId !== this.controller.getOpenConversationId()) {
        return;
      }
      this.refreshBar();
      if (this.controller.messages.findContext(payload.MessageId)) {
        void this.controller.messages.refreshMessage(payload.MessageId, PIN_FIELDS).catch(() => undefined);
      }
    };

    /** Mensagem editada ou apagada na conversa aberta: a faixa relê o texto e o que sai de fixada. */
    onMessageChanged = payload => {
      if (payload.ConversationId === this.controller.getOpenConversationId()) {
        this.refreshBar();
      }
    };
    onReconnected = () => {
      this.refreshBar();
    };
    constructor(controller) {
      this.controller = controller;
    }
    init() {
      const realtime = this.controller.getRealtime();
      realtime.on("message.pinned", this.onMessagePinned);
      realtime.on("message.updated", this.onMessageChanged);
      realtime.on("message.deleted", this.onMessageChanged);
      realtime.on("reconnected", this.onReconnected);
    }
    destroy() {
      const realtime = this.controller.getRealtime();
      realtime.off("message.pinned", this.onMessagePinned);
      realtime.off("message.updated", this.onMessageChanged);
      realtime.off("message.deleted", this.onMessageChanged);
      realtime.off("reconnected", this.onReconnected);
    }

    /** Mesma conversa: só relê a faixa (o filtro não muda, então o binding não faria request). Outra: zera e filtra. */
    switchTo(conversationId) {
      if (conversationId === this.conversationId) {
        this.refreshBar();
        return;
      }
      const binding = this.getBinding();
      this.conversationId = conversationId;
      this.shownId = "";
      this.showAt(0, 0);
      binding?.filter([new Filter({
        path: "Conversation_ID",
        operator: FilterOperator.EQ,
        value1: conversationId
      }), new Filter({
        path: "PinnedAt",
        operator: FilterOperator.NE,
        value1: null
      })]);
      if (binding?.isSuspended()) {
        binding.resume();
      }
    }

    /** Carregou ou trocou a lista: mantém a mensagem mostrada se ainda está; senão fica na posição atual (limitada ao total). */
    onUpdateFinished = () => {
      const items = this.getItems();
      const shown = items.findIndex(item => this.idOf(item) === this.shownId);
      const current = this.controller.getUiModel().getProperty("/pinned/index");
      this.showAt(shown >= 0 ? shown : Math.min(current, Math.max(items.length - 1, 0)), items.length);
    };

    /** Tocar na faixa: pula até a fixada mostrada e passa para a próxima. */
    onOpen = event => {
      const messageId = this.idOf(event.getSource());
      if (!messageId) {
        return;
      }
      void this.controller.messages.jumpTo(messageId);
      this.showNext();
    };
    onUnpin = event => {
      void this.togglePin(event.getSource().getBindingContext());
    };

    /** Menu da mensagem: fixa, ou desafixa se já está fixada (o texto do item segue PinnedAt). */
    onMenuPin = event => {
      void this.togglePin(event.getSource().getBindingContext());
    };

    /** Sem releitura local: o servidor publica message.pinned também para quem agiu, e onMessagePinned relê. */
    async togglePin(context) {
      const messageId = context.getProperty("ID");
      const pinned = !!context.getProperty("PinnedAt");
      const chat = this.controller.getChatService();
      try {
        await (pinned ? chat.unpinMessage(messageId) : chat.pinMessage(messageId));
      } catch (error) {
        await this.reportPinError(error);
      }
    }

    /** Limite de fixadas (409): o servidor diz qual desafixar; os demais erros seguem o padrão do app. */
    async reportPinError(error) {
      if (isConflict(error)) {
        MessageBox.error(errorDetail(error), {
          title: this.controller.getText("pinLimitTitle")
        });
        return;
      }
      await this.controller.handleError(error, "pinError");
    }
    showNext() {
      const total = this.controller.getUiModel().getProperty("/pinned/total");
      const index = this.controller.getUiModel().getProperty("/pinned/index");
      if (total > 0) {
        this.showAt((index + 1) % total, total);
      }
    }
    showAt(index, total) {
      const ui = this.controller.getUiModel();
      const items = this.getItems();
      items.forEach((item, position) => item.setVisible(position === index));
      this.shownId = this.idOf(items[index]) ?? "";
      ui.setProperty("/pinned/index", index);
      ui.setProperty("/pinned/total", total);
      ui.setProperty("/pinned/label", formatter.pinnedCount(index, total));
    }

    /** Relê a faixa só quando ela tem filtro aplicado; com a binding suspensa não há o que reler. */
    refreshBar() {
      const binding = this.getBinding();
      if (binding && !binding.isSuspended()) {
        binding.refresh();
      }
    }
    idOf(item) {
      return item?.getBindingContext()?.getProperty("ID");
    }
    getItems() {
      return this.getList().getItems();
    }
    getList() {
      return this.controller.byId("pinnedList");
    }
    getBinding() {
      return this.getList().getBinding("items");
    }
  }
  return PinnedSection;
});
//# sourceMappingURL=PinnedSection-dbg.js.map
