import type Button from "sap/m/Button";
import type Dialog from "sap/m/Dialog";
import type HBox from "sap/m/HBox";
import type Menu from "sap/m/Menu";
import type TextArea from "sap/m/TextArea";
import type VBox from "sap/m/VBox";
import type JSONModel from "sap/ui/model/json/JSONModel";
import type { Button$PressEvent } from "sap/m/Button";
import type { Image$PressEvent } from "sap/m/Image";
import encodeXML from "sap/base/security/encodeXML";
import type Chat from "../Chat.controller";
import formatter from "../../model/formatter";
import { pickFile } from "../../util/pickFile";
import { downloadFile } from "../../util/download";
import { MEDIA_ACCEPT, inspectVideo, kindOf, prepareImage, renderPdfThumbnail, validateName, validateSize } from "../../util/mediaTools";
import type { MediaKind } from "../../util/mediaTools";
import { isAbortError, isUnauthorized } from "../../util/errors";
import type MediaService from "../../service/MediaService";
import type { MediaMessage, UploadMeta } from "../../service/MediaService";

type DomEvent = JQuery.Event & { originalEvent?: Event };
type DelegateHandlers = Record<string, (event: DomEvent) => void>;

export interface AttachmentRow {
    ID: string;
    Kind: MediaKind;
    MimeType: string;
    FileName: string;
    Size: number;
    Width: number | null;
    Height: number | null;
    DurationSeconds: number | null;
    ThumbnailMimeType: string | null;
}

export interface MediaMessageRow {
    Attachment?: AttachmentRow | null;
}

export interface ViewerOptions {
    kind: MediaKind;
    fileName: string;
    url: string;
    downloadUrl?: string;
    viewOnce: boolean;
    messageId: string;
}

interface PendingUpload {
    conversationId: string;
    body: Blob;
    meta: Omit<UploadMeta, "conversationId" | "size">;
    thumbnail: Blob | null;
    previewUrl: string | null;
    thumbnailUrl: string | null;
}

interface PreparedFile {
    body: Blob;
    mimeType: string;
    kind: MediaKind;
    thumbnail: Blob | null;
    width?: number;
    height?: number;
    durationSeconds?: number;
}

const EMPTY_PREVIEW = { kind: "File", fileName: "", mimeType: "", size: 0, previewUrl: "", thumbUrl: "", videoHtml: "", caption: "", viewOnce: false, uploading: false, progress: 0 };
const EMPTY_VIEWER = { kind: "File", fileName: "", imageUrl: "", videoHtml: "", downloadUrl: "", viewOnce: false };
const PDF_MIME = "application/pdf";
const UPLOADING_PULSE_MS = 3_000;

/**
 * Anexos do composer: botão de anexo, colar imagem, arrastar e soltar sobre a área de mensagens, prévia com legenda
 * e envio (Upload -> miniatura do vídeo -> SendMessage com Upload_ID, cancelável) e visualizador em tela cheia.
 * O estado da prévia e do visualizador é JSONModel "compose" de cada diálogo (só UI).
 */
export default class MediaSection {

    public readonly formatter = formatter;

    private pending: PendingUpload | null = null;

    private uploadAbort?: AbortController;

    private uploadingPulse?: number;

    private previewDialog?: Dialog;

    private viewerDialog?: Dialog;

    /** Mensagem cuja mídia está no visualizador: a exclusão dela fecha o visualizador. */
    private viewerMessageId = "";

    private inputDelegate?: DelegateHandlers;

    private areaDelegate?: DelegateHandlers;

    private rootDelegate?: DelegateHandlers;

    public constructor(private readonly controller: Chat) { }

    public init(): void {
        this.inputDelegate = { onpaste: (event: DomEvent) => this.onPaste(event) };
        this.areaDelegate = {
            ondragover: (event: DomEvent) => this.onAreaDragOver(event),
            ondragleave: (event: DomEvent) => this.onAreaDragLeave(event),
            ondrop: (event: DomEvent) => this.onAreaDrop(event)
        };
        this.rootDelegate = {
            ondragover: (event: DomEvent) => this.preventFileNavigation(event),
            ondrop: (event: DomEvent) => this.preventFileNavigation(event)
        };
        this.getInput().addEventDelegate(this.inputDelegate);
        this.getMessagesPage().addEventDelegate(this.areaDelegate);
        this.getRoot().addEventDelegate(this.rootDelegate);
    }

    public destroy(): void {
        this.stopUploadingPulse();
        this.abortUpload();
        this.discardPending();
        this.removeDelegates();
        this.previewDialog?.destroy();
        this.viewerDialog?.destroy();
    }

    public onOpenAttachMenu = (event: Button$PressEvent): void => {
        (this.controller.byId("attachMenu") as Menu).openBy(event.getSource());
    };

    /** O seletor é aberto dentro do próprio gesto (sem await antes), senão o navegador bloqueia. */
    public onPickMedia = (): void => {
        void this.pickAndPreview(MEDIA_ACCEPT);
    };

    public onPickFile = (): void => {
        void this.pickAndPreview("");
    };

    /** Envio em etapas: upload, miniatura (se vídeo) e só então a mensagem. Cancelar aborta a partir de onde estiver. */
    public onSend = async (): Promise<void> => {
        const pending = this.pending;

        if (!pending) {
            return;
        }

        const abort = new AbortController();

        this.uploadAbort = abort;
        this.patchPreview({ uploading: true, progress: 0 });
        this.startUploadingPulse(pending.conversationId);

        try {
            const message = this.outgoingMessage(pending);

            await this.upload(pending, message, abort.signal);
            this.controller.messageActions.forgetSentReply(message.replyToId);

            if (this.pending === pending) {
                this.previewDialog?.close();
            }

            this.controller.messages.refreshMessages();
            this.controller.conversations.refresh();
        } catch (error) {
            if (!isAbortError(error)) {
                this.patchPreview({ uploading: false });
                await this.controller.handleError(error, "mediaSendError");
            }
        } finally {
            this.stopUploadingPulse();

            if (this.uploadAbort === abort) {
                this.uploadAbort = undefined;
            }
        }
    };

    public onCancel = (): void => {
        this.abortUpload();
        this.previewDialog?.close();
    };

    public onPreviewClosed = (): void => {
        this.abortUpload();
        this.discardPending();
        this.patchPreview({ previewUrl: "", thumbUrl: "", videoHtml: "", caption: "", viewOnce: false, uploading: false, progress: 0 });
    };

    /** Ligar a visualização única limpa a legenda: essa mídia não tem legenda. */
    public onViewOnceChange = (): void => {
        if (this.previewViewOnce()) {
            this.patchPreview({ caption: "" });
        }
    };

    public onOpenViewer = async (event: Image$PressEvent): Promise<void> => {
        const context = event.getSource().getBindingContext();
        const attachment = this.attachmentOf(context?.getObject());
        const url = attachment ? formatter.attachmentUrl(attachment.ID, "Content", this.mediaToken()) : undefined;
        const messageId = (context?.getProperty("ID") as string | undefined) ?? "";

        if (!attachment || !url || context?.getProperty("DeletedAt")) {
            return;
        }

        if (attachment.Kind === "File") {
            await this.controller.pdfViewer.open(url, attachment.FileName, formatter.attachmentDownloadUrl(attachment.ID, this.mediaToken()) ?? url, messageId);
            return;
        }

        await this.openViewer({
            kind: attachment.Kind,
            fileName: attachment.FileName,
            url,
            downloadUrl: formatter.attachmentDownloadUrl(attachment.ID, this.mediaToken()),
            viewOnce: false,
            messageId
        });
    };

    /** Foto, vídeo ou áudio no visualizador; em visualização única não há download nem menu de contexto. */
    public async openViewer(options: ViewerOptions): Promise<void> {
        const viewer = await this.getViewerDialog();
        const { kind, url, viewOnce } = options;

        this.viewerMessageId = options.messageId;

        (viewer.getModel("compose") as JSONModel).setData({
            kind,
            fileName: options.fileName,
            viewOnce,
            imageUrl: kind === "Image" ? url : "",
            videoHtml: this.viewerMarkup(kind, url, viewOnce),
            downloadUrl: options.downloadUrl ?? ""
        });
        viewer.open();
    }

    public onDownload = (event: Button$PressEvent): void => {
        const attachment = this.attachmentOf(event.getSource<Button>().getBindingContext()?.getObject());
        const url = attachment ? formatter.attachmentDownloadUrl(attachment.ID, this.mediaToken()) : undefined;

        if (attachment && url) {
            downloadFile(url, attachment.FileName);
        }
    };

    public onDownloadViewed = (): void => {
        const model = this.viewerDialog?.getModel("compose") as JSONModel | undefined;
        const url = model?.getProperty("/downloadUrl") as string | undefined;

        if (url) {
            downloadFile(url, model?.getProperty("/fileName") as string);
        }
    };

    public onCloseViewer = (): void => {
        this.viewerDialog?.close();
    };

    /** Mensagem apagada que está no visualizador: fecha; o afterClose solta a URL e relê os campos de visualização. */
    public closeViewerOf(messageId: string): void {
        if (this.viewerMessageId === messageId) {
            this.onCloseViewer();
        }
    }

    public onViewerClosed = (): void => {
        this.viewerMessageId = "";
        this.patchViewer({ imageUrl: "", videoHtml: "" });
        this.controller.viewOnce.onViewerClosed();
    };

    private onPaste(event: DomEvent): void {
        const clipboard = (event.originalEvent as ClipboardEvent | undefined)?.clipboardData;
        const hasText = !!clipboard?.getData("text/plain");
        const image = Array.from(clipboard?.files ?? []).find((file) => file.type.startsWith("image/"));

        if (image && !hasText && this.canAttach()) {
            event.preventDefault();
            void this.openPreview(image);
        }
    }

    private onAreaDragOver(event: DomEvent): void {
        if (!this.hasFiles(event)) {
            return;
        }

        event.preventDefault();
        this.setDragging(this.canAttach());
    }

    private onAreaDragLeave(event: DomEvent): void {
        const related = (event.originalEvent as DragEvent | undefined)?.relatedTarget as Node | null | undefined;

        if (!related || !this.getMessagesPage().getDomRef()?.contains(related)) {
            this.setDragging(false);
        }
    }

    private onAreaDrop(event: DomEvent): void {
        const file = Array.from((event.originalEvent as DragEvent | undefined)?.dataTransfer?.files ?? [])[0];

        event.preventDefault();
        this.setDragging(false);

        if (file && this.canAttach()) {
            void this.openPreview(file);
        }
    }

    /** Soltar arquivo fora da área de mensagens não deve abrir o arquivo na aba. */
    private preventFileNavigation(event: DomEvent): void {
        if (this.hasFiles(event)) {
            event.preventDefault();
        }
    }

    private async pickAndPreview(accept: string): Promise<void> {
        const file = await pickFile(accept);

        if (file) {
            await this.openPreview(file);
        }
    }

    /** Valida o nome, prepara (foto reduzida, vídeo com miniatura), valida o tamanho do que vai subir e abre a prévia. */
    private async openPreview(file: File): Promise<void> {
        const nameIssue = validateName(file.name);

        if (nameIssue) {
            this.controller.showToast(nameIssue.key, nameIssue.parameters);
            return;
        }

        const prepared = await this.prepare(file);

        if (!prepared) {
            this.controller.showToast("mediaProcessError");
            return;
        }

        const sizeIssue = validateSize(prepared.kind, prepared.body.size);

        if (sizeIssue) {
            this.controller.showToast(sizeIssue.key, sizeIssue.parameters);
            return;
        }

        const previewUrl = prepared.kind === "Image" || prepared.kind === "Video" ? URL.createObjectURL(prepared.body) : null;
        const thumbnailUrl = prepared.kind === "File" && prepared.thumbnail ? URL.createObjectURL(prepared.thumbnail) : null;

        this.discardPending();
        this.pending = {
            conversationId: this.controller.getOpenConversationId(),
            body: prepared.body,
            meta: {
                kind: prepared.kind,
                fileName: file.name,
                mimeType: prepared.mimeType,
                width: prepared.width,
                height: prepared.height,
                durationSeconds: prepared.durationSeconds
            },
            thumbnail: prepared.thumbnail,
            previewUrl,
            thumbnailUrl
        };

        const dialog = await this.getPreviewDialog();

        this.patchPreview({
            kind: prepared.kind,
            fileName: file.name,
            mimeType: prepared.mimeType,
            size: prepared.body.size,
            previewUrl: previewUrl ?? "",
            thumbUrl: thumbnailUrl ?? "",
            videoHtml: prepared.kind === "Video" && previewUrl ? this.videoHtml(previewUrl, false) : "",
            caption: "",
            viewOnce: false,
            uploading: false,
            progress: 0
        });
        dialog.open();
    }

    private async prepare(file: File): Promise<PreparedFile | null> {
        const kind = kindOf(file);

        if (kind === "Image") {
            const image = await prepareImage(file);

            return image ? { body: image.blob, mimeType: image.mimeType, kind, thumbnail: null, width: image.width, height: image.height } : null;
        }

        if (kind === "File" && file.type === PDF_MIME) {
            const pdf = await renderPdfThumbnail(file);

            return { body: file, mimeType: file.type, kind, thumbnail: pdf.thumbnail };
        }

        if (kind === "Video") {
            const video = await inspectVideo(file);

            return {
                body: file,
                mimeType: file.type,
                kind,
                thumbnail: video.thumbnail,
                width: video.width,
                height: video.height,
                durationSeconds: video.durationSeconds
            };
        }

        return { body: file, mimeType: file.type || "application/octet-stream", kind, thumbnail: null };
    }

    private async upload(pending: PendingUpload, message: MediaMessage, signal: AbortSignal): Promise<void> {
        const media = this.controller.getAppComponent().getMediaService();
        const uploadId = await media.upload(pending.body, {
            ...pending.meta,
            conversationId: pending.conversationId,
            size: pending.body.size
        }, (fraction) => this.reportUploadProgress(pending.conversationId, fraction), signal);

        if (pending.thumbnail) {
            await this.uploadThumbnail(media, uploadId, pending.thumbnail, signal);
        }

        await media.sendUploaded(pending.conversationId, uploadId, message, signal);
    }

    /** Sem miniatura o vídeo ainda é enviado; só cancelamento e sessão vencida interrompem o envio. */
    private async uploadThumbnail(media: MediaService, uploadId: string, thumbnail: Blob, signal: AbortSignal): Promise<void> {
        try {
            await media.uploadThumbnail(uploadId, thumbnail, signal);
        } catch (error) {
            if (isAbortError(error) || isUnauthorized(error)) {
                throw error;
            }
        }
    }

    /** Avisa "enviando mídia" no início e a cada 3 s, para upload lento sem progresso não expirar no receptor. */
    private startUploadingPulse(conversationId: string): void {
        this.stopUploadingPulse();
        this.announceUploading(conversationId);
        this.uploadingPulse = window.setInterval(() => this.announceUploading(conversationId), UPLOADING_PULSE_MS);
    }

    private stopUploadingPulse(): void {
        window.clearInterval(this.uploadingPulse);
        this.uploadingPulse = undefined;
    }

    private reportUploadProgress(conversationId: string, fraction: number): void {
        this.patchPreview({ progress: Math.round(fraction * 100) });
        this.announceUploading(conversationId);
    }

    private announceUploading(conversationId: string): void {
        this.controller.getRealtime().sendActivity(conversationId, "uploading");
    }

    private abortUpload(): void {
        this.uploadAbort?.abort();
        this.uploadAbort = undefined;
    }

    private discardPending(): void {
        [this.pending?.previewUrl, this.pending?.thumbnailUrl].forEach((url) => {
            if (url) {
                URL.revokeObjectURL(url);
            }
        });

        this.pending = null;
    }

    private attachmentOf(row: unknown): AttachmentRow | undefined {
        return (row as MediaMessageRow | undefined)?.Attachment ?? undefined;
    }

    private previewCaption(): string {
        const caption = (this.previewDialog?.getModel("compose") as JSONModel | undefined)?.getProperty("/caption") as string | undefined;

        return caption?.trim() ?? "";
    }

    private patchPreview(patch: Record<string, unknown>): void {
        this.patchModel(this.previewDialog, patch);
    }

    private patchViewer(patch: Record<string, unknown>): void {
        this.patchModel(this.viewerDialog, patch);
    }

    private patchModel(dialog: Dialog | undefined, patch: Record<string, unknown>): void {
        const model = dialog?.getModel("compose") as JSONModel | undefined;

        Object.entries(patch).forEach(([key, value]) => model?.setProperty(`/${key}`, value));
    }

    private async getPreviewDialog(): Promise<Dialog> {
        this.previewDialog ??= await this.controller.loadDialog("MediaPreviewDialog", this, { ...EMPTY_PREVIEW });

        return this.previewDialog;
    }

    private async getViewerDialog(): Promise<Dialog> {
        if (!this.viewerDialog) {
            this.viewerDialog = await this.controller.loadDialog("MediaViewer", this, { ...EMPTY_VIEWER });
            this.viewerDialog.addEventDelegate({ oncontextmenu: (event: DomEvent) => this.blockContextMenuInViewOnce(event) });
        }

        return this.viewerDialog;
    }

    private blockContextMenuInViewOnce(event: DomEvent): void {
        if ((this.viewerDialog?.getModel("compose") as JSONModel | undefined)?.getProperty("/viewOnce") === true) {
            event.preventDefault();
        }
    }

    private previewViewOnce(): boolean {
        return (this.previewDialog?.getModel("compose") as JSONModel | undefined)?.getProperty("/viewOnce") === true;
    }

    /** Foto e vídeo podem ser de visualização única (sem legenda); arquivo não. A resposta ativa vai junto. */
    private outgoingMessage(pending: PendingUpload): MediaMessage {
        const viewOnce = pending.meta.kind !== "File" && this.previewViewOnce();

        return {
            caption: viewOnce ? "" : this.previewCaption(),
            viewOnce,
            replyToId: this.controller.messageActions.getReplyId()
        };
    }

    private viewerMarkup(kind: MediaKind, url: string, viewOnce: boolean): string {
        if (kind === "Video") {
            return this.videoHtml(url, true, viewOnce);
        }

        return kind === "Audio" ? this.audioHtml(url) : "";
    }

    /** A URL vem de IDs e do token (já codificado); encodeXML evita que qualquer caractere quebre o atributo. */
    private videoHtml(url: string, autoplay: boolean, viewOnce = false): string {
        const playback = autoplay ? "autoplay" : "muted";
        const restriction = viewOnce ? ' controlslist="nodownload" disablepictureinpicture' : "";

        return `<video class="rsVideoEl" controls playsinline ${playback}${restriction} src="${encodeXML(url)}"></video>`;
    }

    /** Áudio de visualização única: controle nativo sem download. */
    private audioHtml(url: string): string {
        return `<audio class="rsAudioEl" controls autoplay controlslist="nodownload" src="${encodeXML(url)}"></audio>`;
    }

    /** Anexo só com conversa aberta e composer visível (canal "só admins publicam" para membro comum fica fora). */
    private canAttach(): boolean {
        return !!this.controller.getOpenConversationId() && (this.controller.byId("composer") as HBox).getVisible() && !this.controller.messageActions.isEditing();
    }

    private hasFiles(event: DomEvent): boolean {
        return Array.from((event.originalEvent as DragEvent | undefined)?.dataTransfer?.types ?? []).includes("Files");
    }

    private setDragging(dragging: boolean): void {
        this.controller.getUiModel().setProperty("/dragging", dragging);
    }

    private removeDelegates(): void {
        if (this.inputDelegate) {
            this.getInput().removeEventDelegate(this.inputDelegate);
        }

        if (this.areaDelegate) {
            this.getMessagesPage().removeEventDelegate(this.areaDelegate);
        }

        if (this.rootDelegate) {
            this.getRoot().removeEventDelegate(this.rootDelegate);
        }
    }

    private mediaToken(): string {
        return this.controller.getSessionModel().getProperty("/mediaToken") as string;
    }

    private getInput(): TextArea {
        return this.controller.byId("composerInput") as TextArea;
    }

    private getMessagesPage(): VBox {
        return this.controller.byId("messagesPage") as VBox;
    }

    private getRoot(): HBox {
        return this.controller.byId("chatPage") as HBox;
    }

}
