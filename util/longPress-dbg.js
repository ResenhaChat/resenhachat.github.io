sap.ui.define([], function () {
  "use strict";

  const LONG_PRESS_MS = 500;
  /**
   * Toque longo para controles UI5. O iOS Safari não dispara contextmenu, então o gesto é medido em touchstart.
   * Movimento ou fim antes do tempo cancelam; quando dispara, o press seguinte não deve agir.
   */
  function attachLongPress(control, onLongPress) {
    let timer;
    let fired = false;
    const cancel = () => {
      window.clearTimeout(timer);
      timer = undefined;
    };
    control.attachBrowserEvent("touchstart", () => {
      fired = false;
      cancel();
      timer = window.setTimeout(() => {
        fired = true;
        onLongPress();
      }, LONG_PRESS_MS);
    });
    control.attachBrowserEvent("touchmove", cancel);
    control.attachBrowserEvent("touchend", cancel);
    control.attachBrowserEvent("touchcancel", cancel);
    return {
      consume: () => {
        const wasFired = fired;
        fired = false;
        return wasFired;
      }
    };
  }
  var __exports = {
    __esModule: true
  };
  __exports.attachLongPress = attachLongPress;
  return __exports;
});
//# sourceMappingURL=longPress-dbg.js.map
