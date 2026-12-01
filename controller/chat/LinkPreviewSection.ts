import type MenuItem from "sap/m/MenuItem";
import type { MenuItem$PressEvent } from "sap/m/MenuItem";
import type Context from "sap/ui/model/odata/v4/Context";
import type Chat from "../Chat.controller";
import type { LinkPreviewCardState } from "../../Component";
import type { LinkPreviewInfo } from "../../service/ChatService";
import formatter from "../../model/formatter";
import { firstUrl } from "../../util/linkUrl";
import { LINK_PREVIEW_FIELDS } from "./MessagesSection";

const DEBOUNCE_MS = 600;
const EMPTY_CARD: LinkPreviewCardState = { visible: false, loading: false, url: "", id: "", title: "", description: "", site: "", hasImage: false };

/**
 * Prévia de link no composer: pede a prévia (função PreviewLink) depois de uma pausa na digitação e mostra um cartão acima do campo.
 * "Não mostrar prévia" recusa a URL nesta conversa: o envio leva LinkPreview=false até a mensagem sair.
 * Também remove a prévia de uma mensagem minha pelo menu da bolha.
 */
export default class LinkPreviewSection {

    private timer?: number;

    /** Sobe a cada reset, troca de URL ou recusa: resposta de um pedido antigo é descartada. */
    private version = 0;

    /** Última URL do rascunho: a mesma URL não pede a prévia de novo. */
    private lastUrl = "";

    public constructor(private readonly controller: Chat) { }

    public destroy(): void {
        window.clearTimeout(this.timer);
    }

    /** A cada tecla e ao trocar de conversa: agenda o pedido da prévia da 1ª URL do rascunho. */
    public onDraftChange(conversationId: string): void {
        const url = firstUrl(this.controller.getUiModel().getProperty("/draft") as string) ?? "";

        if (!url || this.isEditing()) {
            this.reset();
            return;
        }

        if (url === this.lastUrl) {
            return;
        }

        this.invalidate();
        this.lastUrl = url;

        if (this.dismissedUrl(conversationId) !== url) {
            this.timer = window.setTimeout(() => void this.loadPreview(url), DEBOUNCE_MS);
        }
    }

    /** Conversa trocada ou mensagem enviada: some com o cartão e cancela o pedido em voo. */
    public reset(): void {
        this.invalidate();
        this.lastUrl = "";
    }

    /** "Não mostrar prévia": a URL do cartão fica recusada nesta conversa. */
    public onDismiss = (): void => {
        const card = this.controller.getUiModel().getProperty("/linkPreview") as LinkPreviewCardState;

        this.controller.getUiModel().setProperty(`/linkPreviewDismissed/${this.controller.getOpenConversationId()}`, card.url);
        this.invalidate();
    };

    /** Miniatura que não carrega: o cartão segue sem imagem. */
    public onImageError = (): void => {
        this.controller.getUiModel().setProperty("/linkPreview/hasImage", false);
    };

    /** Envio: LinkPreview=false quando o texto tem a URL recusada nesta conversa; sem recusa o servidor gera a prévia. */
    public sendOption(conversationId: string, text: string): false | undefined {
        const url = firstUrl(text) ?? "";

        return url && url === this.dismissedUrl(conversationId) ? false : undefined;
    }

    /** Depois de enviar, a recusa acaba: a próxima mensagem com a mesma URL volta a ter prévia. */
    public forgetDismissal(conversationId: string): void {
        this.controller.getUiModel().setProperty(`/linkPreviewDismissed/${conversationId}`, "");
    }

    /** Menu "Remover prévia" da minha mensagem: a bolha relê a navegação LinkPreview e LinkPreviewDisabled. */
    public onRemoveFromMenu = (event: MenuItem$PressEvent): void => {
        void this.removePreview(event.getSource<MenuItem>().getBindingContext() as Context);
    };

    private async loadPreview(url: string): Promise<void> {
        const version = this.version;

        this.setCard({ ...EMPTY_CARD, visible: true, loading: true, url });

        try {
            const preview = await this.controller.getChatService().previewLink(url);

            if (version === this.version) {
                this.showPreview(url, preview);
            }
        } catch {
            if (version === this.version) {
                this.hide();
            }
        }
    }

    private showPreview(url: string, preview: LinkPreviewInfo): void {
        if (preview.Status !== "Ok") {
            this.hide();
            return;
        }

        this.setCard({
            visible: true,
            loading: false,
            url,
            id: preview.ID,
            title: formatter.linkPreviewTitle(preview.Title, url),
            description: preview.Description ?? "",
            site: formatter.linkPreviewSite(preview.SiteName, url),
            hasImage: preview.HasImage
        });
    }

    private async removePreview(context: Context): Promise<void> {
        const messageId = context.getProperty("ID") as string;

        try {
            await this.controller.getChatService().removeLinkPreview(messageId);
        } catch (error) {
            await this.controller.handleError(error, "removePreviewError");
            return;
        }

        await this.controller.messages.refreshMessage(messageId, LINK_PREVIEW_FIELDS).catch(() => undefined);
    }

    /** Cancela o pedido em voo e some com o cartão. */
    private invalidate(): void {
        this.version += 1;
        window.clearTimeout(this.timer);
        this.hide();
    }

    private hide(): void {
        this.setCard({ ...EMPTY_CARD });
    }

    private setCard(card: LinkPreviewCardState): void {
        this.controller.getUiModel().setProperty("/linkPreview", card);
    }

    private dismissedUrl(conversationId: string): string {
        return (this.controller.getUiModel().getProperty(`/linkPreviewDismissed/${conversationId}`) as string | undefined) ?? "";
    }

    private isEditing(): boolean {
        return this.controller.getUiModel().getProperty("/editing") !== null;
    }

}
