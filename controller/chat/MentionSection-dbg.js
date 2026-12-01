sap.ui.define(["sap/ui/core/Fragment", "sap/ui/model/Filter", "sap/ui/model/FilterOperator", "../../model/formatter"], function (Fragment, Filter, FilterOperator, __formatter) {
  "use strict";

  function _interopRequireDefault(obj) {
    return obj && obj.__esModule && typeof obj.default !== "undefined" ? obj.default : obj;
  }
  const formatter = _interopRequireDefault(__formatter);
  /** Token de menção antes do cursor: o @ não pode vir colado em outra palavra (mesma regra da renderização). */
  const MENTION_TOKEN = /(^|[^\p{L}\p{N}_@])@([A-Za-z0-9_.]{0,30})$/u;
  const FILTER_DEBOUNCE_MS = 150;
  const PAGE_SIZE = 20;
  const ACTIVE_CLASS = "rsMentionActive";
  /**
   * Autocompletar de @menção no composer: membros da conversa aberta (/Members filtrado pela conversa) e,
   * para dono ou admin fora do Direct, "@todos". O teclado é tratado pelo ComposerSection; aqui só se insere o texto.
   * Enquanto o filtro não chega, Enter e Tab são consumidos sem enviar nem escolher um item antigo.
   */
  class MentionSection {
    formatter = formatter;
    token = null;
    conversationId = "";
    activeIndex = 0;
    filtering = false;
    filterRun = 0;
    constructor(controller) {
      this.controller = controller;
    }
    destroy() {
      window.clearTimeout(this.filterTimer);
      this.popover?.destroy();
    }
    isOpen() {
      return this.popover?.isOpen() === true;
    }

    /** A cada digitação: o "@..." antes do cursor abre o autocompletar e refiltra; sem token, fecha. */
    onDraftChange() {
      const token = this.findToken();
      if (!token) {
        this.dismiss();
        return;
      }
      this.token = token;
      this.conversationId = this.controller.getOpenConversationId();
      void this.getPopover().then(() => this.scheduleFilter(token.term));
    }

    /** Seta para cima/baixo: move o destaque. Devolve true se o autocompletar tratou a tecla. */
    moveHighlight(step) {
      const count = this.entries().length;
      if (!this.isOpen() || this.filtering || !count) {
        return false;
      }
      this.activeIndex = (this.activeIndex + step + count) % count;
      this.paintHighlight();
      return true;
    }

    /**
     * Enter ou Tab com o autocompletar aberto: insere a menção destacada, sem enviar.
     * Devolve true quando consumiu a tecla (inclusive enquanto o filtro ainda chega).
     */
    pickActive() {
      if (!this.isOpen()) {
        return false;
      }
      if (this.filtering) {
        return true;
      }
      const entry = this.entries()[this.activeIndex];
      if (!entry) {
        return false;
      }
      this.insert(this.usernameOf(entry));
      return true;
    }

    /** Esc: fecha o autocompletar sem cancelar a resposta ou edição. Devolve true se estava aberto. */
    dismiss() {
      const wasOpen = this.isOpen();
      window.clearTimeout(this.filterTimer);
      this.filtering = false;
      this.filterRun += 1;
      this.popover?.close();
      this.token = null;
      this.syncAria();
      return wasOpen;
    }
    onPickMember = event => {
      this.insert(this.usernameOf(event.getSource()));
    };
    onPickAll = () => {
      this.insert(this.controller.getText("mentionAll"));
    };

    /** Lista de membros renderizada: o destaque volta ao primeiro item. */
    onMembersUpdated = () => {
      this.activeIndex = 0;
      this.paintHighlight();
    };
    findToken() {
      const draft = this.controller.getUiModel().getProperty("/draft");
      const caret = this.getInputDom()?.selectionStart ?? draft.length;
      const match = MENTION_TOKEN.exec(draft.slice(0, caret));
      if (!match) {
        return null;
      }
      const term = match[2];
      return {
        start: caret - term.length - 1,
        end: caret,
        term
      };
    }
    scheduleFilter(term) {
      window.clearTimeout(this.filterTimer);
      this.filtering = true;
      this.filterTimer = window.setTimeout(() => void this.applyFilters(term), FILTER_DEBOUNCE_MS);
    }

    /** Aplica o filtro, espera a primeira página chegar e então libera Enter e Tab (ignora respostas de filtros antigos). */
    async applyFilters(term) {
      const run = ++this.filterRun;
      const binding = this.getMemberBinding();
      this.controller.getUiModel().setProperty("/mentionAllVisible", this.canMentionAll());
      if (binding) {
        binding.filter(this.buildFilters(term));
        if (binding.isSuspended()) {
          binding.resume();
        }
      }
      try {
        await binding?.requestContexts(0, PAGE_SIZE);
      } catch {
        // sem lista: Enter volta a enviar a mensagem normalmente
      }
      if (run === this.filterRun) {
        this.filtering = false;
        this.activeIndex = 0;
        this.paintHighlight();
      }
    }
    async getPopover() {
      this.popover ??= await this.getLoading();
      if (!this.isOpen() && this.token) {
        this.popover.openBy(this.getInput());
        this.syncAria();
      }
      return this.popover;
    }
    getLoading() {
      this.loading ??= this.loadPopover();
      return this.loading;
    }
    async loadPopover() {
      const view = this.controller.getView();
      const popover = await Fragment.load({
        id: view?.getId(),
        name: "apps.dflc.resenha.view.fragments.MentionPopover",
        controller: this
      });
      popover.setInitialFocus(this.getInput());
      view?.addDependent(popover);
      return popover;
    }

    /** Nome de usuário ou o rótulo de "todos" (a palavra vem do i18n: pt "todos", en "all"). */
    usernameOf(item) {
      if (item === this.getAllItem()) {
        return this.controller.getText("mentionAll");
      }
      return item.getBindingContext()?.getProperty("User/Username") ?? "";
    }

    /** Opções na ordem de exibição: "@todos" (se visível) e depois os membros. */
    entries() {
      const all = this.controller.getUiModel().getProperty("/mentionAllVisible") === true ? [this.getAllItem()] : [];
      return [...all, ...(this.getMemberList()?.getItems() ?? [])];
    }
    paintHighlight() {
      const entries = this.entries();
      entries.forEach((item, index) => item.toggleStyleClass(ACTIVE_CLASS, index === this.activeIndex));
      this.syncAria();
    }

    /** Ligação com leitores de tela: o campo anuncia a lista e o item ativo. */
    syncAria() {
      const input = this.getInputDom();
      if (!input) {
        return;
      }
      const active = this.entries()[this.activeIndex];
      input.setAttribute("aria-autocomplete", "list");
      input.setAttribute("aria-expanded", String(this.isOpen()));
      if (this.popover) {
        input.setAttribute("aria-controls", this.popover.getId());
      }
      if (active && this.isOpen()) {
        input.setAttribute("aria-activedescendant", active.getId());
      } else {
        input.removeAttribute("aria-activedescendant");
      }
    }

    /** Filtro: conversa aberta, não eu, e (se há termo) nome ou username contêm o termo. */
    buildFilters(term) {
      const filters = [new Filter({
        path: "Conversation_ID",
        operator: FilterOperator.EQ,
        value1: this.conversationId
      }), new Filter({
        path: "User_ID",
        operator: FilterOperator.NE,
        value1: this.controller.getMyId()
      })];
      if (term) {
        filters.push(new Filter({
          filters: [new Filter({
            path: "User/DisplayName",
            operator: FilterOperator.Contains,
            value1: term,
            caseSensitive: false
          }), new Filter({
            path: "User/Username",
            operator: FilterOperator.Contains,
            value1: term,
            caseSensitive: false
          })],
          and: false
        }));
      }
      return filters;
    }
    canMentionAll() {
      const context = this.controller.byId("messagesPage").getBindingContext();
      return formatter.canMentionAll(context?.getProperty("Kind"), context?.getProperty("MyRole"));
    }

    /** Troca o "@termo" pelo "@usuario " e põe o cursor depois dele. O foco é síncrono (toque no celular precisa dele). */
    insert(username) {
      const token = this.token;
      if (!token) {
        return;
      }
      const input = this.getInput();
      const ui = this.controller.getUiModel();
      const draft = ui.getProperty("/draft");
      const caret = token.start + username.length + 2;
      input.focus();
      ui.setProperty("/draft", `${draft.slice(0, token.start)}@${username} ${draft.slice(token.end)}`);
      this.dismiss();
      window.setTimeout(() => this.getInputDom()?.setSelectionRange(caret, caret), 0);
    }
    getInputDom() {
      return this.getInput().getFocusDomRef();
    }
    getInput() {
      return this.controller.byId("composerInput");
    }
    getAllItem() {
      return this.controller.getFragmentControl("mentionAllItem");
    }

    /** O fragmento do autocompletar só existe depois da primeira abertura. */
    getMemberList() {
      return this.controller.getFragmentControl("mentionList");
    }
    getMemberBinding() {
      return this.getMemberList()?.getBinding("items");
    }
  }
  return MentionSection;
});
//# sourceMappingURL=MentionSection-dbg.js.map
