import type Event from "sap/ui/base/Event";
import type List from "sap/m/List";
import type SearchField from "sap/m/SearchField";
import type { ListBase$ItemPressEvent } from "sap/m/ListBase";
import type JSONModel from "sap/ui/model/json/JSONModel";
import type ODataListBinding from "sap/ui/model/odata/v4/ODataListBinding";
import type Chat from "../Chat.controller";
import { applyMessageSearch } from "../../util/messageSearch";

const SEARCH_DEBOUNCE_MS = 300;

/**
 * Busca nas mensagens da conversa aberta: barra abaixo do cabeçalho e resultados em /Conversations(<id>)/Messages
 * (binding relativa à página da conversa). Tocar num resultado pula até a mensagem.
 */
export default class ConversationSearchSection {

    private searchTimer?: number;

    public constructor(private readonly controller: Chat) { }

    public init(): void {
        this.getField().addEventDelegate({
            onsapescape: (event: JQuery.Event) => {
                event.preventDefault();
                this.onClose();
            }
        });
    }

    public destroy(): void {
        window.clearTimeout(this.searchTimer);
    }

    public onOpen = (): void => {
        this.getUi().setProperty("/search/open", true);
        window.setTimeout(() => this.getField().focus(), 0);
    };

    public onClose = (): void => {
        window.clearTimeout(this.searchTimer);
        this.getField().setValue("");
        this.getUi().setProperty("/search/open", false);
        this.setTerm("");
    };

    /** Conversa trocada: a busca da conversa anterior não vale para a nova. */
    public reset(): void {
        this.onClose();
    }

    public onSearchChange = (event: Event): void => {
        const term = event.getSource<SearchField>().getValue().trim();

        window.clearTimeout(this.searchTimer);
        this.searchTimer = window.setTimeout(() => this.setTerm(term), SEARCH_DEBOUNCE_MS);
    };

    public onResultPress = (event: ListBase$ItemPressEvent): void => {
        const messageId = event.getParameter("listItem")?.getBindingContext()?.getProperty("ID") as string | undefined;

        if (messageId) {
            this.onClose();
            void this.controller.messages.jumpTo(messageId);
        }
    };

    private setTerm(term: string): void {
        this.getUi().setProperty("/search/term", term);
        applyMessageSearch(this.getBinding(), term, this.controller.getOpenConversationId());
    }

    private getUi(): JSONModel {
        return this.controller.getUiModel();
    }

    private getField(): SearchField {
        return this.controller.byId("conversationSearchField") as SearchField;
    }

    private getBinding(): ODataListBinding | undefined {
        return (this.controller.byId("conversationSearchList") as List).getBinding("items") as ODataListBinding | undefined;
    }

}
