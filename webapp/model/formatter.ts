import DateFormat from "sap/ui/core/format/DateFormat";
import { getRuntimeConfig } from "../auth/RuntimeConfig";
import { MESSAGE_SEARCH_MIN_LENGTH } from "../util/messageSearch";
import type { ChatActivity } from "../service/RealtimeEvents";
import type { EditingState } from "../Component";

type DateLike = string | Date | null | undefined;
type TextProvider = (key: string, parameters?: unknown[]) => string;
type AvatarSet = "People" | "Me" | "Conversations" | "PublicChannels";
type AttachmentPart = "Thumbnail" | "Content";
type ActivityMap = Record<string, Record<string, ChatActivity>> | undefined;

const ACCENT_COUNT = 10;
const GENERAL_KINDS = ["General", "Group", "Channel"];
const MAX_BADGE = 99;
const KB = 1024;
const MB = KB * KB;
const SECONDS_PER_MINUTE = 60;
const MEDIA_MAX_WIDTH = 280;
const MEDIA_MAX_HEIGHT = 360;
const MEDIA_FALLBACK = { width: 280, height: 210 };
const FILE_ICON_RULES: [RegExp, string][] = [
    [/^video\//, "sap-icon://video"],
    [/^image\//, "sap-icon://attachment-photo"],
    [/pdf/, "sap-icon://pdf-attachment"],
    [/zip|rar|7z|tar|gzip/, "sap-icon://attachment-zip-file"],
    [/sheet|excel|csv/, "sap-icon://excel-attachment"],
    [/presentation|powerpoint/, "sap-icon://ppt-attachment"],
    [/word|opendocument\.text/, "sap-icon://doc-attachment"],
    [/^text\//, "sap-icon://document-text"]
];
const DEFAULT_FILE_ICON = "sap-icon://document";
/** Quando há mais de uma atividade na conversa, gravar e enviar mídia aparecem antes de digitar. */
const ACTIVITY_PRIORITY: ChatActivity[] = ["recording", "uploading", "typing"];
const ACTIVITY_ICONS: Partial<Record<ChatActivity, string>> = { recording: "sap-icon://microphone", uploading: "sap-icon://upload" };
const VIEW_ONCE_ICONS: Record<string, string> = {
    Image: "sap-icon://attachment-photo",
    Video: "sap-icon://video",
    Audio: "sap-icon://microphone"
};
const REPLY_MEDIA_LABELS: Record<string, { icon: string; key: string }> = {
    Image: { icon: "📷", key: "mediaKindPhoto" },
    Video: { icon: "🎥", key: "mediaKindVideo" },
    Audio: { icon: "🎤", key: "mediaKindAudio" },
    File: { icon: "📎", key: "file" }
};
const VIEW_ONCE_KIND_KEYS: Record<string, string> = { Image: "mediaKindPhoto", Video: "mediaKindVideo", Audio: "mediaKindAudio" };
const INVITE_STATUS_KEYS: Record<string, string> = {
    Loading: "inviteStatusLoading",
    Active: "inviteStatusActive",
    AlreadyMember: "inviteStatusAlreadyMember",
    Invalid: "inviteStatusInvalid",
    Expired: "inviteStatusExpired",
    Revoked: "inviteStatusRevoked",
    Exhausted: "inviteStatusExhausted"
};
const RECEIPT_KEYS: Record<string, string> = { Sent: "tickSent", Delivered: "tickDelivered", Read: "tickRead" };
const HTML_ESCAPES: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
};

/** Estado de reprodução de uma bolha de áudio (JSONModel "playback", só UI). */
export interface AudioPlayerState {
    playing: boolean;
    loading: boolean;
    position: number;
    rate: number;
}

type PlayerMap = Record<string, AudioPlayerState | undefined> | undefined;

const IDLE_PLAYER: AudioPlayerState = { playing: false, loading: false, position: 0, rate: 1 };

let getText: TextProvider = (key) => key;

/** O Component informa de onde vêm os textos i18n usados pelos formatters. */
export function setFormatterTextProvider(provider: TextProvider): void {
    getText = provider;
}

function toDate(value: DateLike): Date | null {
    if (!value) {
        return null;
    }

    const date = value instanceof Date ? value : new Date(value);

    return Number.isNaN(date.getTime()) ? null : date;
}

function startOfDay(date: Date): number {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function daysAgo(date: Date): number {
    return Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
}

function accentNumber(id: string | null | undefined): number {
    let hash = 2166136261;

    for (const char of id ?? "") {
        hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
    }

    return ((hash >>> 8) % ACCENT_COUNT) + 1;
}

/** URL de leitura de mídia com o token na query `mt`; sem token não há URL (o avatar cai nas iniciais). */
function mediaUrl(resource: string, mediaToken: string | null | undefined, version?: number): string | undefined {
    if (!mediaToken) {
        return undefined;
    }

    const versionQuery = version === undefined ? "" : `v=${version}&`;

    return `${getRuntimeConfig().chatService}${resource}?${versionQuery}mt=${encodeURIComponent(mediaToken)}`;
}

/** photo: AvatarMimeType (ou DirectPeerHasAvatar) — null/vazio = sem foto. */
function avatarUrl(
    set: AvatarSet,
    id: string | null | undefined,
    photo: string | boolean | null | undefined,
    version: number | null | undefined,
    mediaToken: string | null | undefined
): string | undefined {
    if (!id || !photo) {
        return undefined;
    }

    return mediaUrl(`${set}(${id})/Avatar`, mediaToken, version ?? 0);
}

function attachmentUrl(id: string | null | undefined, part: AttachmentPart, mediaToken: string | null | undefined): string | undefined {
    return id ? mediaUrl(`Attachments(${id})/${part}`, mediaToken) : undefined;
}

/** Caixa da mídia no balão: proporção original limitada a 280 x 360 px, sem ampliar. */
function mediaBox(width: number | null | undefined, height: number | null | undefined): { width: number; height: number } {
    if (!width || !height) {
        return MEDIA_FALLBACK;
    }

    const scale = Math.min(1, MEDIA_MAX_WIDTH / width, MEDIA_MAX_HEIGHT / height);

    return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

function hostOf(url: string | null | undefined): string {
    try {
        return new URL(url ?? "").hostname;
    } catch {
        return "";
    }
}

function isHttpUrl(url: string | null | undefined): boolean {
    try {
        return ["http:", "https:"].includes(new URL(url ?? "").protocol);
    } catch {
        return false;
    }
}

function playerOf(messageId: string | null | undefined, players: PlayerMap): AudioPlayerState {
    return (messageId ? players?.[messageId] : undefined) ?? IDLE_PLAYER;
}

function viewOnceKindKey(kind: string | null | undefined): string {
    return VIEW_ONCE_KIND_KEYS[kind ?? ""] ?? VIEW_ONCE_KIND_KEYS.Image;
}

function activitiesIn(conversationId: string | null | undefined, activities: ActivityMap): Record<string, ChatActivity> {
    return (conversationId ? activities?.[conversationId] : undefined) ?? {};
}

/** Escapa o HTML do usuário e preserva ':' '/' '#' e quebras de linha para o detector de URLs e o CSS pre-wrap. */
function escapeMessageHtml(value: string): string {
    return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

/** Pontos finais da frase ficam fora do destaque. */
function mentionSpan(match: string, lead: string, username: string): string {
    const name = username.replace(/\.+$/, "");

    if (name.length < 3) {
        return match;
    }

    return `${lead}<span class="rsMention">@${name}</span>${username.slice(name.length)}`;
}

/** Destaca @usuario e @todos no texto já escapado, sem mexer nos links. */
function markMentions(escapedText: string): string {
    return escapedText
        .split(LINK_PATTERN)
        .map((part, index) => (index % 2 ? part : part.replace(MENTION_PATTERN, mentionSpan)))
        .join("");
}

function highlightSnippet(source: string, term: string): string {
    const index = term ? source.toLowerCase().indexOf(term.toLowerCase()) : -1;

    if (index < 0 || source.slice(index, index + term.length).toLowerCase() !== term.toLowerCase()) {
        return escapeMessageHtml(source.slice(0, SNIPPET_MAX));
    }

    const end = index + term.length;
    const start = Math.max(0, index - SNIPPET_RADIUS);
    const stop = Math.min(source.length, end + SNIPPET_RADIUS);
    const before = escapeMessageHtml(source.slice(start, index));
    const hit = escapeMessageHtml(source.slice(index, end));
    const after = escapeMessageHtml(source.slice(end, stop));

    return `${start > 0 ? "…" : ""}${before}<span class="rsSearchHit">${hit}</span>${after}${stop < source.length ? "…" : ""}`;
}

function pad(value: number): string {
    return String(value).padStart(2, "0");
}

const timeFormat = DateFormat.getTimeInstance({ pattern: "HH:mm" });
const dateFormat = DateFormat.getDateInstance({ style: "medium" });
const shortDateFormat = DateFormat.getDateInstance({ style: "short" });
const dateTimeFormat = DateFormat.getDateTimeInstance({ style: "short" });
/** Mesmo padrão do servidor: @ sem colar em outra palavra, username de 3 a 30 caracteres, sem letra ou número logo depois. */
const MENTION_PATTERN = /(^|[^\p{L}\p{N}_@])@([A-Za-z0-9_.]{3,30})(?![A-Za-z0-9_])/gu;
/** Com um grupo de captura, o split devolve os links nas posições ímpares: menção não é aplicada dentro deles. */
const LINK_PATTERN = /(https?:\/\/[^\s<]+)/;
const SNIPPET_RADIUS = 40;
const SNIPPET_MAX = 120;
const dayMonthFormat = DateFormat.getDateInstance({ pattern: "dd/MM" });

const formatter = {

    initials(name: string | null | undefined): string {
        const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);

        if (!parts.length) {
            return "?";
        }

        const first = parts[0].charAt(0);
        const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : parts[0].charAt(1);

        return `${first}${last}`.toUpperCase();
    },

    /** Cor estável de avatar (Accent1..Accent10) por usuário/conversa. */
    accent(id: string | null | undefined): string {
        return `Accent${accentNumber(id)}`;
    },

    /** Índice da cor do nome do autor; o CSS usa data-rs-accent. */
    accentIndex(id: string | null | undefined): string {
        return String(accentNumber(id));
    },

    time(value: DateLike): string {
        const date = toDate(value);

        return date ? timeFormat.format(date) : "";
    },

    conversationTime(value: DateLike): string {
        const date = toDate(value);

        if (!date) {
            return "";
        }

        const days = daysAgo(date);

        if (days <= 0) {
            return timeFormat.format(date);
        }

        return days === 1 ? getText("yesterday") : shortDateFormat.format(date);
    },

    dayLabel(value: DateLike): string {
        const date = toDate(value);

        if (!date) {
            return "";
        }

        const days = daysAgo(date);

        if (days <= 0) {
            return getText("today");
        }

        return days === 1 ? getText("yesterday") : dateFormat.format(date);
    },

    sameDay(first: DateLike, second: DateLike): boolean {
        const firstDate = toDate(first);
        const secondDate = toDate(second);

        return !!firstDate && !!secondDate && startOfDay(firstDate) === startOfDay(secondDate);
    },

    isOnline(userId: string | null | undefined, online: Record<string, boolean> | undefined): boolean {
        return !!userId && !!online?.[userId];
    },

    /** Atividade dominante de quem está na conversa (gravando > enviando > digitando), ou undefined se ninguém faz nada. */
    dominantActivity(activities: Record<string, ChatActivity> | undefined): ChatActivity | undefined {
        const present = new Set(Object.values(activities ?? {}));

        return ACTIVITY_PRIORITY.find((activity) => present.has(activity));
    },

    hasActivityIn(conversationId: string | null | undefined, activities: ActivityMap): boolean {
        return !!formatter.dominantActivity(activitiesIn(conversationId, activities));
    },

    hasNoActivityIn(conversationId: string | null | undefined, activities: ActivityMap): boolean {
        return !formatter.hasActivityIn(conversationId, activities);
    },

    /** Linha curta da lista: "digitando", "gravando áudio" ou "enviando mídia" conforme a atividade dominante. */
    activityShort(conversationId: string | null | undefined, activities: ActivityMap): string {
        const activity = formatter.dominantActivity(activitiesIn(conversationId, activities));

        return activity ? getText(`${activity}Short`) : "";
    },

    activityIcon(conversationId: string | null | undefined, activities: ActivityMap): string {
        const activity = formatter.dominantActivity(activitiesIn(conversationId, activities));

        return activity ? ACTIVITY_ICONS[activity] ?? "" : "";
    },

    hasActivityIcon(conversationId: string | null | undefined, activities: ActivityMap): boolean {
        return !!formatter.activityIcon(conversationId, activities);
    },

    /** Botão principal do composer: editando salva; com texto envia; sem texto grava áudio. */
    primaryIcon(draft: string | null | undefined, editing: EditingState | null): string {
        if (editing) {
            return "sap-icon://accept";
        }

        return draft?.trim() ? "sap-icon://paper-plane" : "sap-icon://microphone";
    },

    primaryTooltip(draft: string | null | undefined, editing: EditingState | null): string {
        if (editing) {
            return getText("saveEdit");
        }

        return getText(draft?.trim() ? "sendTooltip" : "recordAudio");
    },

    /** Edição de texto não salva com o campo vazio; legenda de mídia pode ficar vazia. */
    primaryEnabled(sending: boolean | undefined, draft: string | null | undefined, editing: EditingState | null): boolean {
        if (sending) {
            return false;
        }

        return !editing || editing.allowEmpty || !!draft?.trim();
    },

    /** Barra de resposta: "Respondendo a <nome>". */
    replyingTitle(senderName: string | null | undefined): string {
        return getText("replyingTo", [senderName ?? ""]);
    },

    /** Citação visível só quando a mensagem é resposta e não foi apagada. */
    hasReply(replyToId: string | null | undefined, deletedAt: DateLike): boolean {
        return !!replyToId && !toDate(deletedAt);
    },

    /** Prévia de uma mensagem citada ou da barra de resposta: rótulo de mídia, texto em uma linha, nunca o conteúdo de visualização única. */
    replySnippet(kind: string | null | undefined, text: string | null | undefined, fileName: string | null | undefined,
        deletedAt: DateLike, isViewOnce: boolean | undefined): string {
        if (toDate(deletedAt)) {
            return getText("messageDeleted");
        }

        if (isViewOnce) {
            return getText("viewOnce");
        }

        const caption = formatter.messagePreview(text);
        const media = REPLY_MEDIA_LABELS[kind ?? ""];

        if (!media) {
            return caption;
        }

        const label = `${media.icon} ${kind === "File" && fileName ? fileName : getText(media.key)}`;

        return caption ? `${label} · ${caption}` : label;
    },

    /** Mensagem que aceita resposta e, portanto, tem menu de ações: não é do sistema nem apagada. */
    isReplyable(kind: string | null | undefined, deletedAt: DateLike): boolean {
        return formatter.isNotSystem(kind) && !toDate(deletedAt);
    },

    /** Cor de acento do autor citado; sempre texto (o CustomData exige string), vazio quando não é resposta. */
    quoteAccent(replyToId: string | null | undefined, senderId: string | null | undefined): string {
        return replyToId ? formatter.accentIndex(senderId) : "";
    },

    /** Fixada: o alfinete da bolha e o rótulo do menu seguem PinnedAt. */
    isPinned(pinnedAt: string | null | undefined): boolean {
        return !!pinnedAt;
    },

    pinMenuLabel(pinnedAt: string | null | undefined): string {
        return getText(pinnedAt ? "menuUnpin" : "menuPin");
    },

    pinMenuIcon(pinnedAt: string | null | undefined): string {
        return pinnedAt ? "sap-icon://pushpin-off" : "sap-icon://pushpin-on";
    },

    /** "1 de 3": posição da fixada mostrada e quantas há. */
    pinnedCount(index: number, total: number): string {
        return getText("pinnedCount", [index + 1, total]);
    },

    /** Cartão da bolha: só com prévia pronta (Status Ok) e mensagem que não foi apagada. */
    hasLinkPreview(linkPreviewId: string | null | undefined, status: string | null | undefined, deletedAt: DateLike): boolean {
        return !!linkPreviewId && status === "Ok" && !toDate(deletedAt);
    },

    /** A prévia do expand traz ImageMimeType (HasImage é virtual e só vem na função PreviewLink). */
    hasImage(imageMimeType: string | null | undefined): boolean {
        return !!imageMimeType;
    },

    /** Imagem da prévia pelo stream de LinkPreviews com o token de mídia; sem imagem não há URL. */
    linkPreviewImageSrc(linkPreviewId: string | null | undefined, imageMimeType: string | boolean | null | undefined, mediaToken: string | null | undefined): string | undefined {
        return linkPreviewId && imageMimeType ? mediaUrl(`LinkPreviews(${linkPreviewId})/Image`, mediaToken) : undefined;
    },

    /** Link da bolha só vai para o href se for http(s); qualquer outro esquema vira vazio. */
    safeHttpUrl(url: string | null | undefined): string {
        return isHttpUrl(url) ? url ?? "" : "";
    },

    /** Título da prévia ou, sem título, a própria URL. */
    linkPreviewTitle(title: string | null | undefined, url: string | null | undefined): string {
        return title || url || "";
    },

    /** Site da prévia: o nome do site ou, sem ele, o domínio da URL. */
    linkPreviewSite(siteName: string | null | undefined, url: string | null | undefined): string {
        return siteName || hostOf(url);
    },

    /** Sem a barra de gravação aberta, o composer aparece conforme a permissão de postar. */
    composerVisible(onlyAdminsCanPost: boolean | null | undefined, role: string | null | undefined, recording: boolean | undefined): boolean {
        return formatter.canPostHere(onlyAdminsCanPost, role) && !recording;
    },

    recordStatus(live: boolean | undefined, uploading: boolean | undefined, starting: boolean | undefined): string {
        if (starting) {
            return getText("recordWaitingMic");
        }

        if (live) {
            return getText("recording");
        }

        return getText(uploading ? "uploading" : "recordingReady");
    },

    discardTooltip(uploading: boolean | undefined): string {
        return getText(uploading ? "cancelUpload" : "cancelRecording");
    },

    viewOnceToggleTooltip(pressed: boolean | undefined): string {
        return getText(pressed ? "viewOnceOn" : "viewOnce");
    },

    conversationIcon(kind: string | null | undefined): string {
        if (kind === "Channel") {
            return "sap-icon://marketing-campaign";
        }

        return GENERAL_KINDS.includes(kind ?? "") ? "sap-icon://group" : "";
    },

    unreadBadge(count: number | null | undefined): string {
        return (count ?? 0) > MAX_BADGE ? `${MAX_BADGE}+` : String(count ?? 0);
    },

    hasUnread(count: number | null | undefined): boolean {
        return (count ?? 0) > 0;
    },

    /** Corpo da mensagem no FormattedText: HTML seguro, com URLs convertidas em links pelo controle. */
    messageHtml(text: string | null | undefined, deletedAt: DateLike): string {
        return toDate(deletedAt) ? escapeMessageHtml(getText("messageDeleted")) : markMentions(escapeMessageHtml(text ?? ""));
    },

    /** Trecho da busca com o termo destacado; o texto é escapado antes de receber a marcação. */
    searchSnippetHtml(text: string | null | undefined, term: string | null | undefined): string {
        return highlightSnippet((text ?? "").replace(/\s+/g, " ").trim(), term ?? "");
    },

    isSearchable(term: string | null | undefined): boolean {
        return (term ?? "").length >= MESSAGE_SEARCH_MIN_LENGTH;
    },

    /** Dica "digite ao menos 2 caracteres": só quando já há algo digitado e ainda é pouco. */
    isShortSearch(term: string | null | undefined): boolean {
        const length = (term ?? "").length;

        return length > 0 && length < MESSAGE_SEARCH_MIN_LENGTH;
    },

    /** Selo "@" da conversa: há mensagens em que fui mencionado e ainda não li. */
    hasMention(count: number | null | undefined): boolean {
        return (count ?? 0) > 0;
    },

    /** @todos: só dono ou admin, e não no Direct. */
    canMentionAll(kind: string | null | undefined, role: string | null | undefined): boolean {
        return !formatter.isDirect(kind) && formatter.isManager(role);
    },

    dateTime(value: DateLike): string {
        const date = toDate(value);

        return date ? dateTimeFormat.format(date) : "";
    },

    /** Prévia da última mensagem (texto de até 200 caracteres): uma linha só. */
    messagePreview(text: string | null | undefined): string {
        return (text ?? "").replace(/\s+/g, " ").trim();
    },

    unreadTooltip(count: number | null | undefined): string {
        return getText("unreadCount", [count ?? 0]);
    },

    isEdited(editedAt: DateLike, deletedAt: DateLike): boolean {
        return !!toDate(editedAt) && !toDate(deletedAt);
    },

    /** Rótulo "Encaminhada" só em mensagem encaminhada que não foi apagada. */
    /** Mensagem apagada para todos: o balão mostra o aviso com ícone no lugar do conteúdo. */
    isDeletedMessage(deletedAt: DateLike): boolean {
        return !!toDate(deletedAt);
    },

    isForwardedLabel(isForwarded: boolean | undefined, deletedAt: DateLike): boolean {
        return !!isForwarded && !toDate(deletedAt);
    },

    firstName(name: string | null | undefined): string {
        return (name ?? "").trim().split(/\s+/)[0] ?? "";
    },

    /** A faixa "Online agora" só aparece quando há alguém online além de mim. */
    hasOthersOnline(online: Record<string, boolean> | undefined, myId: string | null | undefined): boolean {
        return Object.keys(online ?? {}).some((userId) => userId !== myId);
    },

    /** Ícone do botão de tema: mostra o sol no escuro (vai para o claro) e a lua no claro. */
    themeIcon(dark: boolean | undefined): string {
        return dark ? "sap-icon://light-mode" : "sap-icon://dark-mode";
    },

    isMode(current: string | undefined, target: string): string {
        return String(current === target);
    },

    isDirect(kind: string | null | undefined): boolean {
        return kind === "Direct";
    },

    isNotDirect(kind: string | null | undefined): boolean {
        return kind !== "Direct";
    },

    isSystem(kind: string | null | undefined): boolean {
        return kind === "System";
    },

    isNotSystem(kind: string | null | undefined): boolean {
        return kind !== "System";
    },

    /** Dono ou admin: pode editar a conversa e gerenciar membros. */
    isManager(role: string | null | undefined): boolean {
        return role === "Owner" || role === "Admin";
    },

    /** Em canal "só admins publicam", membros comuns veem o aviso no lugar do composer. */
    canPostHere(onlyAdminsCanPost: boolean | null | undefined, role: string | null | undefined): boolean {
        return !onlyAdminsCanPost || formatter.isManager(role);
    },

    cannotPostHere(onlyAdminsCanPost: boolean | null | undefined, role: string | null | undefined): boolean {
        return !formatter.canPostHere(onlyAdminsCanPost, role);
    },

    roleLabel(role: string | null | undefined): string {
        if (role === "Owner") {
            return getText("roleOwner");
        }

        return role === "Admin" ? getText("roleAdmin") : "";
    },

    hasRoleLabel(role: string | null | undefined): boolean {
        return formatter.isManager(role);
    },

    /** Membro pode ser removido por quem gerencia: ninguém remove o dono, admin remove só membros comuns. */
    canRemoveMember(myRole: string | null | undefined, memberRole: string | null | undefined, isMe: boolean): boolean {
        if (isMe || memberRole === "Owner") {
            return false;
        }

        return myRole === "Owner" || (myRole === "Admin" && memberRole === "Member");
    },

    /** Só o dono promove e rebaixa admins. */
    canToggleAdmin(myRole: string | null | undefined, memberRole: string | null | undefined, isMe: boolean): boolean {
        return !isMe && myRole === "Owner" && memberRole !== "Owner";
    },

    /** Nome: dono ou admin de grupo e canal (o Geral mostra só o título). */
    canEditName(role: string | null | undefined, kind: string | null | undefined): boolean {
        return formatter.isManager(role) && formatter.isGroupLike(kind);
    },

    /** Descrição: dono ou admin em qualquer conversa que não seja Direct. */
    canEditDescription(role: string | null | undefined, kind: string | null | undefined): boolean {
        return formatter.isManager(role) && kind !== "Direct";
    },

    /** Público e só admins publicam: dono ou admin de grupo e canal. */
    canEditSettings(role: string | null | undefined, kind: string | null | undefined): boolean {
        return formatter.isManager(role) && formatter.isGroupLike(kind);
    },

    isChannel(kind: string | null | undefined): boolean {
        return kind === "Channel";
    },

    /** Grupo e canal têm membros; o Geral não tem lista de membros nem a ação de sair. */
    isGroupLike(kind: string | null | undefined): boolean {
        return kind === "Group" || kind === "Channel";
    },

    /** Pessoa da lista de seleção: mostra o check quando já está escolhida. */
    isPicked(userId: string | null | undefined, selected: { ID: string }[] | undefined): boolean {
        return !!userId && !!selected?.some((person) => person.ID === userId);
    },

    isPickedConversation(conversationId: string | null | undefined, selected: string[] | undefined): boolean {
        return !!conversationId && !!selected?.includes(conversationId);
    },

    hasForwardTargets(selected: string[] | undefined): boolean {
        return !!selected?.length;
    },

    forwardCountLabel(selected: string[] | undefined, max: number | undefined): string {
        return getText("forwardCount", [selected?.length ?? 0, max ?? 0]);
    },

    isDirectOnline(kind: string | null | undefined, peerId: string | null | undefined, online: Record<string, boolean> | undefined): boolean {
        return formatter.isDirect(kind) && formatter.isOnline(peerId, online);
    },

    /** Status de uma pessoa (perfil do Direct): online agora ou visto por último. */
    peerStatus(userId: string | null | undefined, online: Record<string, boolean> | undefined, lastSeenAt: DateLike): string {
        return formatter.directStatus(formatter.isOnline(userId, online), lastSeenAt);
    },

    /** Mostra o "⋯" do membro só se há alguma ação para mim nessa linha. */
    canManageMember(myRole: string | null | undefined, memberRole: string | null | undefined, memberId: string | null | undefined, myId: string | null | undefined): boolean {
        const isMe = !!memberId && memberId === myId;

        return formatter.canRemoveMember(myRole, memberRole, isMe) || formatter.canToggleAdmin(myRole, memberRole, isMe);
    },

    memberCountText(count: number | null | undefined): string {
        return count === 1 ? getText("memberCountOne") : getText("memberCount", [count ?? 0]);
    },

    joinLabel(isMember: boolean | null | undefined): string {
        return getText(isMember ? "openConversation" : "joinChannel");
    },

    archivedToggleLabel(showingArchived: boolean | null | undefined): string {
        return getText(showingArchived ? "backToChats" : "archivedChats");
    },

    emptyListText(showingArchived: boolean | null | undefined): string {
        return getText(showingArchived ? "noArchivedConversations" : "noConversations");
    },

    newConversationTitle(kind: string | null | undefined): string {
        return getText(kind === "Channel" ? "newChannelTitle" : "newGroupTitle");
    },

    pinLabel(isPinned: boolean | null | undefined): string {
        return getText(isPinned ? "unpinConversation" : "pinConversation");
    },

    archiveLabel(isArchived: boolean | null | undefined): string {
        return getText(isArchived ? "unarchiveConversation" : "archiveConversation");
    },

    isMuted(mutedUntil: DateLike): boolean {
        const date = toDate(mutedUntil);

        return !!date && date.getTime() > Date.now();
    },

    notMuted(mutedUntil: DateLike): boolean {
        return !formatter.isMuted(mutedUntil);
    },

    muteLabel(mutedUntil: DateLike): string {
        return getText(formatter.isMuted(mutedUntil) ? "unmuteConversation" : "muteConversation");
    },

    /** Hoje: "às HH:mm"; ontem: "ontem às HH:mm"; antes: "em dd/MM". */
    lastSeenLabel(lastSeenAt: DateLike): string {
        const date = toDate(lastSeenAt);

        if (!date) {
            return "";
        }

        const days = daysAgo(date);

        if (days <= 0) {
            return getText("lastSeenToday", [timeFormat.format(date)]);
        }

        return days === 1
            ? getText("lastSeenYesterday", [timeFormat.format(date)])
            : getText("lastSeenDate", [dayMonthFormat.format(date)]);
    },

    memberSummary(count: number | null | undefined, online: number | null | undefined): string {
        return getText("memberSummary", [formatter.memberCountText(count), online ?? 0]);
    },

    promoteLabel(role: string | null | undefined): string {
        return getText(role === "Admin" ? "demoteAdmin" : "promoteAdmin");
    },

    /** Linha de cabeçalho de Direct: online agora ou visto por último (vazio se não há o que mostrar). */
    directStatus(isOnline: boolean, lastSeenAt: DateLike): string {
        if (isOnline) {
            return getText("statusOnline");
        }

        return formatter.lastSeenLabel(lastSeenAt);
    },

    /** Foto do canal público (Conversations/Avatar); sem foto, o ícone de canal. */
    channelAvatarSrc(conversationId: string | null | undefined, photo: string | null | undefined, version: number | null | undefined, mediaToken: string | null | undefined): string | undefined {
        // Quem explora ainda não é membro: a foto do canal público vem por PublicChannels.
        return avatarUrl("PublicChannels", conversationId, photo, version, mediaToken) ?? formatter.conversationIcon("Channel");
    },

    /** Foto de pessoa (People) ou minha (Me); undefined = iniciais. */
    personAvatarSrc(userId: string | null | undefined, photo: string | null | undefined, version: number | null | undefined, mediaToken: string | null | undefined): string | undefined {
        return avatarUrl("People", userId, photo, version, mediaToken);
    },

    meAvatarSrc(userId: string | null | undefined, photo: string | null | undefined, version: number | null | undefined, mediaToken: string | null | undefined): string | undefined {
        return avatarUrl("Me", userId, photo, version, mediaToken);
    },

    /** Direct: foto do par; grupo e canal: foto da conversa; sem foto, ícone do tipo (Direct cai nas iniciais). */
    conversationAvatarSrc(kind: string | null | undefined, conversationId: string | null | undefined, groupPhoto: string | null | undefined, groupVersion: number | null | undefined,
        peerId: string | null | undefined, peerHasPhoto: boolean | null | undefined, peerVersion: number | null | undefined, mediaToken: string | null | undefined): string | undefined {
        const photo = formatter.isDirect(kind)
            ? avatarUrl("People", peerId, peerHasPhoto, peerVersion, mediaToken)
            : avatarUrl("Conversations", conversationId, groupPhoto, groupVersion, mediaToken);

        return photo ?? (formatter.conversationIcon(kind) || undefined);
    },

    /** Miniatura da foto ou do vídeo; foto sem miniatura usa o original; vídeo sem miniatura fica sem imagem. */
    attachmentThumbSrc(
        attachmentId: string | null | undefined,
        thumbnailMimeType: string | null | undefined,
        kind: string | null | undefined,
        mediaToken: string | null | undefined,
        deletedAt: DateLike
    ): string | undefined {
        if (toDate(deletedAt) || (!thumbnailMimeType && kind !== "Image")) {
            return undefined;
        }

        return attachmentUrl(attachmentId, thumbnailMimeType ? "Thumbnail" : "Content", mediaToken);
    },

    attachmentUrl(attachmentId: string | null | undefined, part: AttachmentPart, mediaToken: string | null | undefined): string | undefined {
        return attachmentUrl(attachmentId, part, mediaToken);
    },

    /** Só a largura: a altura segue a proporção da imagem (height auto no CSS), sem distorcer em 375 px. */
    mediaWidth(width: number | null | undefined, height: number | null | undefined): string {
        return `${mediaBox(width, height).width}px`;
    },

    /** Arquivo com miniatura (PDF da 1ª página): mostra a imagem no cartão. */
    hasThumbnail(thumbnailMimeType: string | null | undefined): boolean {
        return !!thumbnailMimeType;
    },

    /** Download forçado (Content-Disposition: attachment), serve também para cross-origin. */
    attachmentDownloadUrl(attachmentId: string | null | undefined, mediaToken: string | null | undefined): string | undefined {
        const url = attachmentUrl(attachmentId, "Content", mediaToken);

        return url ? `${url}&download=1` : undefined;
    },

    /** Dica da foto do grupo só para quem pode trocá-la; sem permissão o avatar não anuncia ação. */
    groupPhotoTooltip(role: string | null | undefined, kind: string | null | undefined): string | undefined {
        return formatter.canEditGroupPhoto(role, kind) ? getText("changePhoto") : undefined;
    },

    groupPhotoBadge(role: string | null | undefined, kind: string | null | undefined): string {
        return formatter.canEditGroupPhoto(role, kind) ? "sap-icon://camera" : "";
    },

    fileSize(bytes: number | null | undefined): string {
        const size = bytes ?? 0;
        const format = (value: number, unit: string, digits: number): string => `${value.toLocaleString(undefined, { maximumFractionDigits: digits })} ${unit}`;

        if (size < KB) {
            return format(size, "B", 0);
        }

        return size < MB ? format(size / KB, "KB", 0) : format(size / MB, "MB", 1);
    },

    fileIcon(mimeType: string | null | undefined): string {
        const rule = FILE_ICON_RULES.find(([pattern]) => pattern.test(mimeType ?? ""));

        return rule?.[1] ?? DEFAULT_FILE_ICON;
    },

    durationLabel(seconds: number | null | undefined): string {
        const total = Math.round(seconds ?? 0);

        return `${Math.floor(total / SECONDS_PER_MINUTE)}:${pad(total % SECONDS_PER_MINUTE)}`;
    },

    isImageMessage(kind: string | null | undefined, deletedAt: DateLike): boolean {
        return kind === "Image" && !toDate(deletedAt);
    },

    isVideoMessage(kind: string | null | undefined, deletedAt: DateLike): boolean {
        return kind === "Video" && !toDate(deletedAt);
    },

    isFileMessage(kind: string | null | undefined, deletedAt: DateLike): boolean {
        return kind === "File" && !toDate(deletedAt);
    },

    /** Foto ou vídeo: o balão mostra a miniatura. */
    isPictureMessage(kind: string | null | undefined, deletedAt: DateLike): boolean {
        return formatter.isImageMessage(kind, deletedAt) || formatter.isVideoMessage(kind, deletedAt);
    },

    isMediaMessage(kind: string | null | undefined, deletedAt: DateLike): boolean {
        return formatter.isImageMessage(kind, deletedAt) || formatter.isVideoMessage(kind, deletedAt) || formatter.isFileMessage(kind, deletedAt);
    },

    /** Mídia com miniatura e download; a visualização única tem a própria pílula. */
    isRegularMedia(kind: string | null | undefined, deletedAt: DateLike, isViewOnce: boolean | undefined): boolean {
        return !isViewOnce && formatter.isMediaMessage(kind, deletedAt);
    },

    /** Áudio gravado (não única): player próprio na bolha. */
    isAudioMessage(kind: string | null | undefined, deletedAt: DateLike, isViewOnce: boolean | undefined): boolean {
        return kind === "Audio" && !toDate(deletedAt) && !isViewOnce;
    },

    isViewOnceMessage(deletedAt: DateLike, isViewOnce: boolean | undefined): boolean {
        return !!isViewOnce && !toDate(deletedAt);
    },

    viewOnceIcon(kind: string | null | undefined): string {
        return VIEW_ONCE_ICONS[kind ?? ""] ?? DEFAULT_FILE_ICON;
    },

    viewOnceLabel(kind: string | null | undefined): string {
        return getText("viewOnceKindLabel", [getText(viewOnceKindKey(kind))]);
    },

    /** Remetente vê Enviada / Aberta (Direct) ou Aberta por N (grupo); destinatário vê Toque para abrir / Aberta. Expirada vale para os dois. */
    viewOnceStatus(senderId: string | null | undefined, myId: string | null | undefined, viewedByMe: boolean | undefined,
        viewCount: number | null | undefined, isExpired: boolean | undefined, conversationKind: string | null | undefined): string {
        if (isExpired) {
            return getText("viewOnceExpired");
        }

        if (senderId && senderId === myId) {
            if (!viewCount) {
                return getText("viewOnceSent");
            }

            return formatter.isDirect(conversationKind) ? getText("viewOnceOpened") : getText("viewOnceOpenedBy", [viewCount]);
        }

        return getText(viewedByMe ? "viewOnceOpened" : "viewOnceTapToOpen");
    },

    /** Só o destinatário que ainda não abriu pode tocar na pílula. */
    canOpenViewOnce(senderId: string | null | undefined, myId: string | null | undefined, viewedByMe: boolean | undefined, isExpired: boolean | undefined): boolean {
        return !!senderId && senderId !== myId && !viewedByMe && !isExpired;
    },

    /** Reprodução do áudio: ícone e dica do botão play/pause conforme o estado da bolha. */
    playbackIcon(messageId: string | null | undefined, players: PlayerMap): string {
        return playerOf(messageId, players).playing ? "sap-icon://media-pause" : "sap-icon://media-play";
    },

    playbackTooltip(messageId: string | null | undefined, players: PlayerMap): string {
        return getText(playerOf(messageId, players).playing ? "pauseAudio" : "playAudio");
    },

    /** Posição em porcentagem para o seek (0 a 100); sem duração conhecida fica em 0. */
    playbackPercent(duration: number | null | undefined, messageId: string | null | undefined, players: PlayerMap): number {
        const total = duration ?? 0;

        return total > 0 ? Math.min(100, (playerOf(messageId, players).position / total) * 100) : 0;
    },

    playbackTime(duration: number | null | undefined, messageId: string | null | undefined, players: PlayerMap): string {
        return `${formatter.durationLabel(playerOf(messageId, players).position)} / ${formatter.durationLabel(duration)}`;
    },

    /** Enquanto o áudio é baixado, o botão play mostra o estado de ocupado. */
    playbackLoading(messageId: string | null | undefined, players: PlayerMap): boolean {
        return playerOf(messageId, players).loading;
    },

    playbackRate(messageId: string | null | undefined, players: PlayerMap): string {
        return `${playerOf(messageId, players).rate}x`;
    },

    /** Convite por link: só dono/admin de grupo (o servidor só aceita Kind = Group). */
    canManageInvites(role: string | null | undefined, kind: string | null | undefined): boolean {
        return formatter.isManager(role) && kind === "Group";
    },

    inviteDate(value: DateLike): string {
        const date = toDate(value);

        return date ? dateFormat.format(date) : "";
    },

    inviteExpiryText(value: DateLike): string {
        const date = formatter.inviteDate(value);

        return date ? getText("inviteExpiryLabel", [date]) : "";
    },

    inviteUsesText(maxUses: number | null | undefined, useCount: number | null | undefined): string {
        const uses = useCount ?? 0;

        return (maxUses ?? 0) > 0 ? getText("inviteUsesCount", [uses, maxUses]) : getText("inviteUsesUnlimitedCount", [uses]);
    },

    inviteStatusText(status: string | null | undefined): string {
        return getText(INVITE_STATUS_KEYS[status ?? ""] ?? "inviteStatusInvalid");
    },

    inviteStatusHint(status: string | null | undefined): string {
        return status === "Invalid" ? getText("inviteInvalidHint") : "";
    },

    inviteHasStatusHint(status: string | null | undefined): boolean {
        return status === "Invalid";
    },

    inviteJoinLabel(status: string | null | undefined): string {
        if (status === "AlreadyMember") {
            return getText("openConversation");
        }

        return status === "Active" ? getText("inviteJoin") : "";
    },

    inviteCanJoin(status: string | null | undefined): boolean {
        return status === "Active" || status === "AlreadyMember";
    },

    /** Foto do grupo ou canal: só dono e admin, em conversa que não é Direct. */
    canEditGroupPhoto(role: string | null | undefined, kind: string | null | undefined): boolean {
        return formatter.isManager(role) && formatter.isGroupLike(kind);
    },

    /** Tique da minha mensagem: ✓ enviada, ✓✓ entregue ou lida. Vazio quando o servidor não manda ReceiptStatus. */
    receiptGlyph(status: string | null | undefined): string {
        if (status === "Sent") {
            return "✓";
        }

        return status === "Delivered" || status === "Read" ? "✓✓" : "";
    },

    hasReceipt(status: string | null | undefined): boolean {
        return !!formatter.receiptGlyph(status);
    },

    receiptTooltip(status: string | null | undefined): string {
        return formatter.receiptGlyph(status) ? getText(RECEIPT_KEYS[status ?? ""] ?? "tickSent") : "";
    },

    /** Lista de emojis vazia mostra a mensagem de busca sem resultado. */
    isEmptyList(items: unknown[] | null | undefined): boolean {
        return !items?.length;
    },

    /** Grupo de Informações só aparece quando tem alguém. */
    hasItems(items: unknown[] | null | undefined): boolean {
        return !!items?.length;
    }

};

export default formatter;
