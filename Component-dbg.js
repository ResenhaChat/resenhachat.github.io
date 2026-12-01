sap.ui.define(["sap/ui/core/UIComponent", "sap/ui/model/json/JSONModel", "sap/ui/model/odata/v4/ODataModel", "sap/ui/Device", "./auth/AuthService", "./auth/RuntimeConfig", "./service/ChatService", "./service/MediaService", "./service/PushService", "./service/RealtimeService", "./model/PresenceModel", "./model/formatter", "./util/ThemeManager", "./util/pwa", "./util/notifications", "./util/push", "./util/invite"], function (UIComponent, JSONModel, ODataModel, Device, __AuthService, ___auth_RuntimeConfig, __ChatService, __MediaService, __PushService, __RealtimeService, __PresenceModel, ___model_formatter, __ThemeManager, ___util_pwa, ___util_notifications, ___util_push, ___util_invite) {
  "use strict";

  function _interopRequireDefault(obj) {
    return obj && obj.__esModule && typeof obj.default !== "undefined" ? obj.default : obj;
  }
  const AuthService = _interopRequireDefault(__AuthService);
  const getRuntimeConfig = ___auth_RuntimeConfig["getRuntimeConfig"];
  const loadRuntimeConfig = ___auth_RuntimeConfig["loadRuntimeConfig"];
  const ChatService = _interopRequireDefault(__ChatService);
  const MediaService = _interopRequireDefault(__MediaService);
  const PushService = _interopRequireDefault(__PushService);
  const RealtimeService = _interopRequireDefault(__RealtimeService);
  const PresenceModel = _interopRequireDefault(__PresenceModel);
  const setFormatterTextProvider = ___model_formatter["setFormatterTextProvider"];
  const ThemeManager = _interopRequireDefault(__ThemeManager);
  const createPwaModel = ___util_pwa["createPwaModel"];
  const createNotificationsModel = ___util_notifications["createNotificationsModel"];
  const listenOpenConversation = ___util_push["listenOpenConversation"];
  const registerServiceWorker = ___util_push["registerServiceWorker"];
  const rememberPendingInvite = ___util_invite["rememberPendingInvite"];
  /** Cartão de prévia do composer: estado de UI da URL do rascunho (a prévia vem da função PreviewLink). */
  /** Alvo de um pulo pedido antes da conversa abrir (busca global). */
  const LOGIN_HASH = "/login";
  const CONVERSATION_HASH = /^#\/c\/[^/?]+/;

  /**
   * @namespace apps.dflc.resenha
   */
  const Component = UIComponent.extend("apps.dflc.resenha.Component", {
    constructor: function constructor() {
      UIComponent.prototype.constructor.apply(this, arguments);
      this.lastAccessToken = "";
    },
    metadata: {
      manifest: "json",
      interfaces: ["sap.ui.core.IAsyncContentCreation"]
    },
    init: function _init() {
      UIComponent.prototype.init.call(this);
      ThemeManager.init();
      setFormatterTextProvider((key, parameters) => this.getBundle().getText(key, parameters) ?? key);
      void this.start();
    },
    getAuth: function _getAuth() {
      return AuthService.getInstance();
    },
    getChatService: function _getChatService() {
      if (!this.chatService) {
        throw new Error("Chat service is not available before login");
      }
      return this.chatService;
    },
    getMediaService: function _getMediaService() {
      if (!this.mediaService) {
        throw new Error("Media service is not available before login");
      }
      return this.mediaService;
    },
    getPushService: function _getPushService() {
      if (!this.pushService) {
        throw new Error("Push service is not available before login");
      }
      return this.pushService;
    },
    getRealtime: function _getRealtime() {
      if (!this.realtime) {
        throw new Error("Realtime service is not available before login");
      }
      return this.realtime;
    },
    getPresence: function _getPresence() {
      return this.getModel("presence");
    },
    getBundle: function _getBundle() {
      return this.getModel("i18n").getResourceBundle();
    },
    isSessionStarted: function _isSessionStarted() {
      return !!this.chatModel;
    },
    destroy: function _destroy() {
      this.realtime?.stop();
      this.stopOpenConversation?.();
      UIComponent.prototype.destroy.call(this);
    },
    start: async function _start() {
      await loadRuntimeConfig();
      this.setModel(new JSONModel(Device), "device");
      this.setModel(new JSONModel({
        user: {},
        mediaToken: ""
      }), "session");
      this.setModel(new PresenceModel(), "presence");
      this.setModel(this.createUiModel(), "ui");
      this.setModel(createPwaModel(), "pwa");
      this.setModel(createNotificationsModel(), "notifications");
      const auth = this.getAuth();
      if (auth.hasSession() && (await auth.ensureFreshSession())) {
        this.startSession(auth.getSession());
      }
      auth.onChange(session => this.onAuthChanged(session));
      if (!this.isSessionStarted() && window.location.hash !== `#${LOGIN_HASH}`) {
        rememberPendingInvite(window.location.hash);
        window.location.replace(`#${LOGIN_HASH}`);
      }
      if (this.isSessionStarted() && !Device.system.desktop && CONVERSATION_HASH.test(window.location.hash)) {
        // No celular, a entrada atual vira a lista e a conversa vira uma nova entrada, então o voltar do sistema cai na lista.
        // O roteador inicializa já no hash da conversa, sem renderizar a lista no meio.
        const conversationHash = window.location.hash;
        window.history.replaceState(window.history.state, "", "#/");
        window.history.pushState(null, "", conversationHash);
      }
      this.getRouter().initialize();
      this.stopOpenConversation = listenOpenConversation(conversationId => this.getRouter().navTo("conversation", {
        id: conversationId
      }));
    },
    createUiModel: function _createUiModel() {
      const state = {
        mobileView: "list",
        darkMode: ThemeManager.isDark(),
        conversationId: "",
        draft: "",
        drafts: {},
        sending: false,
        subtitle: "",
        subtitleOnline: false,
        typingLabel: "",
        isTyping: false,
        detailsOpen: false,
        showArchived: false,
        detailsDirty: false,
        dragging: false,
        reply: null,
        editing: null,
        recorder: {
          active: false,
          starting: false,
          live: false,
          uploading: false,
          progress: 0,
          seconds: 0,
          viewOnce: false
        },
        search: {
          open: false,
          term: ""
        },
        globalSearch: {
          term: ""
        },
        mentionAllVisible: false,
        showScrollEnd: false,
        jumpTarget: null,
        pinned: {
          index: 0,
          total: 0,
          label: ""
        },
        linkPreview: {
          visible: false,
          loading: false,
          url: "",
          id: "",
          title: "",
          description: "",
          site: "",
          hasImage: false
        },
        linkPreviewDismissed: {},
        login: {
          mode: "login",
          login: "",
          password: "",
          email: "",
          username: "",
          displayName: "",
          error: ""
        }
      };
      const model = new JSONModel(state);
      ThemeManager.onChange(dark => model.setProperty("/darkMode", dark));
      return model;
    },
    onAuthChanged: function _onAuthChanged(session) {
      if (!session) {
        this.realtime?.stop();
        if (this.chatModel) {
          window.location.hash = LOGIN_HASH;
          // recarrega para descartar modelos, WebSocket e estados da sessao encerrada
          // eslint-disable-next-line fiori-custom/sap-no-location-reload
          window.location.reload();
        }
        return;
      }
      if (!this.chatModel) {
        this.startSession(session);
        return;
      }
      this.chatModel.changeHttpHeaders({
        Authorization: `Bearer ${session.AccessToken}`
      });
      this.syncMediaToken(session);
      if (session.AccessToken !== this.lastAccessToken) {
        this.lastAccessToken = session.AccessToken;
        this.realtime?.renew();
      }
    },
    startSession: function _startSession(session) {
      if (!session || this.chatModel) {
        return;
      }
      const userId = session.User.ID;
      this.getModel("session").setProperty("/user", {
        ID: userId
      });
      this.syncMediaToken(session);
      this.getPresence().setSelf(userId);
      this.lastAccessToken = session.AccessToken;
      this.chatModel = new ODataModel({
        serviceUrl: getRuntimeConfig().chatService,
        httpHeaders: {
          Authorization: `Bearer ${session.AccessToken}`
        },
        operationMode: "Server",
        autoExpandSelect: true,
        earlyRequests: true
      });
      this.setModel(this.chatModel);
      this.chatService = new ChatService(this.chatModel);
      this.mediaService = new MediaService(this.chatService, this.getAuth());
      this.pushService = new PushService(this.chatModel);
      this.startRealtime();
      void registerServiceWorker();
      void this.pushService.sync().catch(() => false);
    },
    /** Token de mídia no modelo session (/mediaToken) para os formatters montarem as URLs de avatar e anexo. */syncMediaToken: function _syncMediaToken(session) {
      this.getModel("session").setProperty("/mediaToken", session.MediaToken ?? "");
    },
    startRealtime: function _startRealtime() {
      const realtime = new RealtimeService(forceRefresh => this.buildWsUrl(forceRefresh));
      const presence = this.getPresence();
      realtime.on("presence.snapshot", payload => presence.setSnapshot(payload.OnlineUserIds ?? []));
      realtime.on("presence.changed", payload => presence.setUserOnline(payload.UserId, payload.IsOnline, payload.LastSeenAt));
      realtime.on("typing", payload => presence.markActivity(payload.ConversationId, payload.UserId, payload.Activity ?? "typing"));
      this.realtime = realtime;
      realtime.start();
    },
    buildWsUrl: async function _buildWsUrl(forceRefresh) {
      const auth = this.getAuth();
      const hasSession = forceRefresh ? await auth.handleUnauthorized() : await auth.ensureFreshSession();
      if (!hasSession) {
        return null;
      }
      const {
        wsUrl
      } = getRuntimeConfig();
      const separator = wsUrl.includes("?") ? "&" : "?";
      return `${wsUrl}${separator}token=${encodeURIComponent(auth.getAccessToken() ?? "")}`;
    }
  });
  return Component;
});
//# sourceMappingURL=Component-dbg.js.map
