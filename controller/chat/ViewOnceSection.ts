import type { Button$PressEvent } from "sap/m/Button";
import type Context from "sap/ui/model/odata/v4/Context";
import type Chat from "../Chat.controller";
import type { AttachmentRow } from "./MediaSection";
import { VIEW_ONCE_FIELDS } from "./MessagesSection";
import { isGone } from "../../util/errors";

interface ViewOnceRow {
    ID: string;
    DeletedAt?: string | null;
    Attachment?: AttachmentRow | null;
}

/**
 * Visualização única do destinatário: o Content é baixado uma vez como Blob (o servidor registra a visualização nesse GET)
 * e exibido por object URL no visualizador. Ao fechar (ou se já foi aberta), só os campos de visualização da linha são relidos.
 */
export default class ViewOnceSection {

    private objectUrl: string | null = null;

    /** Linha aberta por último: o refresh dos campos de visualização sai dela, sem reler a lista. */
    private openedContext: Context | null = null;

    /** Um toque por mensagem por vez: enquanto o GET roda, outro toque na mesma mensagem é ignorado. */
    private readonly opening = new Set<string>();

    public constructor(private readonly controller: Chat) { }

    public destroy(): void {
        this.revokeUrl();
    }

    public onOpen = async (event: Button$PressEvent): Promise<void> => {
        const source = event.getSource();
        const context = source.getBindingContext() as Context | null;
        const row = context?.getObject() as ViewOnceRow | undefined;

        if (row?.DeletedAt) {
            this.controller.showToast("deletedToast");
            return;
        }

        if (!context || !row?.Attachment || this.opening.has(row.ID)) {
            return;
        }

        this.opening.add(row.ID);
        this.openedContext = context;
        source.setBusy(true);

        try {
            const blob = await this.controller.getAppComponent().getMediaService().fetchBlob(row.Attachment.ID);

            this.revokeUrl();
            this.objectUrl = URL.createObjectURL(blob);
            await this.controller.media.openViewer({
                kind: row.Attachment.Kind,
                fileName: row.Attachment.Kind === "Audio" ? this.controller.getText("mediaKindAudio") : row.Attachment.FileName,
                url: this.objectUrl,
                viewOnce: true,
                messageId: row.ID
            });
        } catch (error) {
            await this.reportFailure(error, context);
        } finally {
            this.opening.delete(row.ID);
            source.setBusy(false);
        }
    };

    /** Fechou o visualizador da mídia única: libera a URL e relê os campos de visualização da mensagem. */
    public onViewerClosed = (): void => {
        if (this.objectUrl) {
            this.revokeUrl();
            void this.refreshRow(this.openedContext);
        }
    };

    private async reportFailure(error: unknown, context: Context): Promise<void> {
        if (isGone(error)) {
            this.controller.showToast(context.getProperty("DeletedAt") ? "deletedToast" : "viewOnceAlreadyViewed");
            await this.refreshRow(context);
            return;
        }

        await this.controller.handleError(error, "viewOnceError");
    }

    /** Só os campos de visualização da linha ($auto explícito: o grupo da página é deferred); sem contexto, relê a lista. */
    private async refreshRow(context: Context | null): Promise<void> {
        if (!context) {
            await this.controller.messages.reloadMessages();
            return;
        }

        try {
            await context.requestSideEffects(VIEW_ONCE_FIELDS, "$auto");
        } catch {
            await this.controller.messages.reloadMessages();
        }
    }

    private revokeUrl(): void {
        if (this.objectUrl) {
            URL.revokeObjectURL(this.objectUrl);
            this.objectUrl = null;
        }
    }

}
