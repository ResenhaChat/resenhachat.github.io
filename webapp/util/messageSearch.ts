import Filter from "sap/ui/model/Filter";
import FilterOperator from "sap/ui/model/FilterOperator";
import type ODataListBinding from "sap/ui/model/odata/v4/ODataListBinding";

export const MESSAGE_SEARCH_MIN_LENGTH = 2;

/** Mensagens visíveis que contêm o termo (sem diferenciar maiúsculas); com conversa, só dela. O filtro vai para o OData. */
function messageSearchFilters(term: string, conversationId?: string): Filter[] {
    const filters = [
        new Filter({ path: "Text", operator: FilterOperator.Contains, value1: term, caseSensitive: false }),
        new Filter({ path: "DeletedAt", operator: FilterOperator.EQ, value1: null }),
        new Filter({ path: "Kind", operator: FilterOperator.NE, value1: "System" })
    ];

    if (conversationId) {
        filters.push(new Filter({ path: "Conversation_ID", operator: FilterOperator.EQ, value1: conversationId }));
    }

    return filters;
}

/**
 * Sem o termo mínimo a binding fica suspensa (nenhuma requisição); com ele, aplica o filtro e retoma.
 * A binding é sempre absoluta (/Messages): suspend só funciona em binding absoluta.
 */
export function applyMessageSearch(binding: ODataListBinding | undefined, rawTerm: string, conversationId?: string): void {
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
