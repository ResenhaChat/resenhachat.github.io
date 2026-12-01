/** Espelha resenhachat/srv/realtime/events.ts (contrato com o CAP). */

export interface PresenceSnapshotPayload {
    OnlineUserIds: string[];
}

export interface PresenceChangedPayload {
    UserId: string;
    IsOnline: boolean;
    LastSeenAt: string | null;
}

export interface MessageCreatedPayload {
    ConversationId: string;
    MessageId: string;
    /** Null em mensagem do sistema (Kind = System). */
    SenderId: string | null;
}

export interface ConversationReadPayload {
    ConversationId: string;
    UserId: string;
    LastReadAt: string;
}

export interface ConversationChangedPayload {
    ConversationId: string;
}

/** Eu saí ou fui removido: só quem saiu recebe (quem ficou recebe members.changed). */
export interface ConversationLeftPayload {
    ConversationId: string;
    Reason: "left" | "removed";
}

/** Mensagem de visualização única aberta por alguém: só o remetente recebe. */
export interface MessageViewedPayload {
    ConversationId: string;
    MessageId: string;
    UserId: string;
}

/** Mensagem editada (texto ou legenda): todos os membros releem a bolha e as citações que a mostram. */
export interface MessageUpdatedPayload {
    ConversationId: string;
    MessageId: string;
}

/** Mensagem apagada para todos: todos os membros releem a bolha e as citações que a mostram. */
export interface MessageDeletedPayload {
    ConversationId: string;
    MessageId: string;
}

/** Mensagem recebeu ou trocou uma reação: quem tem a bolha aberta relê MyReaction e ReactionCounts dela. */
export interface MessageReactedPayload {
    ConversationId: string;
    MessageId: string;
}

/** Mensagem fixada ou desafixada: a faixa de fixadas e a linha da mensagem releem PinnedAt e CanPin. */
export interface MessagePinnedPayload {
    ConversationId: string;
    MessageId: string;
    Pinned: boolean;
}

/** Destinatários receberam mensagens até LastDeliveredAt: chega só aos remetentes cujos tiques mudam (UserIds = quem recebeu). */
export interface ConversationDeliveredPayload {
    ConversationId: string;
    UserIds: string[];
    LastDeliveredAt: string;
}

/** Atividade de quem escreve: digitando, gravando áudio ou enviando mídia. */
export type ChatActivity = "typing" | "recording" | "uploading";

export interface TypingPayload {
    ConversationId: string;
    UserId: string;
    /** Ausente em servidor antigo: o front trata como "typing". */
    Activity?: ChatActivity;
}

/** Perfil ou foto de alguém mudou: quem mostra pessoas relê só o que exibe. */
export interface UserUpdatedPayload {
    UserId: string;
}

export type EmptyPayload = Record<string, never>;

/** servidor -> cliente */
export interface ServerEventMap {
    "presence.snapshot": PresenceSnapshotPayload;
    "presence.changed": PresenceChangedPayload;
    "message.created": MessageCreatedPayload;
    "message.viewed": MessageViewedPayload;
    "message.updated": MessageUpdatedPayload;
    "message.deleted": MessageDeletedPayload;
    "message.reacted": MessageReactedPayload;
    "message.pinned": MessagePinnedPayload;
    "conversation.read": ConversationReadPayload;
    "conversation.delivered": ConversationDeliveredPayload;
    "conversation.created": ConversationChangedPayload;
    "conversation.updated": ConversationChangedPayload;
    "conversation.left": ConversationLeftPayload;
    "members.changed": ConversationChangedPayload;
    "typing": TypingPayload;
    "user.updated": UserUpdatedPayload;
    "ping": EmptyPayload;
    "pong": EmptyPayload;
}

/** Eventos locais emitidos pelo próprio RealtimeService. */
export interface LocalEventMap {
    "reconnected": EmptyPayload;
}

export type RealtimeEventMap = ServerEventMap & LocalEventMap;

export type RealtimeEventType = keyof RealtimeEventMap;

/** cliente -> servidor */
export interface ClientEventMap {
    "typing": { ConversationId: string; Activity?: ChatActivity };
    "ping": EmptyPayload;
    "pong": EmptyPayload;
}

export interface Envelope<Type extends string, Payload> {
    type: Type;
    payload: Payload;
}

export const SERVER_EVENT_TYPES: ReadonlyArray<keyof ServerEventMap> = [
    "presence.snapshot",
    "presence.changed",
    "message.created",
    "message.viewed",
    "message.updated",
    "message.deleted",
    "message.reacted",
    "message.pinned",
    "conversation.read",
    "conversation.delivered",
    "conversation.created",
    "conversation.updated",
    "conversation.left",
    "members.changed",
    "typing",
    "user.updated",
    "ping",
    "pong"
];

export function isServerEventType(value: unknown): value is keyof ServerEventMap {
    return typeof value === "string" && (SERVER_EVENT_TYPES as readonly string[]).includes(value);
}
