import Fragment from "sap/ui/core/Fragment";
import Filter from "sap/ui/model/Filter";
import FilterOperator from "sap/ui/model/FilterOperator";
import type Popover from "sap/m/Popover";
import type List from "sap/m/List";
import type ListItemBase from "sap/m/ListItemBase";
import type { ListItemBase$PressEvent } from "sap/m/ListItemBase";
import type TextArea from "sap/m/TextArea";
import type VBox from "sap/m/VBox";
import type ODataListBinding from "sap/ui/model/odata/v4/ODataListBinding";
import type Context from "sap/ui/model/odata/v4/Context";
import type Chat from "../Chat.controller";
import formatter from "../../model/formatter";

/** Token de menção antes do cursor: o @ não pode vir colado em outra palavra (mesma regra da renderização). */
const MENTION_TOKEN = /(^|[^\p{L}\p{N}_@])@([A-Za-z0-9_.]{0,30})$/u;
const FILTER_DEBOUNCE_MS = 150;
const PAGE_SIZE = 20;
const ACTIVE_CLASS = "rsMentionActive";

interface MentionToken {
    start: number;
    end: number;
    term: string;
}

/**
 * Autocompletar de @menção no composer: membros da conversa aberta (/Members filtrado pela conversa) e,
 * para dono ou admin fora do Direct, "@todos". O teclado é tratado pelo ComposerSection; aqui só se insere o texto.
 * Enquanto o filtro não chega, Enter e Tab são consumidos sem enviar nem escolher um item antigo.
 */
export default class MentionSection {

    public readonly formatter = formatter;

    private popover?: Popover;

    private loading?: Promise<Popover>;

    private token: MentionToken | null = null;

    private conversationId = "";

    private activeIndex = 0;

    private filtering = false;

    private filterRun = 0;

    private filterTimer?: number;

    public constructor(private readonly controller: Chat) { }

    public destroy(): void {
        window.clearTimeout(this.filterTimer);
        this.popover?.destroy();
    }

    public isOpen(): boolean {
        return this.popover?.isOpen() === true;
    }

    /** A cada digitação: o "@..." antes do cursor abre o autocompletar e refiltra; sem token, fecha. */
    public onDraftChange(): void {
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
    public moveHighlight(step: number): boolean {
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
    public pickActive(): boolean {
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
    public dismiss(): boolean {
        const wasOpen = this.isOpen();

        window.clearTimeout(this.filterTimer);
        this.filtering = false;
        this.filterRun += 1;
        this.popover?.close();
        this.token = null;
        this.syncAria();

        return wasOpen;
    }

    public onPickMember = (event: ListItemBase$PressEvent): void => {
        this.insert(this.usernameOf(event.getSource<ListItemBase>()));
    };

    public onPickAll = (): void => {
        this.insert(this.controller.getText("mentionAll"));
    };

    /** Lista de membros renderizada: o destaque volta ao primeiro item. */
    public onMembersUpdated = (): void => {
        this.activeIndex = 0;
        this.paintHighlight();
    };

    private findToken(): MentionToken | null {
        const draft = this.controller.getUiModel().getProperty("/draft") as string;
        const caret = this.getInputDom()?.selectionStart ?? draft.length;
        const match = MENTION_TOKEN.exec(draft.slice(0, caret));

        if (!match) {
            return null;
        }

        const term = match[2];

        return { start: caret - term.length - 1, end: caret, term };
    }

    private scheduleFilter(term: string): void {
        window.clearTimeout(this.filterTimer);
        this.filtering = true;
        this.filterTimer = window.setTimeout(() => void this.applyFilters(term), FILTER_DEBOUNCE_MS);
    }

    /** Aplica o filtro, espera a primeira página chegar e então libera Enter e Tab (ignora respostas de filtros antigos). */
    private async applyFilters(term: string): Promise<void> {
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

    private async getPopover(): Promise<Popover> {
        this.popover ??= await this.getLoading();

        if (!this.isOpen() && this.token) {
            this.popover.openBy(this.getInput());
            this.syncAria();
        }

        return this.popover;
    }

    private getLoading(): Promise<Popover> {
        this.loading ??= this.loadPopover();

        return this.loading;
    }

    private async loadPopover(): Promise<Popover> {
        const view = this.controller.getView();
        const popover = await Fragment.load({
            id: view?.getId(),
            name: "apps.dflc.resenha.view.fragments.MentionPopover",
            controller: this
        }) as Popover;

        popover.setInitialFocus(this.getInput());
        view?.addDependent(popover);

        return popover;
    }

    /** Nome de usuário ou o rótulo de "todos" (a palavra vem do i18n: pt "todos", en "all"). */
    private usernameOf(item: ListItemBase): string {
        if (item === this.getAllItem()) {
            return this.controller.getText("mentionAll");
        }

        return (item.getBindingContext()?.getProperty("User/Username") as string | undefined) ?? "";
    }

    /** Opções na ordem de exibição: "@todos" (se visível) e depois os membros. */
    private entries(): ListItemBase[] {
        const all = this.controller.getUiModel().getProperty("/mentionAllVisible") === true ? [this.getAllItem()] : [];

        return [...all, ...(this.getMemberList()?.getItems() ?? [])];
    }

    private paintHighlight(): void {
        const entries = this.entries();

        entries.forEach((item, index) => item.toggleStyleClass(ACTIVE_CLASS, index === this.activeIndex));
        this.syncAria();
    }

    /** Ligação com leitores de tela: o campo anuncia a lista e o item ativo. */
    private syncAria(): void {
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
    private buildFilters(term: string): Filter[] {
        const filters = [
            new Filter({ path: "Conversation_ID", operator: FilterOperator.EQ, value1: this.conversationId }),
            new Filter({ path: "User_ID", operator: FilterOperator.NE, value1: this.controller.getMyId() })
        ];

        if (term) {
            filters.push(new Filter({
                filters: [
                    new Filter({ path: "User/DisplayName", operator: FilterOperator.Contains, value1: term, caseSensitive: false }),
                    new Filter({ path: "User/Username", operator: FilterOperator.Contains, value1: term, caseSensitive: false })
                ],
                and: false
            }));
        }

        return filters;
    }

    private canMentionAll(): boolean {
        const context = (this.controller.byId("messagesPage") as VBox).getBindingContext() as Context | null;

        return formatter.canMentionAll(context?.getProperty("Kind") as string | undefined, context?.getProperty("MyRole") as string | undefined);
    }

    /** Troca o "@termo" pelo "@usuario " e põe o cursor depois dele. O foco é síncrono (toque no celular precisa dele). */
    private insert(username: string): void {
        const token = this.token;

        if (!token) {
            return;
        }

        const input = this.getInput();
        const ui = this.controller.getUiModel();
        const draft = ui.getProperty("/draft") as string;
        const caret = token.start + username.length + 2;

        input.focus();
        ui.setProperty("/draft", `${draft.slice(0, token.start)}@${username} ${draft.slice(token.end)}`);
        this.dismiss();
        window.setTimeout(() => this.getInputDom()?.setSelectionRange(caret, caret), 0);
    }

    private getInputDom(): HTMLTextAreaElement | null {
        return this.getInput().getFocusDomRef() as HTMLTextAreaElement | null;
    }

    private getInput(): TextArea {
        return this.controller.byId("composerInput") as TextArea;
    }

    private getAllItem(): ListItemBase {
        return this.controller.getFragmentControl<ListItemBase>("mentionAllItem");
    }

    /** O fragmento do autocompletar só existe depois da primeira abertura. */
    private getMemberList(): List | undefined {
        return this.controller.getFragmentControl<List>("mentionList") as List | undefined;
    }

    private getMemberBinding(): ODataListBinding | undefined {
        return this.getMemberList()?.getBinding("items") as ODataListBinding | undefined;
    }

}
