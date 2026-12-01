sap.ui.define(["sap/base/Log", "../../model/formatter", "../../util/errors"], function (Log, __formatter, ____util_errors) {
  "use strict";

  function _interopRequireDefault(obj) {
    return obj && obj.__esModule && typeof obj.default !== "undefined" ? obj.default : obj;
  }
  const formatter = _interopRequireDefault(__formatter);
  const errorDetail = ____util_errors["errorDetail"];
  const isNotFound = ____util_errors["isNotFound"];
  const isUnauthorized = ____util_errors["isUnauthorized"];
  /** Caminho de side effect do OData V4: propriedade simples ou navegação (ex.: a coleção de reações). */
  const NEW_MESSAGE_ANIMATION_MS = 400;
  const ACCENT_CLASSES = Array.from({
    length: 10
  }, (_, index) => `rsAccent${index + 1}`);
  const MEMBERS_LIMIT = 500;
  const NEAR_BOTTOM_PX = 80;
  const CONVERSATION_GROUP = "conversation";
  /** Vários tiques chegam em rajada (um por leitor): uma única releitura no fim da rajada. */
  const RECEIPT_DEBOUNCE_MS = 300;
  /** Campos que mudam quando alguém abre uma visualização única (relidos só na mensagem afetada). */
  const VIEW_ONCE_FIELDS = ["ViewedByMe", "ViewCount", "IsExpired"];
  /** Prévia de link: pode nascer ou sumir quando o texto muda ou alguém tira a prévia (relida só na mensagem afetada). */
  const LINK_PREVIEW_FIELDS = [{
    $NavigationPropertyPath: "LinkPreview"
  }, "LinkPreviewDisabled"];
  /** Campos que mudam quando alguém edita o texto ou a legenda (relidos só na mensagem afetada). */
  const EDIT_FIELDS = ["Text", "EditedAt", "CanEdit", ...LINK_PREVIEW_FIELDS];
  /** Campos que mudam ao fixar ou desafixar: o alfinete e se eu ainda posso fixar. */
  const PIN_FIELDS = ["PinnedAt", "CanPin"];
  /** Campos que mudam quando alguém reage à mensagem: a minha reação e os contadores dos chips. */
  const REACTION_FIELDS = ["MyReaction", {
    $NavigationPropertyPath: "ReactionCounts"
  }];
  /** Tique das minhas mensagens: muda quando o outro recebe ou lê. */
  const RECEIPT_FIELDS = ["ReceiptStatus"];
  /** Campos que mudam quando a mensagem é apagada para todos: a linha perde texto e anexo e passa a não ter ações. */
  const DELETE_PATHS = ["DeletedAt", "Text", "CanEdit", "CanDelete", {
    $NavigationPropertyPath: "Attachment"
  }];
  /** Citações que mostram uma mensagem apagada. */
  const DELETED_QUOTE_PATHS = ["ReplyTo/Text", "ReplyTo/DeletedAt"];
  /** Pulo para mensagem mais antiga que isso não carrega a conversa inteira: avisa e para. */
  const JUMP_LIMIT = 1000;
  /** Carrega algumas mensagens acima do alvo para ele não ficar na borda da lista. */
  const JUMP_MARGIN = 10;
  /** Tempo para a rolagem suave terminar antes de decidir se o botão "ir para o fim" aparece. */
  const SCROLL_SETTLE_MS = 400;
  const FLASH_MS = 1200;
  const FLASH_CLASS = "rsMsgFlash";

  /**
   * Cabeçalho + lista de mensagens da conversa aberta (/Conversations(<id>)/Messages).
   * Dono do contexto /Conversations(<id>) que o painel de detalhes compartilha: é aqui que a conversa é relida.
   */
  class MessagesSection {
    conversationId = "";

    /** Conversa que estou deixando: eventos em voo dela não devem mais gerar GET. */
    leavingConversationId = "";
    scrollPending = false;

    /** Mensagem que deve ser revelada assim que a lista a tiver carregado. */
    revealId = "";

    /** Quantas mensagens (a partir da mais nova) precisam estar na lista para o alvo aparecer. */
    revealCount = 0;
    /** Tamanho da lista na última vez que pedimos o restante até o alvo (requestItems soma; não pedir de novo sem mudança). */
    revealAskedAt = -1;
    /** O ScrollContainer não tem evento de scroll: a rolagem é lida no DOM, no máximo uma vez por quadro. */
    onNativeScroll = () => {
      if (this.scrollFrame === undefined) {
        this.scrollFrame = window.requestAnimationFrame(() => {
          this.scrollFrame = undefined;
          this.updateScrollEndButton();
        });
      }
    };
    scrollDelegate = {
      onAfterRendering: () => this.attachScroll()
    };
    isFirstRender = true;
    memberIds = [];

    /** Fatos do cabeçalho (Kind, par do Direct, nº de membros) lidos da própria página da conversa. */
    kind = "";
    peerId = null;
    memberCount = null;

    /** Não lidas da conversa aberta: começa no UnreadCount da página e zera após o MarkAsRead. */
    unreadCount = 0;
    seenMessageIds = new Set();
    names = new Map();
    /** Mensagens com releitura de reação em andamento, e as que receberam novo evento durante ela. */
    reactionsInFlight = new Set();
    reactionsDirty = new Set();

    /** Mensagem própria não recarrega nem marca como lida: o envio já atualiza a lista. */
    onMessageCreated = payload => {
      if (payload.ConversationId === this.leavingConversationId) {
        return;
      }
      if (payload.SenderId) {
        this.controller.getPresence().clearActivity(payload.ConversationId, payload.SenderId);
      }
      if (payload.ConversationId !== this.conversationId || payload.SenderId === this.controller.getMyId()) {
        return;
      }
      this.unreadCount += 1;
      if (this.isNearBottom()) {
        this.scrollPending = true;
      }
      void this.reloadMessages();
      void this.markAsReadIfVisible();
    };

    /** Só quem está na conversa aberta importa: membro relê os balões; o par do Direct relê também o cabeçalho. Sem rolar. */
    onUserUpdated = payload => {
      if (this.hasMember(payload.UserId)) {
        void this.reloadMessages();
      }
      if (payload.UserId === this.peerId) {
        void this.refreshConversation();
      }
    };

    /** Só o remetente recebe: a mídia de visualização única passou a constar como aberta por alguém. */
    onMessageViewed = payload => {
      if (payload.ConversationId === this.conversationId) {
        void this.refreshMessage(payload.MessageId);
      }
    };

    /** Mensagem editada: relê a bolha (se está carregada) e as citações que mostram essa mensagem. */
    onMessageUpdated = payload => {
      if (payload.ConversationId === this.conversationId) {
        void this.refreshEdited(payload.MessageId);
      }
    };

    /** Mensagem apagada para todos: a bolha e as citações que a mostram são relidas, e o que estava com ela sai. */
    onMessageDeleted = payload => {
      if (payload.ConversationId === this.conversationId) {
        void this.applyDeletion(payload.MessageId);
      }
    };
    onMessageReacted = payload => {
      if (payload.ConversationId === this.conversationId) {
        void this.refreshReaction(payload.MessageId);
      }
    };

    /** Alguém leu ou recebeu na conversa aberta: só o tique das minhas mensagens muda. */
    onReceiptChanged = payload => {
      if (payload.ConversationId !== this.conversationId || this.isOnlyMe(payload)) {
        return;
      }
      window.clearTimeout(this.receiptTimer);
      this.receiptTimer = window.setTimeout(() => this.refreshMyReceipts(), RECEIPT_DEBOUNCE_MS);
    };

    /** Evento só sobre mim (MarkAsRead em outra aba, ou entrega só para mim) não muda tique de ninguém. */
    isOnlyMe(payload) {
      const userIds = "UserIds" in payload ? payload.UserIds : [payload.UserId];
      const myId = this.controller.getMyId();
      return userIds.every(userId => userId === myId);
    }
    onReconnected = () => {
      if (this.conversationId) {
        this.refreshMessages();
        void this.loadUnread(this.conversationId);
      }
    };
    onVisibilityChange = () => {
      void this.markAsReadIfVisible();
    };

    /** Título, membros ou papel mudaram: relê a conversa aberta (uma vez só, aqui). */
    onConversationChanged = payload => {
      if (payload.ConversationId === this.conversationId && payload.ConversationId !== this.leavingConversationId) {
        void this.refreshConversation();
      }
    };

    /**
     * Eu saí ou fui removido: nada mais é lido dessa conversa; ao ser removido, o WS não envia members.changed.
     * @param payload Evento de saída recebido do servidor
     */
    onConversationLeft = payload => {
      if (payload.ConversationId !== this.conversationId || payload.ConversationId === this.leavingConversationId) {
        return;
      }
      this.close();
      this.controller.showToast(payload.Reason === "removed" ? "removedFromConversation" : "leftConversation");
      this.controller.conversations.refresh();
      this.controller.navTo("chat", {}, true);
    };
    constructor(controller) {
      this.controller = controller;
    }
    init() {
      const realtime = this.controller.getRealtime();
      realtime.on("message.created", this.onMessageCreated);
      realtime.on("message.viewed", this.onMessageViewed);
      realtime.on("message.updated", this.onMessageUpdated);
      realtime.on("message.deleted", this.onMessageDeleted);
      realtime.on("message.reacted", this.onMessageReacted);
      realtime.on("conversation.read", this.onReceiptChanged);
      realtime.on("conversation.delivered", this.onReceiptChanged);
      realtime.on("reconnected", this.onReconnected);
      realtime.on("conversation.updated", this.onConversationChanged);
      realtime.on("conversation.left", this.onConversationLeft);
      realtime.on("members.changed", this.onConversationChanged);
      realtime.on("user.updated", this.onUserUpdated);
      this.unsubscribePresence = this.controller.getPresence().onPresenceChange(() => void this.updateSubtitle());
      document.addEventListener("visibilitychange", this.onVisibilityChange);
      this.controller.byId("messageScroll").addEventDelegate(this.scrollDelegate);
      this.attachScroll();
    }
    destroy() {
      const realtime = this.controller.getRealtime();
      realtime.off("message.created", this.onMessageCreated);
      realtime.off("message.viewed", this.onMessageViewed);
      realtime.off("message.updated", this.onMessageUpdated);
      realtime.off("message.deleted", this.onMessageDeleted);
      realtime.off("message.reacted", this.onMessageReacted);
      realtime.off("conversation.read", this.onReceiptChanged);
      realtime.off("conversation.delivered", this.onReceiptChanged);
      realtime.off("reconnected", this.onReconnected);
      realtime.off("conversation.updated", this.onConversationChanged);
      realtime.off("conversation.left", this.onConversationLeft);
      realtime.off("members.changed", this.onConversationChanged);
      realtime.off("user.updated", this.onUserUpdated);
      window.clearTimeout(this.receiptTimer);
      this.unsubscribePresence?.();
      document.removeEventListener("visibilitychange", this.onVisibilityChange);
      this.controller.byId("messageScroll").removeEventDelegate(this.scrollDelegate);
      this.getScrollDom()?.removeEventListener("scroll", this.onNativeScroll);
      window.clearTimeout(this.settleTimer);
      window.clearTimeout(this.endScrollTimer);
      window.clearTimeout(this.flashTimer);
      window.cancelAnimationFrame(this.scrollFrame ?? 0);
    }
    open(conversationId) {
      if (conversationId === this.conversationId) {
        return;
      }
      this.conversationId = conversationId;
      this.memberIds = [];
      this.kind = "";
      this.peerId = null;
      this.memberCount = null;
      this.unreadCount = 0;
      this.seenMessageIds.clear();
      this.isFirstRender = true;
      this.scrollPending = true;
      const ui = this.controller.getUiModel();
      ui.setProperty("/conversationId", conversationId);
      ui.setProperty("/subtitle", "");
      ui.setProperty("/subtitleOnline", false);
      this.controller.byId("messagesPage").bindElement({
        path: `/Conversations(${conversationId})`,
        parameters: {
          $$updateGroupId: CONVERSATION_GROUP
        }
      });
      this.clearReveal();
      window.clearTimeout(this.settleTimer);
      window.clearTimeout(this.endScrollTimer);
      this.controller.getUiModel().setProperty("/showScrollEnd", false);
      this.refreshHeader();
      void this.loadUnread(conversationId);
      this.consumeJumpTarget(conversationId);
    }

    /** Membro da conversa aberta (lista carregada no cabeçalho): decide se uma mudança de pessoa afeta os balões. */
    hasMember(userId) {
      return this.memberIds.includes(userId);
    }
    close() {
      this.conversationId = "";
      this.leavingConversationId = "";
      this.memberIds = [];
      this.controller.getUiModel().setProperty("/conversationId", "");
      this.controller.byId("messagesPage").unbindElement();
    }

    /**
     * Chamado antes do DELETE: desvincula a conversa corrente dos eventos que ainda possam chegar.
     * @param conversationId Conversa que está sendo deixada
     */
    beginLeave(conversationId) {
      this.leavingConversationId = conversationId;
    }

    /** O DELETE falhou: a conversa continua aberta e volta a aceitar eventos. */
    endLeave() {
      this.leavingConversationId = "";
    }

    /** Relê Kind, par do Direct, nº de membros e os membros (para o online) da conversa aberta. */
    refreshHeader() {
      const id = this.conversationId;
      if (id) {
        void this.loadHeader(id);
        void this.loadMembers(id);
      }
    }

    /**
     * Recarrega a conversa aberta uma vez (contexto compartilhado com o painel) e confere MyRole:
     * se não há MyRole ou o servidor responde 404, eu saí ou fui removido e a conversa fecha.
     */
    async refreshConversation() {
      const context = this.controller.byId("messagesPage").getBindingContext();
      if (!this.conversationId || !context) {
        return;
      }
      try {
        if (!this.controller.getODataModel().hasPendingChanges(CONVERSATION_GROUP)) {
          await this.controller.byId("messagesPage").getElementBinding().requestRefresh();
        }
        if (!(await context.requestProperty("MyRole"))) {
          this.leaveConversation();
          return;
        }
        this.refreshHeader();
      } catch (error) {
        if (isNotFound(error)) {
          this.leaveConversation();
        } else if (isUnauthorized(error)) {
          await this.controller.handleError(error, "conversationsError");
        }
      }
    }

    // Substitui a conversa no histórico: o voltar do navegador não reabre a conversa.
    onBack = () => this.controller.navTo("chat", {}, true);
    scrollOnNextUpdate() {
      this.scrollPending = true;
    }
    refreshMessages() {
      this.scrollPending = true;
      void this.reloadMessages();
    }

    /** Roda a cada renderização: separador de dia, agrupamento por autor, animação e rolagem. */
    onUpdateFinished = event => {
      const items = this.getList().getItems();
      const isGrowing = event.getParameter("reason") === "Growing";
      items.forEach((item, index) => this.decorate(item, items[index + 1], !this.isFirstRender && !isGrowing));
      this.revealPending();
      if (items.length) {
        this.isFirstRender = false;
      }
      if (this.scrollPending && !isGrowing && !this.revealId) {
        this.scrollPending = false;
        window.clearTimeout(this.endScrollTimer);
        this.endScrollTimer = window.setTimeout(() => this.scrollToEnd(), 0);
      }
    };

    /**
     * Pula até a mensagem: se já está renderizada, revela; senão pede a posição ao servidor, pré-carrega até ela
     * e a revelação acontece quando a lista renderizar (a lista carrega mais se faltar).
     */
    async jumpTo(messageId) {
      if (this.findItem(messageId)) {
        this.reveal(messageId);
        return;
      }
      const conversationId = this.conversationId;
      try {
        const offset = await this.controller.getChatService().messageOffset(messageId);
        if (conversationId !== this.conversationId) {
          return;
        }
        if (offset > JUMP_LIMIT) {
          this.controller.showToast("jumpTooFar");
          return;
        }
        this.revealId = messageId;
        this.revealCount = offset + JUMP_MARGIN;
        this.revealAskedAt = -1;
        await this.getBinding()?.requestContexts(0, this.revealCount);
        if (conversationId === this.conversationId) {
          this.revealPending();
        }
      } catch (error) {
        await this.controller.handleError(error, "messagesError");
      }
    }
    onScrollToEnd = () => {
      this.scrollToEnd();
      this.controller.getUiModel().setProperty("/showScrollEnd", false);
    };

    /** Rola e destaca a mensagem se ela está na lista renderizada; devolve false se não está. */
    scrollToMessage(messageId) {
      const item = messageId ? this.findItem(messageId) : undefined;
      if (!item) {
        return false;
      }
      item.getDomRef()?.scrollIntoView({
        behavior: this.scrollBehavior(),
        block: "center"
      });
      this.flash(item);
      return true;
    }

    /** Cancela o scroll para o fim agendado e espera o próximo quadro, em que a lista já renderizou o alvo. */
    reveal(messageId) {
      this.clearReveal();
      this.scrollPending = false;
      window.clearTimeout(this.endScrollTimer);
      window.requestAnimationFrame(() => this.revealRendered(messageId));
    }
    revealRendered(messageId) {
      if (!this.scrollToMessage(messageId)) {
        return;
      }
      this.controller.getUiModel().setProperty("/showScrollEnd", true);
      window.clearTimeout(this.settleTimer);
      this.settleTimer = window.setTimeout(() => this.updateScrollEndButton(), SCROLL_SETTLE_MS);
    }
    consumeJumpTarget(conversationId) {
      const ui = this.controller.getUiModel();
      const target = ui.getProperty("/jumpTarget");
      ui.setProperty("/jumpTarget", null);
      if (target?.conversationId === conversationId) {
        void this.jumpTo(target.messageId);
      }
    }

    /**
     * Chamado a cada renderização enquanto há um alvo: revela quando ele aparece; senão pede à lista
     * o restante (uma vez por tamanho carregado, porque requestItems soma) e desiste se já chegou ao limite.
     */
    revealPending() {
      if (!this.revealId) {
        return;
      }
      if (this.findItem(this.revealId)) {
        this.reveal(this.revealId);
        return;
      }
      const loaded = this.getList().getItems().length;
      if (loaded >= this.revealCount) {
        this.clearReveal();
        return;
      }
      if (loaded !== this.revealAskedAt) {
        this.revealAskedAt = loaded;
        this.getList().requestItems(this.revealCount - loaded);
      }
    }
    clearReveal() {
      this.revealId = "";
      this.revealCount = 0;
      this.revealAskedAt = -1;
    }
    flash(item) {
      window.clearTimeout(this.flashTimer);
      this.flashedItem?.removeStyleClass(FLASH_CLASS);
      item.addStyleClass(FLASH_CLASS);
      this.flashedItem = item;
      this.flashTimer = window.setTimeout(() => item.removeStyleClass(FLASH_CLASS), FLASH_MS);
    }
    scrollBehavior() {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    }
    updateScrollEndButton() {
      const ui = this.controller.getUiModel();
      const far = !this.isNearBottom();
      if (ui.getProperty("/showScrollEnd") !== far) {
        ui.setProperty("/showScrollEnd", far);
      }
    }
    attachScroll() {
      this.getScrollDom()?.addEventListener("scroll", this.onNativeScroll, {
        passive: true
      });
    }
    getScrollDom() {
      return this.controller.byId("messageScroll").getDomRef();
    }
    leaveConversation() {
      this.close();
      this.controller.showToast("removedFromConversation");
      this.controller.conversations.refresh();
      this.controller.navTo("chat", {}, true);
    }
    decorate(item, older, animate) {
      const message = item.getBindingContext()?.getObject();
      const previous = older?.getBindingContext()?.getObject();
      if (!message) {
        return;
      }
      this.controller.messageActions.markQuote(item);
      this.controller.reactions.syncChips(item);
      const isSystem = message.Kind === "System";
      const startsDay = !previous || !formatter.sameDay(message.createdAt, previous.createdAt);
      const separator = item.getContent()[0].getItems()[0];
      separator.setVisible(startsDay);
      separator.setText(formatter.dayLabel(message.createdAt));
      const accentClass = `rsAccent${formatter.accentIndex(message.Sender?.ID)}`;
      ACCENT_CLASSES.forEach(cssClass => item.toggleStyleClass(cssClass, !isSystem && cssClass === accentClass));
      item.toggleStyleClass("rsGrouped", !isSystem && !startsDay && previous?.Sender?.ID === message.Sender?.ID);
      if (animate && !this.seenMessageIds.has(message.ID)) {
        item.addStyleClass("rsNew");
        window.setTimeout(() => item.removeStyleClass("rsNew"), NEW_MESSAGE_ANIMATION_MS);
      }
      this.seenMessageIds.add(message.ID);
    }
    scrollToEnd() {
      const scroller = this.controller.byId("messageScroll");
      const dom = scroller.getDomRef();
      if (dom) {
        scroller.scrollTo(0, dom.scrollHeight, 0);
      }
    }
    getList() {
      return this.controller.byId("messageList");
    }
    getBinding() {
      return this.getList().getBinding("items");
    }
    isNearBottom() {
      const dom = this.controller.byId("messageScroll").getDomRef();
      return !dom || dom.scrollHeight - dom.scrollTop - dom.clientHeight < NEAR_BOTTOM_PX;
    }

    /** Só a mensagem afetada relê os campos pedidos; se ela não está na lista carregada, relê a lista. */
    async refreshMessage(messageId, fields = VIEW_ONCE_FIELDS) {
      const context = this.findContext(messageId);
      if (!context) {
        await this.reloadMessages();
        return;
      }
      await context.requestSideEffects(fields, "$auto");
    }
    async refreshEdited(messageId) {
      if (this.findContext(messageId)) {
        await this.refreshMessage(messageId, EDIT_FIELDS).catch(() => undefined);
      }
      this.refreshQuotesOf(messageId);
    }

    /** Mensagem apagada (minha ou recebida): solta o que estava com ela e relê a linha e as citações que a mostram. */
    async applyDeletion(messageId) {
      this.controller.messageActions.forgetMessage(messageId);
      this.controller.playback.releaseMessage(messageId);
      this.controller.media.closeViewerOf(messageId);
      this.controller.pdfViewer.closeOf(messageId);
      this.controller.forward.closeFor(messageId);
      this.controller.info.closeFor(messageId);
      this.controller.reactions.closeFor(messageId);
      this.refreshQuotesOf(messageId, DELETED_QUOTE_PATHS);
      await this.findContext(messageId)?.requestSideEffects(DELETE_PATHS, "$auto").catch(() => undefined);
    }

    /** A citação de outras mensagens (ReplyTo/Text) também muda quando a original é editada ou apagada. */
    refreshQuotesOf(messageId, paths = ["ReplyTo/Text"]) {
      this.getBinding()?.getAllCurrentContexts().filter(context => context.getProperty("ReplyTo/ID") === messageId).forEach(context => void context.requestSideEffects(paths, "$auto").catch(() => undefined));
    }
    findContext(messageId) {
      return this.getBinding()?.getAllCurrentContexts().find(context => context.getProperty("ID") === messageId);
    }
    findItem(messageId) {
      return this.getList().getItems().find(item => item.getBindingContext()?.getProperty("ID") === messageId);
    }

    /** Reação mudou (minha ou de outro): relê a bolha, sincroniza os chips e o diálogo de Informações. Uma releitura por mensagem; evento durante ela pede só mais uma. */
    async refreshReaction(messageId) {
      if (this.reactionsInFlight.has(messageId)) {
        this.reactionsDirty.add(messageId);
        return;
      }
      this.reactionsInFlight.add(messageId);
      try {
        do {
          this.reactionsDirty.delete(messageId);
          await this.reloadReaction(messageId);
        } while (this.reactionsDirty.has(messageId));
      } finally {
        this.reactionsInFlight.delete(messageId);
      }
      this.controller.info.onReactionsChanged(messageId);
    }
    async reloadReaction(messageId) {
      if (!this.findContext(messageId)) {
        return;
      }
      await this.refreshMessage(messageId, REACTION_FIELDS).catch(error => Log.warning("Falha ao reler a reação da mensagem", errorDetail(error)));
      this.refreshChips(messageId);
    }

    /** Os chips de reação seguem a minha reação: sincroniza o estado "pressed" depois que a bolha é relida. */
    refreshChips(messageId) {
      const item = this.findItem(messageId);
      if (item) {
        this.controller.reactions.syncChips(item);
      }
    }

    /** Tique das minhas mensagens: um único side effect no header context da lista, e só se há mensagem minha ainda não lida (o tique nunca volta de Lida). */
    refreshMyReceipts() {
      const binding = this.getBinding();
      const myId = this.controller.getMyId();
      const hasPending = binding?.getAllCurrentContexts().some(context => context.getProperty("Sender/ID") === myId && context.getProperty("ReceiptStatus") !== "Read") ?? false;
      if (!hasPending) {
        return;
      }
      void binding?.getHeaderContext()?.requestSideEffects(RECEIPT_FIELDS, "$auto").catch(error => Log.warning("Falha ao reler os tiques", errorDetail(error)));
      this.controller.info.refreshReceipts();
    }

    /** Recarrega a lista pelo próprio binding ($$ownRequest) para trazer mensagens novas. */
    async reloadMessages() {
      const binding = this.getBinding();
      try {
        if (binding) {
          // "$auto" explícito: sem ele o pedido herda o update group "conversation" (deferred) da página e fica preso
          // até um submitBatch que nunca vem. requestRefresh espera o request e é suportado desde UI5 1.122.
          if (typeof binding.requestRefresh === "function") {
            await binding.requestRefresh("$auto");
          } else {
            binding.refresh("$auto");
          }
        }
      } catch (error) {
        if (isUnauthorized(error)) {
          await this.controller.handleError(error, "messagesError");
        }
      }
    }

    /** Lê UnreadCount do contexto da página; sem contexto (ou falha) assume uma não lida para não perder a marcação. */
    async loadUnread(conversationId) {
      const context = this.controller.byId("messagesPage").getBindingContext();
      let unread = 1;
      try {
        unread = context ? (await context.requestProperty("UnreadCount")) ?? 0 : 1;
      } catch {
        // sem contagem: a próxima mensagem recebida volta a marcar como lida
      }
      if (conversationId === this.conversationId) {
        this.unreadCount = Math.max(this.unreadCount, unread);
        await this.markAsReadIfVisible();
      }
    }

    /** MarkAsRead só quando a conversa aberta tem não lidas e a aba está visível. */
    async markAsReadIfVisible() {
      const id = this.conversationId;
      if (!id || this.unreadCount <= 0 || document.visibilityState !== "visible") {
        return;
      }
      const pending = this.unreadCount;
      this.unreadCount = 0;
      try {
        await this.controller.getChatService().markAsRead(id);
      } catch (error) {
        if (id === this.conversationId) {
          this.unreadCount = pending;
        }
        if (isUnauthorized(error)) {
          await this.controller.handleError(error, "markReadError");
        }
        return;
      }

      // Sucesso: zera o selo e o contador agora; o conversation.read do WS só reforça.
      await this.controller.conversations.refreshNow().catch(() => undefined);
    }
    async loadMembers(conversationId) {
      const binding = this.controller.getODataModel().bindList(`/Conversations(${conversationId})/Members`, undefined, undefined, undefined, {
        $select: "User_ID"
      });
      let memberIds = [];
      try {
        const contexts = await binding.requestContexts(0, MEMBERS_LIMIT);
        memberIds = contexts.map(context => context.getProperty("User_ID"));
      } catch {
        memberIds = [];
      } finally {
        binding.destroy();
      }
      if (conversationId === this.conversationId) {
        this.memberIds = memberIds;
        void this.updateSubtitle();
      }
    }
    async updateSubtitle() {
      const id = this.conversationId;
      if (!id) {
        return;
      }
      const presence = this.controller.getPresence();
      const activities = presence.getActivities(id);
      const dominant = formatter.dominantActivity(activities);
      const ui = this.controller.getUiModel();
      if (dominant) {
        const userIds = Object.keys(activities).filter(userId => activities[userId] === dominant);
        const label = await this.activityLabel(dominant, userIds);
        if (id === this.conversationId) {
          ui.setProperty("/typingLabel", label);
          ui.setProperty("/isTyping", true);
        }
        return;
      }
      const status = this.statusLine();
      ui.setProperty("/isTyping", false);
      ui.setProperty("/subtitleOnline", status.online);
      ui.setProperty("/subtitle", status.text);
    }

    /** Direct: online ou visto por último da outra pessoa. Grupo e canal: nº de membros e quantos estão online. */
    statusLine() {
      const presence = this.controller.getPresence();
      if (formatter.isDirect(this.kind) && this.peerId) {
        const isOnline = presence.isOnline(this.peerId);
        return {
          text: formatter.directStatus(isOnline, presence.getLastSeen(this.peerId) ?? null),
          online: isOnline
        };
      }
      if (this.memberCount === null) {
        return {
          text: "",
          online: false
        };
      }
      const myId = this.controller.getMyId();
      const online = this.memberIds.filter(userId => userId !== myId && presence.isOnline(userId)).length;
      return {
        text: formatter.memberSummary(this.memberCount, online),
        online: online > 0
      };
    }

    /** Kind, par do Direct e nº de membros vêm da própria página da conversa (sem request extra). */
    async loadHeader(conversationId) {
      const context = this.controller.byId("messagesPage").getBindingContext();
      if (!context) {
        return;
      }
      try {
        const [kind, peerId, memberCount] = await context.requestProperty(["Kind", "DirectPeer_ID", "MemberCount"]);
        if (conversationId === this.conversationId) {
          this.kind = kind;
          this.peerId = peerId;
          this.memberCount = memberCount;
          void this.loadPeerLastSeen(conversationId);
          void this.updateSubtitle();
        }
      } catch (error) {
        if (isUnauthorized(error)) {
          await this.controller.handleError(error, "conversationsError");
        }
      }
    }

    /** "Visto por último" do Direct vem de /People; o presence.changed mantém o valor atualizado depois. */
    async loadPeerLastSeen(conversationId) {
      const peerId = this.peerId;
      if (!peerId || !formatter.isDirect(this.kind)) {
        return;
      }
      const binding = this.controller.getODataModel().bindContext(`/People(${peerId})`, undefined, {
        $select: "LastSeenAt"
      });
      try {
        const person = await binding.requestObject();
        this.controller.getPresence().rememberLastSeen(peerId, person?.LastSeenAt);
      } catch (error) {
        if (isUnauthorized(error)) {
          await this.controller.handleError(error, "conversationsError");
        }
      } finally {
        binding.destroy();
      }
      if (conversationId === this.conversationId) {
        void this.updateSubtitle();
      }
    }

    /** Chaves por atividade no formato <atividade>One, <atividade>Two e <atividade>Many. */
    async activityLabel(activity, userIds) {
      if (userIds.length > 2) {
        return this.controller.getText(`${activity}Many`);
      }
      const names = await Promise.all(userIds.map(userId => this.resolveName(userId)));
      const size = names.length === 1 ? "One" : "Two";
      return this.controller.getText(`${activity}${size}`, names);
    }
    async resolveName(userId) {
      const cached = this.names.get(userId);
      if (cached) {
        return cached;
      }
      const binding = this.controller.getODataModel().bindContext(`/People(${userId})`, undefined, {
        $select: "DisplayName"
      });
      try {
        const person = await binding.requestObject();
        const name = person?.DisplayName ?? this.controller.getText("someone");
        this.names.set(userId, name);
        return name;
      } catch {
        return this.controller.getText("someone");
      } finally {
        binding.destroy();
      }
    }
  }
  MessagesSection.VIEW_ONCE_FIELDS = VIEW_ONCE_FIELDS;
  MessagesSection.LINK_PREVIEW_FIELDS = LINK_PREVIEW_FIELDS;
  MessagesSection.EDIT_FIELDS = EDIT_FIELDS;
  MessagesSection.PIN_FIELDS = PIN_FIELDS;
  MessagesSection.REACTION_FIELDS = REACTION_FIELDS;
  return MessagesSection;
});
//# sourceMappingURL=MessagesSection-dbg.js.map
