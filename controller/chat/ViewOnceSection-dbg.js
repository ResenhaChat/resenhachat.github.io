sap.ui.define(["./MessagesSection", "../../util/errors"], function (___MessagesSection, ____util_errors) {
  "use strict";

  const VIEW_ONCE_FIELDS = ___MessagesSection["VIEW_ONCE_FIELDS"];
  const isGone = ____util_errors["isGone"];
  /**
   * Visualização única do destinatário: o Content é baixado uma vez como Blob (o servidor registra a visualização nesse GET)
   * e exibido por object URL no visualizador. Ao fechar (ou se já foi aberta), só os campos de visualização da linha são relidos.
   */
  class ViewOnceSection {
    objectUrl = null;

    /** Linha aberta por último: o refresh dos campos de visualização sai dela, sem reler a lista. */
    openedContext = null;

    /** Um toque por mensagem por vez: enquanto o GET roda, outro toque na mesma mensagem é ignorado. */
    opening = new Set();
    constructor(controller) {
      this.controller = controller;
    }
    destroy() {
      this.revokeUrl();
    }
    onOpen = async event => {
      const source = event.getSource();
      const context = source.getBindingContext();
      const row = context?.getObject();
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
    onViewerClosed = () => {
      if (this.objectUrl) {
        this.revokeUrl();
        void this.refreshRow(this.openedContext);
      }
    };
    async reportFailure(error, context) {
      if (isGone(error)) {
        this.controller.showToast(context.getProperty("DeletedAt") ? "deletedToast" : "viewOnceAlreadyViewed");
        await this.refreshRow(context);
        return;
      }
      await this.controller.handleError(error, "viewOnceError");
    }

    /** Só os campos de visualização da linha ($auto explícito: o grupo da página é deferred); sem contexto, relê a lista. */
    async refreshRow(context) {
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
    revokeUrl() {
      if (this.objectUrl) {
        URL.revokeObjectURL(this.objectUrl);
        this.objectUrl = null;
      }
    }
  }
  return ViewOnceSection;
});
//# sourceMappingURL=ViewOnceSection-dbg.js.map
