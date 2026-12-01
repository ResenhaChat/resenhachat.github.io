sap.ui.define(["sap/base/security/encodeXML", "../../model/formatter", "../../util/pickFile", "../../util/download", "../../util/mediaTools", "../../util/errors"], function (encodeXML, __formatter, ____util_pickFile, ____util_download, ____util_mediaTools, ____util_errors) {
  "use strict";

  function _interopRequireDefault(obj) {
    return obj && obj.__esModule && typeof obj.default !== "undefined" ? obj.default : obj;
  }
  const formatter = _interopRequireDefault(__formatter);
  const pickFile = ____util_pickFile["pickFile"];
  const downloadFile = ____util_download["downloadFile"];
  const MEDIA_ACCEPT = ____util_mediaTools["MEDIA_ACCEPT"];
  const inspectVideo = ____util_mediaTools["inspectVideo"];
  const kindOf = ____util_mediaTools["kindOf"];
  const prepareImage = ____util_mediaTools["prepareImage"];
  const renderPdfThumbnail = ____util_mediaTools["renderPdfThumbnail"];
  const validateName = ____util_mediaTools["validateName"];
  const validateSize = ____util_mediaTools["validateSize"];
  const isAbortError = ____util_errors["isAbortError"];
  const isUnauthorized = ____util_errors["isUnauthorized"];
  const EMPTY_PREVIEW = {
    kind: "File",
    fileName: "",
    mimeType: "",
    size: 0,
    previewUrl: "",
    thumbUrl: "",
    videoHtml: "",
    caption: "",
    viewOnce: false,
    uploading: false,
    progress: 0
  };
  const EMPTY_VIEWER = {
    kind: "File",
    fileName: "",
    imageUrl: "",
    videoHtml: "",
    downloadUrl: "",
    viewOnce: false
  };
  const PDF_MIME = "application/pdf";
  const UPLOADING_PULSE_MS = 3_000;

  /**
   * Anexos do composer: botão de anexo, colar imagem, arrastar e soltar sobre a área de mensagens, prévia com legenda
   * e envio (Upload -> miniatura do vídeo -> SendMessage com Upload_ID, cancelável) e visualizador em tela cheia.
   * O estado da prévia e do visualizador é JSONModel "compose" de cada diálogo (só UI).
   */
  class MediaSection {
    formatter = formatter;
    pending = null;
    /** Mensagem cuja mídia está no visualizador: a exclusão dela fecha o visualizador. */
    viewerMessageId = "";
    constructor(controller) {
      this.controller = controller;
    }
    init() {
      this.inputDelegate = {
        onpaste: event => this.onPaste(event)
      };
      this.areaDelegate = {
        ondragover: event => this.onAreaDragOver(event),
        ondragleave: event => this.onAreaDragLeave(event),
        ondrop: event => this.onAreaDrop(event)
      };
      this.rootDelegate = {
        ondragover: event => this.preventFileNavigation(event),
        ondrop: event => this.preventFileNavigation(event)
      };
      this.getInput().addEventDelegate(this.inputDelegate);
      this.getMessagesPage().addEventDelegate(this.areaDelegate);
      this.getRoot().addEventDelegate(this.rootDelegate);
    }
    destroy() {
      this.stopUploadingPulse();
      this.abortUpload();
      this.discardPending();
      this.removeDelegates();
      this.previewDialog?.destroy();
      this.viewerDialog?.destroy();
    }
    onOpenAttachMenu = event => {
      this.controller.byId("attachMenu").openBy(event.getSource());
    };

    /** O seletor é aberto dentro do próprio gesto (sem await antes), senão o navegador bloqueia. */
    onPickMedia = () => {
      void this.pickAndPreview(MEDIA_ACCEPT);
    };
    onPickFile = () => {
      void this.pickAndPreview("");
    };

    /** Envio em etapas: upload, miniatura (se vídeo) e só então a mensagem. Cancelar aborta a partir de onde estiver. */
    onSend = async () => {
      const pending = this.pending;
      if (!pending) {
        return;
      }
      const abort = new AbortController();
      this.uploadAbort = abort;
      this.patchPreview({
        uploading: true,
        progress: 0
      });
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
          this.patchPreview({
            uploading: false
          });
          await this.controller.handleError(error, "mediaSendError");
        }
      } finally {
        this.stopUploadingPulse();
        if (this.uploadAbort === abort) {
          this.uploadAbort = undefined;
        }
      }
    };
    onCancel = () => {
      this.abortUpload();
      this.previewDialog?.close();
    };
    onPreviewClosed = () => {
      this.abortUpload();
      this.discardPending();
      this.patchPreview({
        previewUrl: "",
        thumbUrl: "",
        videoHtml: "",
        caption: "",
        viewOnce: false,
        uploading: false,
        progress: 0
      });
    };

    /** Ligar a visualização única limpa a legenda: essa mídia não tem legenda. */
    onViewOnceChange = () => {
      if (this.previewViewOnce()) {
        this.patchPreview({
          caption: ""
        });
      }
    };
    onOpenViewer = async event => {
      const context = event.getSource().getBindingContext();
      const attachment = this.attachmentOf(context?.getObject());
      const url = attachment ? formatter.attachmentUrl(attachment.ID, "Content", this.mediaToken()) : undefined;
      const messageId = context?.getProperty("ID") ?? "";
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
    async openViewer(options) {
      const viewer = await this.getViewerDialog();
      const {
        kind,
        url,
        viewOnce
      } = options;
      this.viewerMessageId = options.messageId;
      viewer.getModel("compose").setData({
        kind,
        fileName: options.fileName,
        viewOnce,
        imageUrl: kind === "Image" ? url : "",
        videoHtml: this.viewerMarkup(kind, url, viewOnce),
        downloadUrl: options.downloadUrl ?? ""
      });
      viewer.open();
    }
    onDownload = event => {
      const attachment = this.attachmentOf(event.getSource().getBindingContext()?.getObject());
      const url = attachment ? formatter.attachmentDownloadUrl(attachment.ID, this.mediaToken()) : undefined;
      if (attachment && url) {
        downloadFile(url, attachment.FileName);
      }
    };
    onDownloadViewed = () => {
      const model = this.viewerDialog?.getModel("compose");
      const url = model?.getProperty("/downloadUrl");
      if (url) {
        downloadFile(url, model?.getProperty("/fileName"));
      }
    };
    onCloseViewer = () => {
      this.viewerDialog?.close();
    };

    /** Mensagem apagada que está no visualizador: fecha; o afterClose solta a URL e relê os campos de visualização. */
    closeViewerOf(messageId) {
      if (this.viewerMessageId === messageId) {
        this.onCloseViewer();
      }
    }
    onViewerClosed = () => {
      this.viewerMessageId = "";
      this.patchViewer({
        imageUrl: "",
        videoHtml: ""
      });
      this.controller.viewOnce.onViewerClosed();
    };
    onPaste(event) {
      const clipboard = event.originalEvent?.clipboardData;
      const hasText = !!clipboard?.getData("text/plain");
      const image = Array.from(clipboard?.files ?? []).find(file => file.type.startsWith("image/"));
      if (image && !hasText && this.canAttach()) {
        event.preventDefault();
        void this.openPreview(image);
      }
    }
    onAreaDragOver(event) {
      if (!this.hasFiles(event)) {
        return;
      }
      event.preventDefault();
      this.setDragging(this.canAttach());
    }
    onAreaDragLeave(event) {
      const related = event.originalEvent?.relatedTarget;
      if (!related || !this.getMessagesPage().getDomRef()?.contains(related)) {
        this.setDragging(false);
      }
    }
    onAreaDrop(event) {
      const file = Array.from(event.originalEvent?.dataTransfer?.files ?? [])[0];
      event.preventDefault();
      this.setDragging(false);
      if (file && this.canAttach()) {
        void this.openPreview(file);
      }
    }

    /** Soltar arquivo fora da área de mensagens não deve abrir o arquivo na aba. */
    preventFileNavigation(event) {
      if (this.hasFiles(event)) {
        event.preventDefault();
      }
    }
    async pickAndPreview(accept) {
      const file = await pickFile(accept);
      if (file) {
        await this.openPreview(file);
      }
    }

    /** Valida o nome, prepara (foto reduzida, vídeo com miniatura), valida o tamanho do que vai subir e abre a prévia. */
    async openPreview(file) {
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
    async prepare(file) {
      const kind = kindOf(file);
      if (kind === "Image") {
        const image = await prepareImage(file);
        return image ? {
          body: image.blob,
          mimeType: image.mimeType,
          kind,
          thumbnail: null,
          width: image.width,
          height: image.height
        } : null;
      }
      if (kind === "File" && file.type === PDF_MIME) {
        const pdf = await renderPdfThumbnail(file);
        return {
          body: file,
          mimeType: file.type,
          kind,
          thumbnail: pdf.thumbnail
        };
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
      return {
        body: file,
        mimeType: file.type || "application/octet-stream",
        kind,
        thumbnail: null
      };
    }
    async upload(pending, message, signal) {
      const media = this.controller.getAppComponent().getMediaService();
      const uploadId = await media.upload(pending.body, {
        ...pending.meta,
        conversationId: pending.conversationId,
        size: pending.body.size
      }, fraction => this.reportUploadProgress(pending.conversationId, fraction), signal);
      if (pending.thumbnail) {
        await this.uploadThumbnail(media, uploadId, pending.thumbnail, signal);
      }
      await media.sendUploaded(pending.conversationId, uploadId, message, signal);
    }

    /** Sem miniatura o vídeo ainda é enviado; só cancelamento e sessão vencida interrompem o envio. */
    async uploadThumbnail(media, uploadId, thumbnail, signal) {
      try {
        await media.uploadThumbnail(uploadId, thumbnail, signal);
      } catch (error) {
        if (isAbortError(error) || isUnauthorized(error)) {
          throw error;
        }
      }
    }

    /** Avisa "enviando mídia" no início e a cada 3 s, para upload lento sem progresso não expirar no receptor. */
    startUploadingPulse(conversationId) {
      this.stopUploadingPulse();
      this.announceUploading(conversationId);
      this.uploadingPulse = window.setInterval(() => this.announceUploading(conversationId), UPLOADING_PULSE_MS);
    }
    stopUploadingPulse() {
      window.clearInterval(this.uploadingPulse);
      this.uploadingPulse = undefined;
    }
    reportUploadProgress(conversationId, fraction) {
      this.patchPreview({
        progress: Math.round(fraction * 100)
      });
      this.announceUploading(conversationId);
    }
    announceUploading(conversationId) {
      this.controller.getRealtime().sendActivity(conversationId, "uploading");
    }
    abortUpload() {
      this.uploadAbort?.abort();
      this.uploadAbort = undefined;
    }
    discardPending() {
      [this.pending?.previewUrl, this.pending?.thumbnailUrl].forEach(url => {
        if (url) {
          URL.revokeObjectURL(url);
        }
      });
      this.pending = null;
    }
    attachmentOf(row) {
      return row?.Attachment ?? undefined;
    }
    previewCaption() {
      const caption = this.previewDialog?.getModel("compose")?.getProperty("/caption");
      return caption?.trim() ?? "";
    }
    patchPreview(patch) {
      this.patchModel(this.previewDialog, patch);
    }
    patchViewer(patch) {
      this.patchModel(this.viewerDialog, patch);
    }
    patchModel(dialog, patch) {
      const model = dialog?.getModel("compose");
      Object.entries(patch).forEach(([key, value]) => model?.setProperty(`/${key}`, value));
    }
    async getPreviewDialog() {
      this.previewDialog ??= await this.controller.loadDialog("MediaPreviewDialog", this, {
        ...EMPTY_PREVIEW
      });
      return this.previewDialog;
    }
    async getViewerDialog() {
      if (!this.viewerDialog) {
        this.viewerDialog = await this.controller.loadDialog("MediaViewer", this, {
          ...EMPTY_VIEWER
        });
        this.viewerDialog.addEventDelegate({
          oncontextmenu: event => this.blockContextMenuInViewOnce(event)
        });
      }
      return this.viewerDialog;
    }
    blockContextMenuInViewOnce(event) {
      if (this.viewerDialog?.getModel("compose")?.getProperty("/viewOnce") === true) {
        event.preventDefault();
      }
    }
    previewViewOnce() {
      return this.previewDialog?.getModel("compose")?.getProperty("/viewOnce") === true;
    }

    /** Foto e vídeo podem ser de visualização única (sem legenda); arquivo não. A resposta ativa vai junto. */
    outgoingMessage(pending) {
      const viewOnce = pending.meta.kind !== "File" && this.previewViewOnce();
      return {
        caption: viewOnce ? "" : this.previewCaption(),
        viewOnce,
        replyToId: this.controller.messageActions.getReplyId()
      };
    }
    viewerMarkup(kind, url, viewOnce) {
      if (kind === "Video") {
        return this.videoHtml(url, true, viewOnce);
      }
      return kind === "Audio" ? this.audioHtml(url) : "";
    }

    /** A URL vem de IDs e do token (já codificado); encodeXML evita que qualquer caractere quebre o atributo. */
    videoHtml(url, autoplay, viewOnce = false) {
      const playback = autoplay ? "autoplay" : "muted";
      const restriction = viewOnce ? ' controlslist="nodownload" disablepictureinpicture' : "";
      return `<video class="rsVideoEl" controls playsinline ${playback}${restriction} src="${encodeXML(url)}"></video>`;
    }

    /** Áudio de visualização única: controle nativo sem download. */
    audioHtml(url) {
      return `<audio class="rsAudioEl" controls autoplay controlslist="nodownload" src="${encodeXML(url)}"></audio>`;
    }

    /** Anexo só com conversa aberta e composer visível (canal "só admins publicam" para membro comum fica fora). */
    canAttach() {
      return !!this.controller.getOpenConversationId() && this.controller.byId("composer").getVisible() && !this.controller.messageActions.isEditing();
    }
    hasFiles(event) {
      return Array.from(event.originalEvent?.dataTransfer?.types ?? []).includes("Files");
    }
    setDragging(dragging) {
      this.controller.getUiModel().setProperty("/dragging", dragging);
    }
    removeDelegates() {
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
    mediaToken() {
      return this.controller.getSessionModel().getProperty("/mediaToken");
    }
    getInput() {
      return this.controller.byId("composerInput");
    }
    getMessagesPage() {
      return this.controller.byId("messagesPage");
    }
    getRoot() {
      return this.controller.byId("chatPage");
    }
  }
  return MediaSection;
});
//# sourceMappingURL=MediaSection-dbg.js.map
