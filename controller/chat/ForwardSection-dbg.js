sap.ui.define(["sap/ui/model/Filter", "sap/ui/model/FilterOperator", "../../model/formatter", "../../util/conversationFilter"], function (Filter, FilterOperator, __formatter, ____util_conversationFilter) {
  "use strict";

  function _interopRequireDefault(obj) {
    return obj && obj.__esModule && typeof obj.default !== "undefined" ? obj.default : obj;
  }
  const formatter = _interopRequireDefault(__formatter);
  const conversationSearchFilter = ____util_conversationFilter["conversationSearchFilter"];
  const FORWARD_LIMIT = 5;
  const SEARCH_DEBOUNCE_MS = 250;

  /**
   * Encaminha uma mensagem para até FORWARD_LIMIT conversas onde eu posso postar.
   * A lista são as minhas participações não arquivadas (/Members); busca, seleção e contagem ficam no JSONModel "compose".
   */
  class ForwardSection {
    formatter = formatter;
    constructor(controller) {
      this.controller = controller;
    }
    destroy() {
      window.clearTimeout(this.searchTimer);
      this.dialog?.destroy();
    }

    /** Abre para a mensagem escolhida; sem mudança de busca a lista só é relida, com a busca mudada os filtros são reaplicados. */
    open = async messageId => {
      window.clearTimeout(this.searchTimer);
      try {
        const dialog = await this.getDialog();
        const hadNoSearch = this.getState().getProperty("/term") === "";
        this.getState().setData({
          messageId,
          term: "",
          selected: [],
          max: FORWARD_LIMIT
        });
        this.getList().removeSelections(true);
        this.reloadList(hadNoSearch);
        dialog.open();
      } catch (error) {
        await this.controller.handleError(error, "forwardError");
      }
    };
    onSearch = event => {
      const term = event.getSource().getValue().trim();
      window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => {
        this.getState().setProperty("/term", term);
        this.applyFilter();
      }, SEARCH_DEBOUNCE_MS);
    };

    /** Desmarcar tira da escolha; marcar (inclusive Ctrl+A ou Shift) aceita só até completar o limite. */
    onSelectionChange = event => {
      const items = event.getParameter("listItems");
      if (event.getParameter("selected") === true) {
        this.acceptSelection(items);
        return;
      }
      const removed = items.map(item => this.conversationIdOf(item));
      this.setSelectedIds(this.selectedIds().filter(id => !removed.includes(id)));
    };
    onForward = async () => {
      const messageId = this.getState().getProperty("/messageId");
      const selected = this.selectedIds();
      if (!selected.length) {
        return;
      }
      try {
        this.dialog?.setBusy(true);
        const created = await this.controller.getChatService().forwardMessage(messageId, selected);
        this.dialog?.close();
        if (created === 1) {
          this.controller.showToast("forwardedToOne");
        } else {
          this.controller.showToast("forwardedTo", [created]);
        }
      } catch (error) {
        await this.controller.handleError(error, "forwardError");
      } finally {
        this.dialog?.setBusy(false);
      }
    };
    onClose = () => {
      this.dialog?.close();
    };

    /** Mensagem apagada enquanto o diálogo a encaminha: o diálogo fecha e avisa. */
    closeFor(messageId) {
      if (this.dialog?.isOpen() && this.getState().getProperty("/messageId") === messageId) {
        this.dialog.close();
        this.controller.showToast("forwardSourceDeleted");
      }
    }
    async getDialog() {
      this.dialog ??= await this.controller.loadDialog("ForwardDialog", this, {
        messageId: "",
        term: "",
        selected: [],
        max: FORWARD_LIMIT
      });
      return this.dialog;
    }

    /** Aceita os itens marcados até o limite; o excedente volta a desmarcado na tela e avisa. */
    acceptSelection(items) {
      const current = this.selectedIds();
      const fresh = items.filter(item => !current.includes(this.conversationIdOf(item)));
      const room = Math.max(0, FORWARD_LIMIT - current.length);
      fresh.slice(room).forEach(item => item.setSelected(false));
      this.setSelectedIds([...current, ...fresh.slice(0, room).map(item => this.conversationIdOf(item))]);
      if (fresh.length > room) {
        this.controller.showToast("forwardMax", [FORWARD_LIMIT]);
      }
    }
    reloadList(sameFilters) {
      const binding = this.getBinding();
      if (sameFilters && binding && !binding.isSuspended()) {
        binding.refresh();
        return;
      }
      this.applyFilter();
    }

    /** Aplica busca e conversas elegíveis na binding; a binding nasce suspensa e é retomada aqui. */
    applyFilter() {
      const binding = this.getBinding();
      if (!binding) {
        return;
      }
      binding.filter(this.buildFilters());
      if (binding.isSuspended()) {
        binding.resume();
      }
    }
    buildFilters() {
      const filters = [new Filter({
        path: "User_ID",
        operator: FilterOperator.EQ,
        value1: this.controller.getMyId()
      }), new Filter({
        path: "IsArchived",
        operator: FilterOperator.EQ,
        value1: false
      }), this.postableFilter()];
      const term = this.getState().getProperty("/term");
      if (term) {
        filters.push(conversationSearchFilter(term, this.controller.getMyId()));
      }
      return filters;
    }

    /** Canal em que só admins publicam não aceita encaminhamento de membro comum (o servidor confere de novo). */
    postableFilter() {
      return new Filter({
        filters: [new Filter({
          path: "Conversation/OnlyAdminsCanPost",
          operator: FilterOperator.EQ,
          value1: false
        }), new Filter({
          path: "Role",
          operator: FilterOperator.NE,
          value1: "Member"
        })],
        and: false
      });
    }
    conversationIdOf(item) {
      return item.getBindingContext()?.getProperty("Conversation_ID");
    }
    selectedIds() {
      return this.getState().getProperty("/selected") ?? [];
    }
    setSelectedIds(ids) {
      this.getState().setProperty("/selected", ids);
    }
    getState() {
      return this.dialog?.getModel("compose");
    }
    getList() {
      return this.controller.getFragmentControl("forwardList");
    }
    getBinding() {
      return this.getList().getBinding("items");
    }
  }
  return ForwardSection;
});
//# sourceMappingURL=ForwardSection-dbg.js.map
