sap.ui.define([], function () {
  "use strict";

  const URL_IN_TEXT_PATTERN = /https?:\/\/[^\s<>"']+/i;
  const TRAILING_PUNCTUATION_PATTERN = /[.,;:!?)\]}]+$/;

  /** Primeira URL http(s) do texto, sem pontuação final; undefined quando não há. Espelha LinkUrl.firstIn do servidor. */
  function firstUrl(text) {
    const match = URL_IN_TEXT_PATTERN.exec(text ?? "");
    return match?.[0].replace(TRAILING_PUNCTUATION_PATTERN, "") || undefined;
  }
  var __exports = {
    __esModule: true
  };
  __exports.firstUrl = firstUrl;
  return __exports;
});
//# sourceMappingURL=linkUrl-dbg.js.map
