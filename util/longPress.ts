import type Control from "sap/ui/core/Control";

const LONG_PRESS_MS = 500;

export interface LongPress {
    /** Devolve true uma vez se o último toque virou toque longo: o press que o navegador dispara em seguida é ignorado. */
    consume(): boolean;
}

/**
 * Toque longo para controles UI5. O iOS Safari não dispara contextmenu, então o gesto é medido em touchstart.
 * Movimento ou fim antes do tempo cancelam; quando dispara, o press seguinte não deve agir.
 */
export function attachLongPress(control: Control, onLongPress: () => void): LongPress {
    let timer: number | undefined;
    let fired = false;

    const cancel = (): void => {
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
        consume: (): boolean => {
            const wasFired = fired;

            fired = false;

            return wasFired;
        }
    };
}
