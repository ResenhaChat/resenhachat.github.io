sap.ui.define([], function () {
  "use strict";

  /** Espelha resenhachat/srv/realtime/events.ts (contrato com o CAP). */

  /** Eu saí ou fui removido: só quem saiu recebe (quem ficou recebe members.changed). */

  /** Mensagem de visualização única aberta por alguém: só o remetente recebe. */

  /** Mensagem editada (texto ou legenda): todos os membros releem a bolha e as citações que a mostram. */

  /** Mensagem apagada para todos: todos os membros releem a bolha e as citações que a mostram. */

  /** Mensagem recebeu ou trocou uma reação: quem tem a bolha aberta relê MyReaction e ReactionCounts dela. */

  /** Mensagem fixada ou desafixada: a faixa de fixadas e a linha da mensagem releem PinnedAt e CanPin. */

  /** Destinatários receberam mensagens até LastDeliveredAt: chega só aos remetentes cujos tiques mudam (UserIds = quem recebeu). */

  /** Atividade de quem escreve: digitando, gravando áudio ou enviando mídia. */

  /** Perfil ou foto de alguém mudou: quem mostra pessoas relê só o que exibe. */

  /** servidor -> cliente */

  /** Eventos locais emitidos pelo próprio RealtimeService. */

  /** cliente -> servidor */

  const SERVER_EVENT_TYPES = ["presence.snapshot", "presence.changed", "message.created", "message.viewed", "message.updated", "message.deleted", "message.reacted", "message.pinned", "conversation.read", "conversation.delivered", "conversation.created", "conversation.updated", "conversation.left", "members.changed", "typing", "user.updated", "ping", "pong"];
  function isServerEventType(value) {
    return typeof value === "string" && SERVER_EVENT_TYPES.includes(value);
  }
  var __exports = {
    __esModule: true
  };
  __exports.SERVER_EVENT_TYPES = SERVER_EVENT_TYPES;
  __exports.isServerEventType = isServerEventType;
  return __exports;
});
//# sourceMappingURL=RealtimeEvents-dbg.js.map
