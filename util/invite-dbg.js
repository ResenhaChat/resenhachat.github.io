sap.ui.define([], function () {
  "use strict";

  const PENDING_INVITE_KEY = "resenha.pendingInvite";
  const INVITE_HASH = /^#\/join\/([^/?]+)/;

  /**
   * A hash pode trazer o token codificado; tokens inválidos não impedem o redirect.
   * @param token Segmento do token na URL.
   * @returns O token decodificado, ou o original se a codificação for inválida.
   */
  function decodeInviteToken(token) {
    try {
      return decodeURIComponent(token);
    } catch {
      return token;
    }
  }

  /* eslint-disable fiori-custom/sap-no-sessionstorage -- o token precisa sobreviver ao redirect para login */
  /**
   * Chamado antes do redirect para login: guarda o token da URL para voltar ao convite depois de entrar.
   * @param hash Hash atual da aplicação.
   */
  function rememberPendingInvite(hash = window.location.hash) {
    const match = INVITE_HASH.exec(hash);
    if (match) {
      sessionStorage.setItem(PENDING_INVITE_KEY, decodeInviteToken(match[1]));
    }
  }

  /**
   * Consome o token pendente uma única vez.
   * @returns O token guardado ou null.
   */
  function takePendingInvite() {
    const token = sessionStorage.getItem(PENDING_INVITE_KEY);
    if (token) {
      sessionStorage.removeItem(PENDING_INVITE_KEY);
    }
    return token;
  }
  /* eslint-enable fiori-custom/sap-no-sessionstorage */
  var __exports = {
    __esModule: true
  };
  __exports.decodeInviteToken = decodeInviteToken;
  __exports.rememberPendingInvite = rememberPendingInvite;
  __exports.takePendingInvite = takePendingInvite;
  return __exports;
});
//# sourceMappingURL=invite-dbg.js.map
