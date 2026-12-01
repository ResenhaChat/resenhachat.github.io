sap.ui.define(["sap/ui/core/Element", "../../model/formatter", "../../util/MenuItemSync", "../../util/errors", "./MessagesSection"], function (CoreElement, __formatter, __MenuItemSync, ____util_errors, ___MessagesSection) {
  "use strict";

  function _interopRequireDefault(obj) {
    return obj && obj.__esModule && typeof obj.default !== "undefined" ? obj.default : obj;
  }
  const formatter = _interopRequireDefault(__formatter);
  const MenuItemSync = _interopRequireDefault(__MenuItemSync);
  const isUnauthorized = ____util_errors["isUnauthorized"];
  const EDIT_FIELDS = ___MessagesSection["EDIT_FIELDS"];
  const LONG_PRESS_MS = 450;
  const MOVE_TOLERANCE_PX = 10;
  const EDIT_WINDOW_MS = 15 * 60 * 1000;
  const ITEM_SELECTOR = ".rsMsgItem";
  const BUBBLE_SELECTOR = ".rsBubble";
  const QUOTE_SELECTOR = ".rsQuote";
  const QUOTE_KEYS = ["Enter", " "];
  /** Alvos com gesto próprio (botão, mídia, áudio, visualização única): o toque longo não abre o menu neles. */
  const OWN_GESTURE_TARGETS = "button, a, input, textarea, .sapMBtn, .sapMSlider, .rsMedia, .rsAudio, .rsViewOnce";
  /**
   * Ações da mensagem: menu da bolha (botão, toque longo, clique direito e teclado), resposta com citação, cópia e edição.
   * Resposta e edição são estado de UI (JSONModel "ui"); o texto editado vai pela action EditMessage.
   */
  class MessageActionsSection {
    delegate = {
      onAfterRendering: () => this.bindGestures()
    };
    /** Toque longo já abriu o menu: o contextmenu e o clique que o navegador disparam em seguida não repetem a ação. */
    longPressFired = false;

    /** Controle que ancorou o último menu: a barra de reações abre no mesmo lugar. */

    constructor(controller) {
      this.controller = controller;
    }
    init() {
      this.getList().addEventDelegate(this.delegate);
    }
    destroy() {
      this.cancelPress();
      this.unbindGestures();
      this.getList().removeEventDelegate(this.delegate);
      this.menuItems?.destroy();
    }

    /** Botão de ações da bolha: o menu recebe o contexto da mensagem. */
    onOpenMenu = event => {
      const button = event.getSource();
      this.openMenu(button, button.getBindingContext());
    };
    onReply = event => {
      this.startReply(this.contextOf(event));
    };
    onEdit = event => {
      this.startEdit(this.contextOf(event));
    };
    onCopy = event => {
      void this.copy(this.contextOf(event));
    };
    onForward = event => {
      void this.controller.forward.open(this.contextOf(event).getProperty("ID"));
    };
    onReact = event => {
      if (this.menuAnchor) {
        this.controller.reactions.openFromMenu(this.menuAnchor, this.contextOf(event));
      }
    };
    onInfo = event => {
      void this.controller.info.open(this.contextOf(event), true);
    };
    onReactions = event => {
      void this.controller.info.open(this.contextOf(event), false);
    };
    onDelete = event => {
      void this.deleteForAll(this.contextOf(event));
    };
    onCancelReply = () => {
      this.clearReply();
      this.focusInput();
    };
    onCancelEdit = () => {
      this.cancelEdit();
      this.focusInput();
    };

    /** Esc no campo: sai da edição ou cancela a resposta, o que estiver ativo. */
    cancelCurrent() {
      if (this.isEditing()) {
        this.onCancelEdit();
      } else if (this.getReplyId()) {
        this.onCancelReply();
      }
    }

    /** Troca de conversa: a resposta e a edição são da conversa anterior. */
    resetForConversation() {
      this.cancelEdit();
      this.clearReply();
    }

    /** Mensagem apagada: sai da barra de resposta e da edição se for ela. */
    forgetMessage(messageId) {
      if (this.getReplyId() === messageId) {
        this.clearReply();
      }
      if (this.controller.getUiModel().getProperty("/editing")?.id === messageId) {
        this.cancelEdit();
      }
    }
    getReplyId() {
      return this.controller.getUiModel().getProperty("/reply")?.id;
    }

    /** Depois de enviar, limpa a resposta só se ela ainda é a que foi enviada (o usuário pode ter escolhido outra). */
    forgetSentReply(sentReplyId) {
      if (sentReplyId && this.getReplyId() === sentReplyId) {
        this.clearReply();
      }
    }
    isEditing() {
      return this.controller.getUiModel().getProperty("/editing") !== null;
    }

    /** Marca a citação da bolha como controle de teclado: a view não aceita tabindex nem role. */
    markQuote(item) {
      const quote = item.getDomRef()?.querySelector(QUOTE_SELECTOR);
      const context = item.getBindingContext();
      if (quote) {
        quote.setAttribute("tabindex", "0");
        quote.setAttribute("role", "button");
        quote.setAttribute("aria-label", this.controller.getText("goToQuoted"));
        quote.setAttribute("data-rs-accent", formatter.quoteAccent(context?.getProperty("ReplyTo/ID"), context?.getProperty("ReplyTo/Sender/ID")));
      }
    }

    /** Salvar a edição (Enter ou botão): sem mudança só sai do modo edição; erro mantém a edição aberta. */
    async onSaveEdit() {
      const ui = this.controller.getUiModel();
      const editing = ui.getProperty("/editing");
      const text = ui.getProperty("/draft").trim();
      if (!editing || this.isSending() || !text && !editing.allowEmpty) {
        return;
      }
      if (text === editing.original.trim()) {
        this.cancelEdit();
        return;
      }
      await this.saveEdited(editing.id, text);
    }
    bindGestures() {
      const root = this.getList().getDomRef();
      if (!root) {
        return;
      }
      this.unbindGestures();
      this.gestureRoot = root;
      root.addEventListener("pointerdown", this.onPointerDown);
      root.addEventListener("pointermove", this.onPointerMove);
      root.addEventListener("pointerup", this.cancelPress);
      root.addEventListener("pointercancel", this.cancelPress);
      root.addEventListener("contextmenu", this.onContextMenu);
      root.addEventListener("click", this.onClick);
      root.addEventListener("keydown", this.onKeyDown);
    }
    unbindGestures() {
      const root = this.gestureRoot;
      if (!root) {
        return;
      }
      root.removeEventListener("pointerdown", this.onPointerDown);
      root.removeEventListener("pointermove", this.onPointerMove);
      root.removeEventListener("pointerup", this.cancelPress);
      root.removeEventListener("pointercancel", this.cancelPress);
      root.removeEventListener("contextmenu", this.onContextMenu);
      root.removeEventListener("click", this.onClick);
      root.removeEventListener("keydown", this.onKeyDown);
      this.gestureRoot = undefined;
    }
    onPointerDown = event => {
      this.cancelPress();
      this.longPressFired = false;
      const bubble = this.gestureBubble(event.target);
      if (!bubble || event.pointerType === "mouse") {
        return;
      }
      this.pressStart = {
        x: event.clientX,
        y: event.clientY,
        bubble
      };
      this.pressTimer = window.setTimeout(this.onLongPress, LONG_PRESS_MS);
      document.addEventListener("scroll", this.cancelPress, true);
    };
    onPointerMove = event => {
      const start = this.pressStart;
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVE_TOLERANCE_PX) {
        this.cancelPress();
      }
    };
    onLongPress = () => {
      const start = this.pressStart;
      this.cancelPress();
      if (start) {
        this.longPressFired = true;
        this.openForBubble(start.bubble);
      }
    };
    cancelPress = () => {
      window.clearTimeout(this.pressTimer);
      this.pressTimer = undefined;
      this.pressStart = undefined;
      document.removeEventListener("scroll", this.cancelPress, true);
    };

    /** Clique direito, ou Shift+F10 com a linha focada (o alvo é a própria linha). */
    onContextMenu = event => {
      const bubble = this.gestureBubble(event.target);
      if (!bubble) {
        return;
      }
      event.preventDefault();
      this.cancelPress();
      if (!this.longPressFired) {
        this.openForBubble(bubble);
      }
    };

    /** Clique simples na citação rola até a original; depois de um toque longo o clique não rola. */
    onClick = event => {
      const quote = this.quoteOf(event.target);
      if (quote && !this.longPressFired) {
        this.scrollToMessage(this.quotedIdOf(quote));
      }
    };
    onKeyDown = event => {
      const quote = this.quoteOf(event.target);
      if (quote && QUOTE_KEYS.includes(event.key)) {
        event.preventDefault();
        this.scrollToMessage(this.quotedIdOf(quote));
      }
    };

    /** Bolha sob o alvo, se o alvo não tem gesto próprio. Na linha focada, a bolha é a da própria linha. */
    gestureBubble(target) {
      if (!(target instanceof Element) || target.closest(OWN_GESTURE_TARGETS)) {
        return undefined;
      }
      const bubble = target.matches(ITEM_SELECTOR) ? target.querySelector(BUBBLE_SELECTOR) : target.closest(BUBBLE_SELECTOR);
      return bubble instanceof HTMLElement ? bubble : undefined;
    }
    quoteOf(target) {
      return target instanceof Element ? target.closest(QUOTE_SELECTOR) : null;
    }

    /** O menu abre preso à linha da mensagem (o sap.m.Menu só ancora em controle). */
    openForBubble(bubble) {
      const item = this.itemOf(bubble);
      const context = item?.getBindingContext();
      if (item && context) {
        this.openMenu(item, context);
      }
    }
    openMenu(anchor, context) {
      const menu = this.controller.byId("messageMenu");
      menu.setBindingContext(context);
      this.menuItems ??= new MenuItemSync(menu);
      this.menuItems.sync(item => this.isVisibleInMenu(item, context));
      if (menu.getItems().length === 0) {
        this.controller.showToast("noMessageActions");
        return;
      }
      this.menuAnchor = anchor;
      menu.openBy(anchor);
    }
    isVisibleInMenu(item, context) {
      if (item === this.controller.byId("messageMenuReply")) {
        return this.offersReply(context);
      }
      if (item === this.controller.byId("messageMenuEdit")) {
        return this.offersEdit(context);
      }
      if (item === this.controller.byId("messageMenuForward")) {
        return this.offersForward(context);
      }
      if (item === this.controller.byId("messageMenuDelete")) {
        return this.offersDelete(context);
      }
      if (item === this.controller.byId("messageMenuReact")) {
        return this.offersReact(context);
      }
      if (item === this.controller.byId("messageMenuInfo")) {
        return this.offersInfo(context);
      }
      if (item === this.controller.byId("messageMenuReactions")) {
        return this.offersReactions(context);
      }
      if (item === this.controller.byId("messageMenuPin")) {
        return this.offersPin(context);
      }
      if (item === this.controller.byId("messageMenuRemovePreview")) {
        return this.offersRemovePreview(context);
      }
      return this.offersCopy(context);
    }

    /** Reagir vale para qualquer mensagem viva (não aviso do sistema nem apagada). */
    offersReact(context) {
      return this.isLive(context);
    }

    /** Informações da minha mensagem: leitura e reações. */
    offersInfo(context) {
      return this.isLive(context) && this.isMine(context);
    }

    /** Reações de outra pessoa só aparecem quando há alguma reação para ver. */
    offersReactions(context) {
      return this.isLive(context) && !this.isMine(context) && (context.getObject("ReactionCounts")?.length ?? 0) > 0;
    }

    /** Fixar é decisão do servidor (CanPin); mensagem apagada ou aviso do sistema não se fixa. */
    offersPin(context) {
      return this.isLive(context) && context.getProperty("CanPin") === true;
    }

    /** Só a prévia da minha mensagem sai pelo menu: a de outra pessoa não é minha para tirar. */
    offersRemovePreview(context) {
      return this.isLive(context) && this.isMine(context) && formatter.hasLinkPreview(context.getProperty("LinkPreview/ID"), context.getProperty("LinkPreview/Status"), context.getProperty("DeletedAt"));
    }
    isLive(context) {
      return formatter.isReplyable(context.getProperty("Kind"), context.getProperty("DeletedAt"));
    }
    isMine(context) {
      return context.getProperty("Sender/ID") === this.controller.getMyId();
    }
    offersReply(context) {
      return this.canPostHere() && !this.isSending() && formatter.isReplyable(context.getProperty("Kind"), context.getProperty("DeletedAt"));
    }

    /** CanEdit vem do servidor; aqui também conferimos o prazo de 15 min (conveniência) e a gravação, que esconde o composer. */
    offersEdit(context) {
      return this.canPostHere() && !this.isSending() && context.getProperty("CanEdit") === true && !this.isRecording() && this.isWithinEditWindow(context);
    }

    /** Visualização única nunca tem texto copiado: o conteúdo só é visto uma vez. */
    offersCopy(context) {
      return !!context.getProperty("Text") && !context.getProperty("DeletedAt") && !context.getProperty("IsViewOnce");
    }

    /** Encaminhar copia o conteúdo: não vale para aviso do sistema, mensagem apagada nem visualização única. */
    offersForward(context) {
      return formatter.isReplyable(context.getProperty("Kind"), context.getProperty("DeletedAt")) && !context.getProperty("IsViewOnce");
    }

    /** Apagar para todos vale só quando o servidor diz que eu posso (remetente, dono ou admin) e a mensagem ainda existe. */
    offersDelete(context) {
      return context.getProperty("CanDelete") === true && !context.getProperty("DeletedAt");
    }
    isWithinEditWindow(context) {
      const createdAt = context.getProperty("createdAt");
      return !!createdAt && Date.now() - Date.parse(createdAt) < EDIT_WINDOW_MS;
    }
    canPostHere() {
      const page = this.controller.byId("messagesPage").getBindingContext();
      return formatter.canPostHere(page?.getProperty("OnlyAdminsCanPost"), page?.getProperty("MyRole"));
    }
    startReply(context) {
      const reply = {
        id: context.getProperty("ID"),
        senderName: context.getProperty("Sender/DisplayName") ?? "",
        snippet: this.snippetOf(context)
      };
      this.cancelEdit();
      this.controller.getUiModel().setProperty("/reply", reply);
      this.focusInput();
    }
    startEdit(context) {
      const ui = this.controller.getUiModel();
      const current = ui.getProperty("/editing");
      const text = context.getProperty("Text") ?? "";
      const editing = {
        id: context.getProperty("ID"),
        original: text,
        allowEmpty: context.getProperty("Kind") !== "Text",
        draftBeforeEdit: current?.draftBeforeEdit ?? ui.getProperty("/draft")
      };
      this.clearReply();
      this.controller.linkPreview.reset();
      ui.setProperty("/editing", editing);
      ui.setProperty("/draft", text);
      this.focusInput();
    }

    /** Restaura o rascunho que estava no campo antes de começar a editar. */
    cancelEdit() {
      const ui = this.controller.getUiModel();
      const editing = ui.getProperty("/editing");
      if (editing) {
        ui.setProperty("/draft", editing.draftBeforeEdit);
        ui.setProperty("/editing", null);
        this.controller.linkPreview.onDraftChange(this.controller.getOpenConversationId());
      }
    }

    /** Confirma e apaga para todos; o feedback é local (a lista de conversas chega pelo evento message.deleted). */
    async deleteForAll(context) {
      const messageId = context.getProperty("ID");
      if (!(await this.controller.confirm("deleteConfirm"))) {
        return;
      }
      try {
        await this.controller.getChatService().deleteMessage(messageId);
      } catch (error) {
        await this.controller.handleError(error, "deleteError");
        return;
      }
      this.controller.showToast("deletedToast");
      await this.controller.messages.applyDeletion(messageId);
    }
    async saveEdited(messageId, text) {
      const ui = this.controller.getUiModel();
      ui.setProperty("/sending", true);
      try {
        await this.controller.getChatService().editMessage(messageId, text);
      } catch (error) {
        await this.controller.handleError(error, "editError");
        if (!isUnauthorized(error)) {
          this.endEdit(messageId);
        }
        return;
      } finally {
        ui.setProperty("/sending", false);
      }
      this.endEdit(messageId);
    }

    /** Sai do modo edição só se ainda é esta mensagem e relê a linha (Text, CanEdit) se ela está carregada. */
    endEdit(messageId) {
      const editing = this.controller.getUiModel().getProperty("/editing");
      if (editing?.id === messageId) {
        this.cancelEdit();
      }
      if (this.controller.messages.findContext(messageId)) {
        void this.controller.messages.refreshMessage(messageId, EDIT_FIELDS).catch(() => undefined);
      }
      this.focusInput();
    }
    clearReply() {
      this.controller.getUiModel().setProperty("/reply", null);
    }
    async copy(context) {
      try {
        /* eslint-disable fiori-custom/sap-no-navigator -- clipboard é a única API de cópia do navegador */
        if (!navigator.clipboard?.writeText) {
          throw new Error("clipboard unavailable");
        }
        await navigator.clipboard.writeText(context.getProperty("Text") ?? "");
        /* eslint-enable fiori-custom/sap-no-navigator */
        this.controller.showToast("copied");
      } catch {
        this.controller.showToast("copyError");
      }
    }

    /** Rola e destaca a mensagem citada; quando ela não está carregada, o aviso é o mesmo de antes. */
    scrollToMessage(messageId) {
      if (!this.controller.messages.scrollToMessage(messageId)) {
        this.controller.showToast("quoteNotLoaded");
      }
    }
    quotedIdOf(quote) {
      return this.itemOf(quote)?.getBindingContext()?.getProperty("ReplyTo/ID");
    }
    itemOf(element) {
      const row = element.closest(ITEM_SELECTOR);
      return row ? CoreElement.getElementById(row.id) : undefined;
    }
    snippetOf(context) {
      return formatter.replySnippet(context.getProperty("Kind"), context.getProperty("Text"), context.getProperty("Attachment/FileName"), context.getProperty("DeletedAt"), context.getProperty("IsViewOnce"));
    }
    isSending() {
      return this.controller.getUiModel().getProperty("/sending") === true;
    }
    isRecording() {
      return this.controller.getUiModel().getProperty("/recorder/active") === true;
    }
    contextOf(event) {
      return event.getSource().getBindingContext();
    }
    focusInput() {
      this.controller.byId("composerInput")?.focus();
    }
    getList() {
      return this.controller.byId("messageList");
    }
  }
  return MessageActionsSection;
});
//# sourceMappingURL=MessageActionsSection-dbg.js.map
