import Filter from "sap/ui/model/Filter";
import FilterOperator from "sap/ui/model/FilterOperator";
import MessageBox from "sap/m/MessageBox";
import type CustomListItem from "sap/m/CustomListItem";
import type List from "sap/m/List";
import type { ListItemBase$PressEvent } from "sap/m/ListItemBase";
import type { Button$PressEvent } from "sap/m/Button";
import type { MenuItem$PressEvent } from "sap/m/MenuItem";
import type MenuItem from "sap/m/MenuItem";
import type ODataListBinding from "sap/ui/model/odata/v4/ODataListBinding";
import type Context from "sap/ui/model/odata/v4/Context";
import type Chat from "../Chat.controller";
import formatter from "../../model/formatter";
import type { MessageDeletedPayload, MessagePinnedPayload, MessageUpdatedPayload } from "../../service/RealtimeEvents";
import { PIN_FIELDS } from "./MessagesSection";
import { errorDetail, isConflict } from "../../util/errors";

type MessageChangedPayload = MessageUpdatedPayload | MessageDeletedPayload;

/**
 * Faixa de fixadas abaixo do cabeçalho: /Messages filtrado pela conversa aberta e PinnedAt ne null, da mais nova para a mais antiga.
 * Uma por vez: tocar pula até a mensagem e mostra a próxima; o X desafixa. Fixar/desafixar pelo menu também passa aqui.
 */
export default class PinnedSection {

    private conversationId = "";

    /** Mensagem mostrada agora: a lista pode reordenar, então a posição segue o ID. */
    private shownId = "";

    private readonly onMessagePinned = (payload: MessagePinnedPayload): void => {
        if (payload.ConversationId !== this.controller.getOpenConversationId()) {
            return;
        }

        this.refreshBar();

        if (this.controller.messages.findContext(payload.MessageId)) {
            void this.controller.messages.refreshMessage(payload.MessageId, PIN_FIELDS).catch(() => undefined);
        }
    };

    /** Mensagem editada ou apagada na conversa aberta: a faixa relê o texto e o que sai de fixada. */
    private readonly onMessageChanged = (payload: MessageChangedPayload): void => {
        if (payload.ConversationId === this.controller.getOpenConversationId()) {
            this.refreshBar();
        }
    };

    private readonly onReconnected = (): void => {
        this.refreshBar();
    };

    public constructor(private readonly controller: Chat) { }

    public init(): void {
        const realtime = this.controller.getRealtime();

        realtime.on("message.pinned", this.onMessagePinned);
        realtime.on("message.updated", this.onMessageChanged);
        realtime.on("message.deleted", this.onMessageChanged);
        realtime.on("reconnected", this.onReconnected);
    }

    public destroy(): void {
        const realtime = this.controller.getRealtime();

        realtime.off("message.pinned", this.onMessagePinned);
        realtime.off("message.updated", this.onMessageChanged);
        realtime.off("message.deleted", this.onMessageChanged);
        realtime.off("reconnected", this.onReconnected);
    }

    /** Mesma conversa: só relê a faixa (o filtro não muda, então o binding não faria request). Outra: zera e filtra. */
    public switchTo(conversationId: string): void {
        if (conversationId === this.conversationId) {
            this.refreshBar();
            return;
        }

        const binding = this.getBinding();

        this.conversationId = conversationId;
        this.shownId = "";
        this.showAt(0, 0);
        binding?.filter([
            new Filter({ path: "Conversation_ID", operator: FilterOperator.EQ, value1: conversationId }),
            new Filter({ path: "PinnedAt", operator: FilterOperator.NE, value1: null })
        ]);

        if (binding?.isSuspended()) {
            binding.resume();
        }
    }

    /** Carregou ou trocou a lista: mantém a mensagem mostrada se ainda está; senão fica na posição atual (limitada ao total). */
    public onUpdateFinished = (): void => {
        const items = this.getItems();
        const shown = items.findIndex((item) => this.idOf(item) === this.shownId);
        const current = this.controller.getUiModel().getProperty("/pinned/index") as number;

        this.showAt(shown >= 0 ? shown : Math.min(current, Math.max(items.length - 1, 0)), items.length);
    };

    /** Tocar na faixa: pula até a fixada mostrada e passa para a próxima. */
    public onOpen = (event: ListItemBase$PressEvent): void => {
        const messageId = this.idOf(event.getSource<CustomListItem>());

        if (!messageId) {
            return;
        }

        void this.controller.messages.jumpTo(messageId);
        this.showNext();
    };

    public onUnpin = (event: Button$PressEvent): void => {
        void this.togglePin(event.getSource().getBindingContext() as Context);
    };

    /** Menu da mensagem: fixa, ou desafixa se já está fixada (o texto do item segue PinnedAt). */
    public onMenuPin = (event: MenuItem$PressEvent): void => {
        void this.togglePin(event.getSource<MenuItem>().getBindingContext() as Context);
    };

    /** Sem releitura local: o servidor publica message.pinned também para quem agiu, e onMessagePinned relê. */
    private async togglePin(context: Context): Promise<void> {
        const messageId = context.getProperty("ID") as string;
        const pinned = !!context.getProperty("PinnedAt");
        const chat = this.controller.getChatService();

        try {
            await (pinned ? chat.unpinMessage(messageId) : chat.pinMessage(messageId));
        } catch (error) {
            await this.reportPinError(error);
        }
    }

    /** Limite de fixadas (409): o servidor diz qual desafixar; os demais erros seguem o padrão do app. */
    private async reportPinError(error: unknown): Promise<void> {
        if (isConflict(error)) {
            MessageBox.error(errorDetail(error), { title: this.controller.getText("pinLimitTitle") });
            return;
        }

        await this.controller.handleError(error, "pinError");
    }

    private showNext(): void {
        const total = this.controller.getUiModel().getProperty("/pinned/total") as number;
        const index = this.controller.getUiModel().getProperty("/pinned/index") as number;

        if (total > 0) {
            this.showAt((index + 1) % total, total);
        }
    }

    private showAt(index: number, total: number): void {
        const ui = this.controller.getUiModel();
        const items = this.getItems();

        items.forEach((item, position) => item.setVisible(position === index));
        this.shownId = this.idOf(items[index]) ?? "";
        ui.setProperty("/pinned/index", index);
        ui.setProperty("/pinned/total", total);
        ui.setProperty("/pinned/label", formatter.pinnedCount(index, total));
    }

    /** Relê a faixa só quando ela tem filtro aplicado; com a binding suspensa não há o que reler. */
    private refreshBar(): void {
        const binding = this.getBinding();

        if (binding && !binding.isSuspended()) {
            binding.refresh();
        }
    }

    private idOf(item: CustomListItem | undefined): string | undefined {
        return item?.getBindingContext()?.getProperty("ID") as string | undefined;
    }

    private getItems(): CustomListItem[] {
        return this.getList().getItems() as CustomListItem[];
    }

    private getList(): List {
        return this.controller.byId("pinnedList") as List;
    }

    private getBinding(): ODataListBinding | undefined {
        return this.getList().getBinding("items") as ODataListBinding | undefined;
    }

}
