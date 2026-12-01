sap.ui.define(["sap/ui/model/Filter", "sap/ui/model/FilterOperator", "../../util/ThemeManager", "../../util/pwa", "../../util/conversationFilter"], function (Filter, FilterOperator, __ThemeManager, ____util_pwa, ____util_conversationFilter) {
  "use strict";

  function _interopRequireDefault(obj) {
    return obj && obj.__esModule && typeof obj.default !== "undefined" ? obj.default : obj;
  }
  const ThemeManager = _interopRequireDefault(__ThemeManager);
  const showUnreadCount = ____util_pwa["showUnreadCount"];
  const conversationSearchFilter = ____util_conversationFilter["conversationSearchFilter"];
  const SEARCH_DEBOUNCE_MS = 250;
  const REFRESH_DEBOUNCE_MS = 300;

  /**
   * Lista das minhas participações (/Members com IsArchived eq false, ou true na visão "Arquivadas"),
   * busca pelo nome da conversa, menu do usuário e tema.
   */
  class ConversationsSection {
    searchTerm = "";
    onRealtimeChange = () => this.refresh();

    /** Só a leitura feita por mim muda meu contador de não lidas. */
    onConversationRead = payload => {
      if (payload.UserId === this.controller.getMyId()) {
        this.refresh();
      }
    };

    /** Foto ou perfil de alguém: a lista relê (fotos do par em Direct); se fui eu, relê também meu avatar do topo. */
    onUserUpdated = payload => {
      if (payload.UserId === this.controller.getMyId()) {
        this.controller.refreshElementBinding(this.controller.byId("meAvatar"));
      }
      this.refresh();
    };
    constructor(controller) {
      this.controller = controller;
    }
    init() {
      const realtime = this.controller.getRealtime();
      realtime.on("message.created", this.onRealtimeChange);
      realtime.on("message.updated", this.onRealtimeChange);
      realtime.on("message.deleted", this.onRealtimeChange);
      realtime.on("conversation.read", this.onConversationRead);
      realtime.on("conversation.created", this.onRealtimeChange);
      realtime.on("conversation.updated", this.onRealtimeChange);
      realtime.on("conversation.left", this.onRealtimeChange);
      realtime.on("members.changed", this.onRealtimeChange);
      realtime.on("user.updated", this.onUserUpdated);
      realtime.on("reconnected", this.onRealtimeChange);
      this.applyFilter();
    }
    destroy() {
      const realtime = this.controller.getRealtime();
      realtime.off("message.created", this.onRealtimeChange);
      realtime.off("message.updated", this.onRealtimeChange);
      realtime.off("message.deleted", this.onRealtimeChange);
      realtime.off("conversation.read", this.onConversationRead);
      realtime.off("conversation.created", this.onRealtimeChange);
      realtime.off("conversation.updated", this.onRealtimeChange);
      realtime.off("conversation.left", this.onRealtimeChange);
      realtime.off("members.changed", this.onRealtimeChange);
      realtime.off("user.updated", this.onUserUpdated);
      realtime.off("reconnected", this.onRealtimeChange);
      window.clearTimeout(this.searchTimer);
      window.clearTimeout(this.refreshTimer);
    }

    /** Agrupa rajadas de eventos em um único reload da lista. */
    refresh() {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = window.setTimeout(() => void this.refreshNow().catch(() => undefined), REFRESH_DEBOUNCE_MS);
    }

    /** Reload imediato (usado após MarkAsRead) e contador atualizado sem esperar o WebSocket. */
    async refreshNow() {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = undefined;
      try {
        // "$auto" evita herdar um update group deferred; binding root, sem $$ownRequest.
        await this.getBinding()?.requestRefresh("$auto");
      } catch {
        // Sem binding (ou falha no request): mantém a contagem das linhas já carregadas.
      }
      this.updateUnread();
    }

    /** Soma as não lidas das linhas já carregadas (sem request extra) para o título da aba e o selo. */
    updateUnread() {
      const contexts = this.getBinding()?.getAllCurrentContexts() ?? [];
      const total = contexts.reduce((sum, context) => sum + (context.getProperty("UnreadCount") ?? 0), 0);
      showUnreadCount(total, this.controller.getText("appName"));
    }

    /** Destaca na lista a conversa aberta (ou limpa a seleção quando não há). */
    syncSelection() {
      const list = this.getList();
      const openId = this.controller.getOpenConversationId();
      const item = list.getItems().find(candidate => candidate.getBindingContext()?.getProperty("Conversation_ID") === openId);
      if (item) {
        list.setSelectedItem(item, true);
      } else {
        list.removeSelections(true);
      }
    }

    /** Aplica filtro de usuário, arquivadas e busca; a binding nasce suspensa para não trazer memberships alheias. */
    applyFilter() {
      const binding = this.getBinding();
      if (!binding) {
        this.getList().attachEventOnce("modelContextChange", () => this.applyFilter());
        return;
      }
      binding.filter(this.buildFilters());
      if (binding.isSuspended()) {
        binding.resume();
      }
    }
    onUpdateFinished = () => this.syncSelection();
    onSelect = event => {
      const id = event.getParameter("listItem")?.getBindingContext()?.getProperty("Conversation_ID");
      if (id) {
        this.controller.navTo("conversation", {
          id
        });
      }
    };
    onSearch = event => {
      const query = event.getSource().getValue().trim();
      window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => {
        this.searchTerm = query;
        this.controller.globalSearch.onTermChange(query);
        this.applyFilter();
      }, SEARCH_DEBOUNCE_MS);
    };

    /** Alterna entre as ativas e as arquivadas (flag só de UI; a lista é refiltrada pela binding). */
    onToggleArchived = () => {
      const ui = this.controller.getUiModel();
      ui.setProperty("/showArchived", !ui.getProperty("/showArchived"));
      this.applyFilter();
    };
    onOpenMenu = event => {
      this.controller.byId("userMenu").openBy(event.getSource());
    };
    onToggleTheme = () => {
      ThemeManager.setMode(ThemeManager.isDark() ? "light" : "dark");
    };
    onTheme = event => {
      ThemeManager.setMode(event.getSource().data("mode"));
    };

    /** Antes de sair, o aparelho deixa de receber push deste usuário (o servidor ainda aceita o token). */
    onLogout = async () => {
      await this.controller.getAppComponent().getPushService().detach().catch(() => undefined);
      await this.controller.getAuth().logout();
    };
    buildFilters() {
      const filters = [new Filter({
        path: "User_ID",
        operator: FilterOperator.EQ,
        value1: this.controller.getMyId()
      }), new Filter({
        path: "IsArchived",
        operator: FilterOperator.EQ,
        value1: this.isShowingArchived()
      })];
      if (this.searchTerm) {
        filters.push(conversationSearchFilter(this.searchTerm, this.controller.getMyId()));
      }
      return filters;
    }
    isShowingArchived() {
      return this.controller.getUiModel().getProperty("/showArchived") === true;
    }
    getList() {
      return this.controller.byId("conversationList");
    }
    getBinding() {
      return this.getList().getBinding("items");
    }
  }
  return ConversationsSection;
});
//# sourceMappingURL=ConversationsSection-dbg.js.map
