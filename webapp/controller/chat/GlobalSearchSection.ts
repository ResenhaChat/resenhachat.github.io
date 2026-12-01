import type List from "sap/m/List";
import type { ListBase$ItemPressEvent } from "sap/m/ListBase";
import type JSONModel from "sap/ui/model/json/JSONModel";
import type ODataListBinding from "sap/ui/model/odata/v4/ODataListBinding";
import type Chat from "../Chat.controller";
import type { JumpTarget } from "../../Component";
import { applyMessageSearch } from "../../util/messageSearch";

/**
 * Mensagens de todas as minhas conversas, abaixo da lista de conversas (mesmo campo de busca).
 * Tocar num resultado abre a conversa e pula até a mensagem.
 */
export default class GlobalSearchSection {

    public constructor(private readonly controller: Chat) { }

    public init(): void {
        const realtime = this.controller.getRealtime();

        realtime.on("message.updated", this.onMessageChanged);
        realtime.on("message.deleted", this.onMessageChanged);
    }

    public destroy(): void {
        const realtime = this.controller.getRealtime();

        realtime.off("message.updated", this.onMessageChanged);
        realtime.off("message.deleted", this.onMessageChanged);
    }

    /** Chamado pela busca da lista de conversas, já sem espaços nas pontas. */
    public onTermChange(term: string): void {
        this.getUi().setProperty("/globalSearch/term", term);
        applyMessageSearch(this.getBinding(), term);
    }

    public onResultPress = (event: ListBase$ItemPressEvent): void => {
        const context = event.getParameter("listItem")?.getBindingContext();
        const conversationId = context?.getProperty("Conversation_ID") as string | undefined;
        const messageId = context?.getProperty("ID") as string | undefined;

        if (!conversationId || !messageId) {
            return;
        }

        if (conversationId === this.controller.getOpenConversationId()) {
            void this.controller.messages.jumpTo(messageId);
            return;
        }

        const target: JumpTarget = { conversationId, messageId };

        this.getUi().setProperty("/jumpTarget", target);
        this.controller.navTo("conversation", { id: conversationId });
    };

    /** Mensagem editada ou apagada muda o resultado: relê a lista só se ela está em uso (não suspensa). */
    private readonly onMessageChanged = (): void => {
        const binding = this.getBinding();

        if (binding && !binding.isSuspended()) {
            binding.refresh();
        }
    };

    private getUi(): JSONModel {
        return this.controller.getUiModel();
    }

    private getBinding(): ODataListBinding | undefined {
        return (this.controller.byId("globalSearchList") as List).getBinding("items") as ODataListBinding | undefined;
    }

}
