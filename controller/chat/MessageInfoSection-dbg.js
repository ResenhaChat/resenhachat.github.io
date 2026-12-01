sap.ui.define(["sap/ui/model/Filter", "sap/ui/model/FilterOperator", "../../model/formatter"], function (Filter, FilterOperator, __formatter) {
  "use strict";

  function _interopRequireDefault(obj) {
    return obj && obj.__esModule && typeof obj.default !== "undefined" ? obj.default : obj;
  }
  const formatter = _interopRequireDefault(__formatter);
  /**
   * Informações da mensagem: Leitura (só o remetente, função MessageReceipts) e Reações (lista /Reactions filtrada pela mensagem).
   * Estado do diálogo (mensagem, aba, grupos da leitura) fica no JSONModel "compose"; os dados vêm do servidor.
   */
  class MessageInfoSection {
    formatter = formatter;
    constructor(controller) {
      this.controller = controller;
    }
    destroy() {
      this.dialog?.destroy();
    }

    /** Remetente vê Leitura e Reações; os outros só Reações. Em canal a leitura é só a contagem. */
    open = async (message, showReceipts) => {
      const messageId = message.getProperty("ID");
      try {
        const dialog = await this.getDialog();
        const reopened = this.getState().getProperty("/messageId") === messageId;
        this.getState().setData({
          messageId,
          showReceipts,
          isChannel: message.getProperty("Conversation/Kind") === "Channel",
          channelSummary: "",
          readers: [],
          delivered: [],
          pending: []
        });
        this.reloadReactions(messageId, reopened);
        dialog.open();
        if (showReceipts) {
          await this.loadReceipts(messageId);
        }
      } catch (error) {
        await this.controller.handleError(error, "infoError");
      }
    };

    /** Tique mudou com o diálogo de Leitura aberto: a leitura é pedida de novo. Sem diálogo aberto não faz nada. */
    refreshReceipts() {
      if (!this.dialog?.isOpen() || this.getState().getProperty("/showReceipts") !== true) {
        return;
      }
      const messageId = this.getState().getProperty("/messageId");
      void this.loadReceipts(messageId).catch(error => this.controller.handleError(error, "infoError"));
    }

    /** Reação mudou com o diálogo aberto nessa mensagem: a lista de reações é relida. */
    onReactionsChanged(messageId) {
      if (this.dialog?.isOpen() && this.getState().getProperty("/messageId") === messageId) {
        this.getReactionBinding()?.refresh();
      }
    }
    onClose = () => {
      this.dialog?.close();
    };

    /** Mensagem apagada enquanto as Informações dela estão abertas: o diálogo fecha. */
    closeFor(messageId) {
      if (this.dialog?.isOpen() && this.getState().getProperty("/messageId") === messageId) {
        this.dialog.close();
      }
    }
    async loadReceipts(messageId) {
      const receipts = await this.controller.getChatService().findReceipts(messageId);
      if (this.dialog && this.getState().getProperty("/messageId") === messageId) {
        this.showReceipts(receipts);
      }
    }
    showReceipts(receipts) {
      this.getState().setData({
        ...groupReceipts(receipts.Items),
        channelSummary: this.controller.getText("infoChannelCounts", [receipts.ReadCount, receipts.Total])
      }, true);
    }

    /** Filtra /Reactions pela mensagem; a binding nasce suspensa no fragmento e é retomada aqui. Reabrir a mesma mensagem só relê. */
    reloadReactions(messageId, reopened) {
      const binding = this.getReactionBinding();
      if (!binding) {
        return;
      }
      if (binding.isSuspended()) {
        binding.filter([new Filter({
          path: "Message_ID",
          operator: FilterOperator.EQ,
          value1: messageId
        })]);
        binding.resume();
      } else if (reopened) {
        binding.refresh();
      } else {
        binding.filter([new Filter({
          path: "Message_ID",
          operator: FilterOperator.EQ,
          value1: messageId
        })]);
      }
    }
    async getDialog() {
      this.dialog ??= await this.controller.loadDialog("MessageInfoDialog", this, {
        messageId: "",
        showReceipts: false,
        isChannel: false,
        channelSummary: "",
        readers: [],
        delivered: [],
        pending: []
      });
      return this.dialog;
    }

    /** Só chamado com o diálogo já criado (open, refreshReceipts e handlers com diálogo aberto). */
    getState() {
      return this.dialog?.getModel("compose");
    }
    getReactionBinding() {
      return this.controller.getFragmentControl("infoReactionList").getBinding("items");
    }
  }

  /** Lidas (hora da leitura), entregues e não entregues ainda; cada grupo aparece só se tiver gente. */
  function groupReceipts(items) {
    const groups = {
      readers: [],
      delivered: [],
      pending: []
    };
    items.forEach(item => {
      const name = item.DisplayName ?? "";
      if (item.ReadAt) {
        groups.readers.push({
          DisplayName: name,
          At: item.ReadAt
        });
      } else if (item.DeliveredAt) {
        groups.delivered.push({
          DisplayName: name,
          At: item.DeliveredAt
        });
      } else {
        groups.pending.push({
          DisplayName: name,
          At: null
        });
      }
    });
    return groups;
  }
  return MessageInfoSection;
});
//# sourceMappingURL=MessageInfoSection-dbg.js.map
