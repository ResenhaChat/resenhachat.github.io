import Filter from "sap/ui/model/Filter";
import FilterOperator from "sap/ui/model/FilterOperator";
import type Event from "sap/ui/base/Event";
import type Dialog from "sap/m/Dialog";
import type List from "sap/m/List";
import type ListItemBase from "sap/m/ListItemBase";
import type SearchField from "sap/m/SearchField";
import type { ListBase$SelectionChangeEvent } from "sap/m/ListBase";
import type JSONModel from "sap/ui/model/json/JSONModel";
import type ODataListBinding from "sap/ui/model/odata/v4/ODataListBinding";
import type Chat from "../Chat.controller";
import formatter from "../../model/formatter";
import { conversationSearchFilter } from "../../util/conversationFilter";

const FORWARD_LIMIT = 5;
const SEARCH_DEBOUNCE_MS = 250;

/**
 * Encaminha uma mensagem para até FORWARD_LIMIT conversas onde eu posso postar.
 * A lista são as minhas participações não arquivadas (/Members); busca, seleção e contagem ficam no JSONModel "compose".
 */
export default class ForwardSection {

    public readonly formatter = formatter;

    private dialog?: Dialog;

    private searchTimer?: number;

    public constructor(private readonly controller: Chat) { }

    public destroy(): void {
        window.clearTimeout(this.searchTimer);
        this.dialog?.destroy();
    }

    /** Abre para a mensagem escolhida; sem mudança de busca a lista só é relida, com a busca mudada os filtros são reaplicados. */
    public open = async (messageId: string): Promise<void> => {
        window.clearTimeout(this.searchTimer);

        try {
            const dialog = await this.getDialog();
            const hadNoSearch = this.getState().getProperty("/term") === "";

            this.getState().setData({ messageId, term: "", selected: [], max: FORWARD_LIMIT });
            this.getList().removeSelections(true);
            this.reloadList(hadNoSearch);
            dialog.open();
        } catch (error) {
            await this.controller.handleError(error, "forwardError");
        }
    };

    public onSearch = (event: Event): void => {
        const term = event.getSource<SearchField>().getValue().trim();

        window.clearTimeout(this.searchTimer);
        this.searchTimer = window.setTimeout(() => {
            this.getState().setProperty("/term", term);
            this.applyFilter();
        }, SEARCH_DEBOUNCE_MS);
    };

    /** Desmarcar tira da escolha; marcar (inclusive Ctrl+A ou Shift) aceita só até completar o limite. */
    public onSelectionChange = (event: ListBase$SelectionChangeEvent): void => {
        const items = event.getParameter("listItems") as ListItemBase[];

        if (event.getParameter("selected") === true) {
            this.acceptSelection(items);
            return;
        }

        const removed = items.map((item) => this.conversationIdOf(item));

        this.setSelectedIds(this.selectedIds().filter((id) => !removed.includes(id)));
    };

    public onForward = async (): Promise<void> => {
        const messageId = this.getState().getProperty("/messageId") as string;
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

    public onClose = (): void => {
        this.dialog?.close();
    };

    /** Mensagem apagada enquanto o diálogo a encaminha: o diálogo fecha e avisa. */
    public closeFor(messageId: string): void {
        if (this.dialog?.isOpen() && this.getState().getProperty("/messageId") === messageId) {
            this.dialog.close();
            this.controller.showToast("forwardSourceDeleted");
        }
    }

    private async getDialog(): Promise<Dialog> {
        this.dialog ??= await this.controller.loadDialog("ForwardDialog", this, { messageId: "", term: "", selected: [], max: FORWARD_LIMIT });

        return this.dialog;
    }

    /** Aceita os itens marcados até o limite; o excedente volta a desmarcado na tela e avisa. */
    private acceptSelection(items: ListItemBase[]): void {
        const current = this.selectedIds();
        const fresh = items.filter((item) => !current.includes(this.conversationIdOf(item)));
        const room = Math.max(0, FORWARD_LIMIT - current.length);

        fresh.slice(room).forEach((item) => item.setSelected(false));
        this.setSelectedIds([...current, ...fresh.slice(0, room).map((item) => this.conversationIdOf(item))]);

        if (fresh.length > room) {
            this.controller.showToast("forwardMax", [FORWARD_LIMIT]);
        }
    }

    private reloadList(sameFilters: boolean): void {
        const binding = this.getBinding();

        if (sameFilters && binding && !binding.isSuspended()) {
            binding.refresh();
            return;
        }

        this.applyFilter();
    }

    /** Aplica busca e conversas elegíveis na binding; a binding nasce suspensa e é retomada aqui. */
    private applyFilter(): void {
        const binding = this.getBinding();

        if (!binding) {
            return;
        }

        binding.filter(this.buildFilters());

        if (binding.isSuspended()) {
            binding.resume();
        }
    }

    private buildFilters(): Filter[] {
        const filters = [
            new Filter({ path: "User_ID", operator: FilterOperator.EQ, value1: this.controller.getMyId() }),
            new Filter({ path: "IsArchived", operator: FilterOperator.EQ, value1: false }),
            this.postableFilter()
        ];
        const term = this.getState().getProperty("/term") as string;

        if (term) {
            filters.push(conversationSearchFilter(term, this.controller.getMyId()));
        }

        return filters;
    }

    /** Canal em que só admins publicam não aceita encaminhamento de membro comum (o servidor confere de novo). */
    private postableFilter(): Filter {
        return new Filter({
            filters: [
                new Filter({ path: "Conversation/OnlyAdminsCanPost", operator: FilterOperator.EQ, value1: false }),
                new Filter({ path: "Role", operator: FilterOperator.NE, value1: "Member" })
            ],
            and: false
        });
    }

    private conversationIdOf(item: ListItemBase): string {
        return item.getBindingContext()?.getProperty("Conversation_ID") as string;
    }

    private selectedIds(): string[] {
        return (this.getState().getProperty("/selected") as string[] | undefined) ?? [];
    }

    private setSelectedIds(ids: string[]): void {
        this.getState().setProperty("/selected", ids);
    }

    private getState(): JSONModel {
        return this.dialog?.getModel("compose") as JSONModel;
    }

    private getList(): List {
        return this.controller.getFragmentControl<List>("forwardList");
    }

    private getBinding(): ODataListBinding | undefined {
        return this.getList().getBinding("items") as ODataListBinding | undefined;
    }

}
