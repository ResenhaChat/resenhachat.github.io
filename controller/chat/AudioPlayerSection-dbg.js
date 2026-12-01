sap.ui.define(["sap/ui/model/json/JSONModel", "../../util/errors"], function (JSONModel, ____util_errors) {
  "use strict";

  const isAbortError = ____util_errors["isAbortError"];
  const RATES = [1, 1.5, 2];
  const IDLE_STATE = {
    playing: false,
    loading: false,
    position: 0,
    rate: 1
  };

  /**
   * Player das bolhas de áudio. O Safari/iOS não toca <audio> com src do servidor sem Range (206), então o anexo é baixado
   * uma vez com Bearer (MediaService.fetchBlob) e tocado por object URL. O download começa no primeiro play, seek ou
   * troca de velocidade e pode ser cancelado. Um só áudio toca por vez. O estado de cada bolha vai no JSONModel
   * "playback" (só UI); elemento, URL e download ficam aqui, fora do modelo. Trocar de conversa ou sair libera tudo.
   */
  class AudioPlayerSection {
    model = new JSONModel({
      players: {}
    });
    elements = new Map();
    urls = new Map();
    loads = new Map();
    activeId = "";
    constructor(controller) {
      this.controller = controller;
    }
    init() {
      this.controller.getView()?.setModel(this.model, "playback");
    }
    destroy() {
      this.releaseAll();
    }
    onTogglePlay = event => {
      const row = this.audioRowOf(event.getSource());
      if (!row) {
        return;
      }
      if (this.stateOf(row.ID).playing) {
        this.elements.get(row.ID)?.pause();
        return;
      }
      void this.play(row);
    };

    /** Arrastar a barra: a posição é a porcentagem da duração que vem do servidor (DurationSeconds). */
    onSeek = async event => {
      const row = this.audioRowOf(event.getSource());
      const percent = event.getParameter("value") ?? 0;
      const audio = row ? await this.ensure(row) : null;
      if (!row || !audio) {
        return;
      }
      audio.currentTime = percent / 100 * (row.Attachment.DurationSeconds ?? 0);
      this.sync(row.ID, {
        position: audio.currentTime
      });
    };

    /** Velocidade 1x -> 1.5x -> 2x -> 1x; a bolha ainda não baixada já nasce com a velocidade guardada. */
    onCycleRate = event => {
      const row = this.audioRowOf(event.getSource());
      if (!row) {
        return;
      }
      const index = RATES.indexOf(this.stateOf(row.ID).rate);
      const rate = RATES[(index + 1) % RATES.length];
      this.elements.forEach((audio, id) => {
        if (id === row.ID) {
          audio.playbackRate = rate;
        }
      });
      this.sync(row.ID, {
        rate
      });
    };

    /** Cancela downloads em curso, pausa e solta os áudios e revoga as object URLs (troca de conversa, saída da tela). */
    releaseAll() {
      const ids = new Set([...Array.from(this.loads.keys()), ...Array.from(this.elements.keys()), ...Array.from(this.urls.keys())]);
      ids.forEach(id => this.releaseMessage(id));
      this.activeId = "";
      this.model.setProperty("/players", {});
    }

    /** Mensagem apagada: para e solta só o áudio dela; os demais continuam como estão. */
    releaseMessage(messageId) {
      const audio = this.elements.get(messageId);
      const url = this.urls.get(messageId);
      this.loads.get(messageId)?.abort.abort();
      this.loads.delete(messageId);
      this.elements.delete(messageId);
      this.urls.delete(messageId);
      if (audio) {
        this.detach(audio);
      }
      if (url) {
        URL.revokeObjectURL(url);
      }
      if (this.activeId === messageId) {
        this.activeId = "";
      }
      const players = this.model.getProperty("/players");
      this.model.setProperty("/players", {
        ...players,
        [messageId]: undefined
      });
    }
    async play(row) {
      const audio = await this.ensure(row);
      if (!audio) {
        return;
      }
      if (this.activeId && this.activeId !== row.ID) {
        this.elements.get(this.activeId)?.pause();
      }
      this.activeId = row.ID;
      try {
        await audio.play();
      } catch (error) {
        if (!isAbortError(error)) {
          this.fail(row.ID);
        }
      }
    }

    /** Áudio da bolha: já baixado, em download (compartilha a mesma promise) ou um novo download. Null se foi liberado ou falhou. */
    ensure(row) {
      const loaded = this.elements.get(row.ID);
      if (loaded) {
        return Promise.resolve(loaded);
      }
      const pending = this.loads.get(row.ID);
      if (pending) {
        return pending.audio;
      }
      const abort = new AbortController();
      const audio = this.load(row, abort);
      this.loads.set(row.ID, {
        abort,
        audio
      });
      this.sync(row.ID, {
        loading: true
      });
      return audio;
    }
    async load(row, abort) {
      try {
        const blob = await this.controller.getAppComponent().getMediaService().fetchBlob(row.Attachment.ID, abort.signal);
        return abort.signal.aborted ? null : this.attach(row, blob);
      } catch (error) {
        if (!isAbortError(error)) {
          this.fail(row.ID);
        }
        return null;
      } finally {
        this.finishLoad(row.ID, abort);
      }
    }
    finishLoad(id, abort) {
      if (this.loads.get(id)?.abort !== abort) {
        return;
      }
      this.loads.delete(id);
      this.sync(id, {
        loading: false
      });
    }

    /** Object URL do blob e elemento de áudio, com a velocidade guardada e os eventos que atualizam o modelo. */
    attach(row, blob) {
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.playbackRate = this.stateOf(row.ID).rate;
      audio.addEventListener("play", () => this.sync(row.ID, {
        playing: true
      }));
      audio.addEventListener("pause", () => this.sync(row.ID, {
        playing: false,
        position: audio.currentTime
      }));
      audio.addEventListener("timeupdate", () => this.sync(row.ID, {
        position: audio.currentTime
      }));
      audio.addEventListener("ended", () => this.sync(row.ID, {
        playing: false,
        position: 0
      }));
      audio.addEventListener("error", () => this.fail(row.ID));
      this.urls.set(row.ID, url);
      this.elements.set(row.ID, audio);
      return audio;
    }

    /** Erro de download ou de reprodução: avisa e volta a bolha ao estado parado; bolha já liberada não avisa. */
    fail(id) {
      if (!this.isTracked(id)) {
        return;
      }
      this.controller.showToast("audioPlayError");
      this.sync(id, {
        playing: false,
        loading: false
      });
    }

    /** Troca o mapa inteiro (nova referência) para os formatters da lista reavaliarem; ignora bolhas já liberadas. */
    sync(id, patch) {
      if (!this.isTracked(id)) {
        return;
      }
      const players = this.model.getProperty("/players");
      this.model.setProperty("/players", {
        ...players,
        [id]: {
          ...this.stateOf(id),
          ...patch
        }
      });
    }
    isTracked(id) {
      return this.elements.has(id) || this.loads.has(id);
    }
    stateOf(id) {
      return this.model.getProperty("/players")[id] ?? IDLE_STATE;
    }
    detach(audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }

    /** Linha da bolha só quando há anexo de áudio não único (a visualização única tem a própria pílula). */
    audioRowOf(control) {
      const row = control.getBindingContext()?.getObject();
      if (!row?.ID || !row.Attachment || row.IsViewOnce) {
        return undefined;
      }
      return {
        ID: row.ID,
        Attachment: row.Attachment
      };
    }
  }
  return AudioPlayerSection;
});
//# sourceMappingURL=AudioPlayerSection-dbg.js.map
