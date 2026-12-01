sap.ui.define(["../../model/formatter", "../../util/linkUrl", "./MessagesSection"], function (__formatter, ____util_linkUrl, ___MessagesSection) {
  "use strict";

  function _interopRequireDefault(obj) {
    return obj && obj.__esModule && typeof obj.default !== "undefined" ? obj.default : obj;
  }
  const formatter = _interopRequireDefault(__formatter);
  const firstUrl = ____util_linkUrl["firstUrl"];
  const LINK_PREVIEW_FIELDS = ___MessagesSection["LINK_PREVIEW_FIELDS"];
  const DEBOUNCE_MS = 600;
  const EMPTY_CARD = {
    visible: false,
    loading: false,
    url: "",
    id: "",
    title: "",
    description: "",
    site: "",
    hasImage: false
  };

  /**
   * Prévia de link no composer: pede a prévia (função PreviewLink) depois de uma pausa na digitação e mostra um cartão acima do campo.
   * "Não mostrar prévia" recusa a URL nesta conversa: o envio leva LinkPreview=false até a mensagem sair.
   * Também remove a prévia de uma mensagem minha pelo menu da bolha.
   */
  class LinkPreviewSection {
    /** Sobe a cada reset, troca de URL ou recusa: resposta de um pedido antigo é descartada. */
    version = 0;

    /** Última URL do rascunho: a mesma URL não pede a prévia de novo. */
    lastUrl = "";
    constructor(controller) {
      this.controller = controller;
    }
    destroy() {
      window.clearTimeout(this.timer);
    }

    /** A cada tecla e ao trocar de conversa: agenda o pedido da prévia da 1ª URL do rascunho. */
    onDraftChange(conversationId) {
      const url = firstUrl(this.controller.getUiModel().getProperty("/draft")) ?? "";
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
    reset() {
      this.invalidate();
      this.lastUrl = "";
    }

    /** "Não mostrar prévia": a URL do cartão fica recusada nesta conversa. */
    onDismiss = () => {
      const card = this.controller.getUiModel().getProperty("/linkPreview");
      this.controller.getUiModel().setProperty(`/linkPreviewDismissed/${this.controller.getOpenConversationId()}`, card.url);
      this.invalidate();
    };

    /** Miniatura que não carrega: o cartão segue sem imagem. */
    onImageError = () => {
      this.controller.getUiModel().setProperty("/linkPreview/hasImage", false);
    };

    /** Envio: LinkPreview=false quando o texto tem a URL recusada nesta conversa; sem recusa o servidor gera a prévia. */
    sendOption(conversationId, text) {
      const url = firstUrl(text) ?? "";
      return url && url === this.dismissedUrl(conversationId) ? false : undefined;
    }

    /** Depois de enviar, a recusa acaba: a próxima mensagem com a mesma URL volta a ter prévia. */
    forgetDismissal(conversationId) {
      this.controller.getUiModel().setProperty(`/linkPreviewDismissed/${conversationId}`, "");
    }

    /** Menu "Remover prévia" da minha mensagem: a bolha relê a navegação LinkPreview e LinkPreviewDisabled. */
    onRemoveFromMenu = event => {
      void this.removePreview(event.getSource().getBindingContext());
    };
    async loadPreview(url) {
      const version = this.version;
      this.setCard({
        ...EMPTY_CARD,
        visible: true,
        loading: true,
        url
      });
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
    showPreview(url, preview) {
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
    async removePreview(context) {
      const messageId = context.getProperty("ID");
      try {
        await this.controller.getChatService().removeLinkPreview(messageId);
      } catch (error) {
        await this.controller.handleError(error, "removePreviewError");
        return;
      }
      await this.controller.messages.refreshMessage(messageId, LINK_PREVIEW_FIELDS).catch(() => undefined);
    }

    /** Cancela o pedido em voo e some com o cartão. */
    invalidate() {
      this.version += 1;
      window.clearTimeout(this.timer);
      this.hide();
    }
    hide() {
      this.setCard({
        ...EMPTY_CARD
      });
    }
    setCard(card) {
      this.controller.getUiModel().setProperty("/linkPreview", card);
    }
    dismissedUrl(conversationId) {
      return this.controller.getUiModel().getProperty(`/linkPreviewDismissed/${conversationId}`) ?? "";
    }
    isEditing() {
      return this.controller.getUiModel().getProperty("/editing") !== null;
    }
  }
  return LinkPreviewSection;
});
//# sourceMappingURL=LinkPreviewSection-dbg.js.map
