sap.ui.define(["sap/ui/model/Filter", "sap/ui/model/FilterOperator"], function (Filter, FilterOperator) {
  "use strict";

  const MESSAGE_SEARCH_MIN_LENGTH = 2;

  /** Mensagens visíveis que contêm o termo (sem diferenciar maiúsculas); com conversa, só dela. O filtro vai para o OData. */
  function messageSearchFilters(term, conversationId) {
    const filters = [new Filter({
      path: "Text",
      operator: FilterOperator.Contains,
      value1: term,
      caseSensitive: false
    }), new Filter({
      path: "DeletedAt",
      operator: FilterOperator.EQ,
      value1: null
    }), new Filter({
      path: "Kind",
      operator: FilterOperator.NE,
      value1: "System"
    })];
    if (conversationId) {
      filters.push(new Filter({
        path: "Conversation_ID",
        operator: FilterOperator.EQ,
        value1: conversationId
      }));
    }
    return filters;
  }

  /**
   * Sem o termo mínimo a binding fica suspensa (nenhuma requisição); com ele, aplica o filtro e retoma.
   * A binding é sempre absoluta (/Messages): suspend só funciona em binding absoluta.
   */
  function applyMessageSearch(binding, rawTerm, conversationId) {
    if (!binding) {
      return;
    }
    const term = rawTerm.trim();
    if (term.length < MESSAGE_SEARCH_MIN_LENGTH) {
      if (!binding.isSuspended()) {
        binding.suspend();
      }
      return;
    }
    binding.filter(messageSearchFilters(term, conversationId));
    if (binding.isSuspended()) {
      binding.resume();
    }
  }
  var __exports = {
    __esModule: true
  };
  __exports.MESSAGE_SEARCH_MIN_LENGTH = MESSAGE_SEARCH_MIN_LENGTH;
  __exports.applyMessageSearch = applyMessageSearch;
  return __exports;
});
//# sourceMappingURL=messageSearch-dbg.js.map
