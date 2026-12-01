sap.ui.define(["sap/ui/core/Fragment", "sap/base/i18n/Localization", "sap/ui/model/json/JSONModel", "sap/m/ToggleButton", "sap/m/SegmentedButtonItem", "../../model/formatter", "../../util/emojiData", "../../util/recentEmojis", "../../util/longPress"], function (Fragment, Localization, JSONModel, ToggleButton, SegmentedButtonItem, __formatter, ____util_emojiData, ____util_recentEmojis, ____util_longPress) {
  "use strict";

  function _interopRequireDefault(obj) {
    return obj && obj.__esModule && typeof obj.default !== "undefined" ? obj.default : obj;
  }
  const formatter = _interopRequireDefault(__formatter);
  const EMOJI_CATEGORIES = ____util_emojiData["EMOJI_CATEGORIES"];
  const emojiName = ____util_emojiData["emojiName"];
  const emojisOfCategory = ____util_emojiData["emojisOfCategory"];
  const findEmoji = ____util_emojiData["findEmoji"];
  const searchEmojis = ____util_emojiData["searchEmojis"];
  const loadRecentEmojis = ____util_recentEmojis["loadRecentEmojis"];
  const rememberEmoji = ____util_recentEmojis["rememberEmoji"];
  const attachLongPress = ____util_longPress["attachLongPress"];
  const RECENT_KEY = "recent";
  const DEFAULT_CATEGORY = "smileys";
  const SEARCH_DEBOUNCE_MS = 150;
  const QUICK_REACTIONS = [{
    char: "👍",
    labelKey: "reactLike"
  }, {
    char: "❤️",
    labelKey: "reactLove"
  }, {
    char: "😂",
    labelKey: "reactLaugh"
  }, {
    char: "😮",
    labelKey: "reactWow"
  }, {
    char: "😢",
    labelKey: "reactSad"
  }, {
    char: "🙏",
    labelKey: "reactThanks"
  }];
  /**
   * Reações da mensagem: barra rápida (6 emojis + "+"), seletor completo com busca e categorias, e os chips abaixo da bolha.
   * Uma reação por pessoa: escolher outro emoji troca, o mesmo remove. Cliques ignorados enquanto há SetReaction em voo na mensagem.
   * O estado da barra e do seletor é só de UI (JSONModel).
   */
  class ReactionsSection {
    formatter = formatter;

    /** Mensagem em que a barra ou o seletor foi aberto. */

    /** Controle que ancorou a barra (botão da bolha ou item do menu): o seletor abre no mesmo lugar. */

    /** Mensagens com SetReaction em voo: cliques nelas são ignorados até a reação ser relida. */
    pending = new Set();
    chipLongPress = new WeakMap();
    constructor(controller) {
      this.controller = controller;
    }
    destroy() {
      window.clearTimeout(this.searchTimer);
      this.bar?.destroy();
      this.picker?.destroy();
    }

    /** Botão de reagir da bolha (desktop): abre a barra presa à mensagem do próprio botão. */
    onOpenBar = event => {
      const button = event.getSource();
      void this.openBar(button, button.getBindingContext());
    };

    /** Item "Reagir" do menu da mensagem (celular e toque longo). */
    openFromMenu(anchor, message) {
      void this.openBar(anchor, message);
    }

    /** Mensagem apagada com a barra ou o seletor abertos: os dois fecham. */
    closeFor(messageId) {
      if (this.target?.getProperty("ID") === messageId) {
        this.bar?.close();
        this.picker?.close();
      }
    }
    onQuickPick = event => {
      this.bar?.close();
      void this.react(this.target, event.getSource().getText());
    };
    onMore = () => {
      this.bar?.close();
      void this.openPicker();
    };

    /** O valor é gravado cru (permite espaço no meio do termo); o trim e a busca rodam com debounce. */
    onSearch = event => {
      this.getPickerState().setProperty("/term", event.getSource().getValue());
      window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => this.refreshPickerItems(), SEARCH_DEBOUNCE_MS);
    };
    onCategory = event => {
      this.getPickerState().setProperty("/category", event.getSource().getSelectedKey());
      this.refreshPickerItems();
    };
    onPickEmoji = event => {
      this.picker?.close();
      void this.react(this.target, event.getSource().getText());
    };

    /** Cria o chip de uma reação (factory do items de ReactionCounts); a minha reação vem do contexto pai, a mensagem. */
    createChip = (id, context) => {
      const message = context.getBinding().getContext();
      const chip = new ToggleButton(id, {
        text: "{Emoji} {Count}",
        type: "Transparent",
        press: this.onChipPress
      });
      chip.addStyleClass("rsChip");
      this.applyChipState(chip, context.getProperty("Emoji"), context.getProperty("Count"), message.getProperty("MyReaction"));
      this.chipLongPress.set(chip, attachLongPress(chip, () => this.openChipInfo(chip)));
      chip.attachBrowserEvent("contextmenu", browserEvent => this.onChipContextMenu(browserEvent, chip));
      return chip;
    };

    /** Após relida a bolha: chip da minha reação pressionado, os outros não, e o nome acessível atualizado. */
    syncChips(item) {
      const mine = item.getBindingContext()?.getProperty("MyReaction") ?? null;
      item.findAggregatedObjects(true, control => control instanceof ToggleButton).forEach(control => this.syncChip(control, mine));
    }
    syncChip(chip, mine) {
      const context = chip.getBindingContext();
      this.applyChipState(chip, context?.getProperty("Emoji"), context?.getProperty("Count"), mine);
    }
    applyChipState(chip, emoji, count, mine) {
      const isMine = emoji === mine;
      chip.setPressed(isMine);
      chip.setTooltip(this.chipTooltip(emoji, count, isMine));
    }

    /** Nome do emoji, contagem e, se for a minha, "você reagiu" (lido pelo leitor de tela e mostrado no hover). */
    chipTooltip(emoji, count, isMine) {
      const entry = findEmoji(emoji);
      const name = entry ? emojiName(entry, Localization.getLanguage()) : emoji;
      const text = this.controller.getText("reactionChipTooltip", [name, count]);
      return isMine ? `${text} · ${this.controller.getText("reactedByMe")}` : text;
    }

    /** A mensagem é o contexto pai da lista de reações do chip. */
    messageOf(chip) {
      return chip.getBindingContext()?.getBinding().getContext();
    }
    onChipPress = event => {
      const chip = event.getSource();
      if (this.chipLongPress.get(chip)?.consume()) {
        return;
      }
      const emoji = chip.getBindingContext()?.getProperty("Emoji");
      void this.react(this.messageOf(chip), emoji);
    };

    /** Clique direito no chip abre Informações com as reações (o toque longo usa o mesmo caminho). */
    onChipContextMenu(browserEvent, chip) {
      browserEvent.preventDefault();
      this.openChipInfo(chip);
    }
    openChipInfo(chip) {
      const message = this.messageOf(chip);
      if (message) {
        void this.controller.info.open(message, message.getProperty("Sender/ID") === this.controller.getMyId());
      }
    }

    /** Toggle da minha reação: o mesmo emoji remove, outro troca. Clique com reação em voo na mesma mensagem é ignorado. */
    async react(message, emoji) {
      if (!message || !emoji) {
        return;
      }
      const messageId = message.getProperty("ID");
      if (this.pending.has(messageId)) {
        return;
      }
      const mine = message.getProperty("MyReaction");
      this.pending.add(messageId);
      try {
        await this.sendReaction(messageId, mine === emoji ? "" : emoji);
        await this.controller.messages.refreshReaction(messageId);
      } finally {
        this.pending.delete(messageId);
      }
    }

    /** Só grava o emoji recente com sucesso; erro mostra aviso e a bolha é relida de qualquer jeito. */
    async sendReaction(messageId, reaction) {
      try {
        await this.controller.getChatService().setReaction(messageId, reaction);
        if (reaction) {
          rememberEmoji(reaction);
        }
      } catch (error) {
        await this.controller.handleError(error, "reactionError");
      }
    }
    async openBar(anchor, message) {
      this.target = message;
      this.anchor = anchor;
      this.bar ??= await this.loadPopover("ReactionBar", "reaction", {
        quick: []
      });
      this.bar.getModel("reaction").setProperty("/quick", this.quickReactions(message));
      this.bar.openBy(anchor);
    }

    /** Os 6 rápidos marcados conforme a minha reação atual. */
    quickReactions(message) {
      const mine = message.getProperty("MyReaction");
      return QUICK_REACTIONS.map(quick => ({
        char: quick.char,
        label: this.controller.getText(quick.labelKey),
        pressed: quick.char === mine
      }));
    }
    async openPicker() {
      if (!this.picker) {
        this.picker = await this.loadPopover("EmojiPicker", "picker", {
          term: "",
          category: RECENT_KEY,
          categories: [],
          items: []
        });
        this.bindCategories();
      }
      const category = loadRecentEmojis().length ? RECENT_KEY : DEFAULT_CATEGORY;
      this.getPickerState().setProperty("/categories", this.categories());
      this.getPickerState().setProperty("/term", "");
      this.getPickerState().setProperty("/category", category);
      this.getCategoriesControl().setSelectedKey(category);
      this.refreshPickerItems();
      if (this.anchor) {
        this.picker.openBy(this.anchor);
      }
    }
    async loadPopover(name, modelName, state) {
      const view = this.controller.getView();
      const popover = await Fragment.load({
        id: view?.getId(),
        name: `apps.dflc.resenha.view.fragments.${name}`,
        controller: this
      });
      popover.setModel(new JSONModel(state), modelName);
      view?.addDependent(popover);
      return popover;
    }
    getPickerState() {
      return this.picker?.getModel("picker");
    }

    /** Abas de categoria: o template fica no controller (o XML não aceita template com items bindado). */
    bindCategories() {
      this.getCategoriesControl().bindAggregation("items", {
        path: "picker>/categories",
        template: new SegmentedButtonItem({
          key: "{picker>key}",
          text: "{picker>text}",
          tooltip: "{picker>tooltip}"
        })
      });
    }
    getCategoriesControl() {
      return this.controller.getFragmentControl("emojiCategories");
    }
    refreshPickerItems() {
      this.getPickerState().setProperty("/items", this.pickerItems());
    }

    /** Com termo: busca em todas as categorias (sem espaços nas pontas). Sem termo: a categoria escolhida ("Recentes" lê o localStorage). */
    pickerItems() {
      const term = this.getPickerState().getProperty("/term").trim();
      const category = this.getPickerState().getProperty("/category");
      if (term) {
        return searchEmojis(term).map(entry => this.toItem(entry));
      }
      if (category === RECENT_KEY) {
        return loadRecentEmojis().map(char => this.recentItem(char));
      }
      return emojisOfCategory(category).map(entry => this.toItem(entry));
    }
    categories() {
      const recent = this.controller.getText("emojiCatRecent");
      return [{
        key: RECENT_KEY,
        text: "🕘",
        tooltip: recent
      }, ...EMOJI_CATEGORIES.map(category => ({
        key: category.key,
        text: category.glyph,
        tooltip: this.controller.getText(category.labelKey)
      }))];
    }
    toItem(entry) {
      return {
        char: entry.char,
        name: emojiName(entry, Localization.getLanguage())
      };
    }
    recentItem(char) {
      const entry = findEmoji(char);
      return entry ? this.toItem(entry) : {
        char,
        name: char
      };
    }
  }
  return ReactionsSection;
});
//# sourceMappingURL=ReactionsSection-dbg.js.map
