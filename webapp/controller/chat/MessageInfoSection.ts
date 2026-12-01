import Filter from "sap/ui/model/Filter";
import FilterOperator from "sap/ui/model/FilterOperator";
import type Dialog from "sap/m/Dialog";
import type List from "sap/m/List";
import type JSONModel from "sap/ui/model/json/JSONModel";
import type ODataListBinding from "sap/ui/model/odata/v4/ODataListBinding";
import type Context from "sap/ui/model/odata/v4/Context";
import type Chat from "../Chat.controller";
import formatter from "../../model/formatter";
import type { MessageReceiptItem, MessageReceipts } from "../../service/ChatService";

interface ReceiptRow {
    DisplayName: string;
    At: string | null;
}

interface ReceiptGroups {
    readers: ReceiptRow[];
    delivered: ReceiptRow[];
    pending: ReceiptRow[];
}

/**
 * Informações da mensagem: Leitura (só o remetente, função MessageReceipts) e Reações (lista /Reactions filtrada pela mensagem).
 * Estado do diálogo (mensagem, aba, grupos da leitura) fica no JSONModel "compose"; os dados vêm do servidor.
 */
export default class MessageInfoSection {

    public readonly formatter = formatter;

    private dialog?: Dialog;

    public constructor(private readonly controller: Chat) { }

    public destroy(): void {
        this.dialog?.destroy();
    }

    /** Remetente vê Leitura e Reações; os outros só Reações. Em canal a leitura é só a contagem. */
    public open = async (message: Context, showReceipts: boolean): Promise<void> => {
        const messageId = message.getProperty("ID") as string;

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
    public refreshReceipts(): void {
        if (!this.dialog?.isOpen() || this.getState().getProperty("/showReceipts") !== true) {
            return;
        }

        const messageId = this.getState().getProperty("/messageId") as string;

        void this.loadReceipts(messageId).catch((error: unknown) => this.controller.handleError(error, "infoError"));
    }

    /** Reação mudou com o diálogo aberto nessa mensagem: a lista de reações é relida. */
    public onReactionsChanged(messageId: string): void {
        if (this.dialog?.isOpen() && this.getState().getProperty("/messageId") === messageId) {
            this.getReactionBinding()?.refresh();
        }
    }

    public onClose = (): void => {
        this.dialog?.close();
    };

    /** Mensagem apagada enquanto as Informações dela estão abertas: o diálogo fecha. */
    public closeFor(messageId: string): void {
        if (this.dialog?.isOpen() && this.getState().getProperty("/messageId") === messageId) {
            this.dialog.close();
        }
    }

    private async loadReceipts(messageId: string): Promise<void> {
        const receipts = await this.controller.getChatService().findReceipts(messageId);

        if (this.dialog && this.getState().getProperty("/messageId") === messageId) {
            this.showReceipts(receipts);
        }
    }

    private showReceipts(receipts: MessageReceipts): void {
        this.getState().setData({
            ...groupReceipts(receipts.Items),
            channelSummary: this.controller.getText("infoChannelCounts", [receipts.ReadCount, receipts.Total])
        }, true);
    }

    /** Filtra /Reactions pela mensagem; a binding nasce suspensa no fragmento e é retomada aqui. Reabrir a mesma mensagem só relê. */
    private reloadReactions(messageId: string, reopened: boolean): void {
        const binding = this.getReactionBinding();

        if (!binding) {
            return;
        }

        if (binding.isSuspended()) {
            binding.filter([new Filter({ path: "Message_ID", operator: FilterOperator.EQ, value1: messageId })]);
            binding.resume();
        } else if (reopened) {
            binding.refresh();
        } else {
            binding.filter([new Filter({ path: "Message_ID", operator: FilterOperator.EQ, value1: messageId })]);
        }
    }

    private async getDialog(): Promise<Dialog> {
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
    private getState(): JSONModel {
        return this.dialog?.getModel("compose") as JSONModel;
    }

    private getReactionBinding(): ODataListBinding | undefined {
        return this.controller.getFragmentControl<List>("infoReactionList").getBinding("items") as ODataListBinding | undefined;
    }

}

/** Lidas (hora da leitura), entregues e não entregues ainda; cada grupo aparece só se tiver gente. */
function groupReceipts(items: MessageReceiptItem[]): ReceiptGroups {
    const groups: ReceiptGroups = { readers: [], delivered: [], pending: [] };

    items.forEach((item) => {
        const name = item.DisplayName ?? "";

        if (item.ReadAt) {
            groups.readers.push({ DisplayName: name, At: item.ReadAt });
        } else if (item.DeliveredAt) {
            groups.delivered.push({ DisplayName: name, At: item.DeliveredAt });
        } else {
            groups.pending.push({ DisplayName: name, At: null });
        }
    });

    return groups;
}
