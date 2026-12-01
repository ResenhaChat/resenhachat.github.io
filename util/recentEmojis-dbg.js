sap.ui.define([], function () {
  "use strict";

  /* eslint-disable fiori-custom/sap-no-localstorage -- emojis recentes ficam no navegador (requisito desta fase) */
  const STORAGE_KEY = "resenha.recentEmojis";
  const MAX_RECENT = 18;

  /** Emojis usados por último (mais recente primeiro). Sem armazenamento disponível, a lista fica vazia. */
  function loadRecentEmojis() {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      const parsed = stored ? JSON.parse(stored) : [];
      return Array.isArray(parsed) ? parsed.filter(value => typeof value === "string").slice(0, MAX_RECENT) : [];
    } catch {
      return [];
    }
  }

  /** Coloca o emoji no topo da lista, sem repetir, e grava. Devolve a lista nova. */
  function rememberEmoji(emoji) {
    const recent = [emoji, ...loadRecentEmojis().filter(value => value !== emoji)].slice(0, MAX_RECENT);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(recent));
    } catch {
      // sem gravação (modo privado ou cota cheia): a lista vale só nesta sessão
    }
    return recent;
  }
  var __exports = {
    __esModule: true
  };
  __exports.loadRecentEmojis = loadRecentEmojis;
  __exports.rememberEmoji = rememberEmoji;
  return __exports;
});
//# sourceMappingURL=recentEmojis-dbg.js.map
