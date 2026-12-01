import Filter from "sap/ui/model/Filter";
import FilterOperator from "sap/ui/model/FilterOperator";

/**
 * Busca de conversas: pelo nome do grupo ou canal, ou, na Direct (que não tem Name), pelo nome da outra pessoa.
 * O filtro vai para o OData (contains e any sobre Members); nada é filtrado em JSON.
 */
export function conversationSearchFilter(term: string, myId: string): Filter {
    return new Filter({
        filters: [
            new Filter({ path: "Conversation/Name", operator: FilterOperator.Contains, value1: term, caseSensitive: false }),
            directPeerFilter(term, myId)
        ],
        and: false
    });
}

/** Nome de membro só vale para Direct; em grupo, casaria todo grupo de que a pessoa participa. */
function directPeerFilter(term: string, myId: string): Filter {
    return new Filter({
        filters: [
            new Filter({ path: "Conversation/Kind", operator: FilterOperator.EQ, value1: "Direct" }),
            new Filter({
                path: "Conversation/Members",
                operator: FilterOperator.Any,
                variable: "m",
                condition: new Filter({
                    filters: [
                        new Filter({ path: "m/User_ID", operator: FilterOperator.NE, value1: myId }),
                        new Filter({ path: "m/User/DisplayName", operator: FilterOperator.Contains, value1: term, caseSensitive: false })
                    ],
                    and: true
                })
            })
        ],
        and: true
    });
}
