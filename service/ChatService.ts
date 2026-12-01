import Filter from "sap/ui/model/Filter";
import FilterOperator from "sap/ui/model/FilterOperator";
import type ODataModel from "sap/ui/model/odata/v4/ODataModel";
import type Context from "sap/ui/model/odata/v4/Context";
import type { MediaKind } from "../util/mediaTools";

export interface UploadInput {
    ConversationId: string;
    Kind: MediaKind;
    MimeType: string;
    FileName: string;
    Size: number;
    Width?: number;
    Height?: number;
    DurationSeconds?: number;
}

/** Campos de uma mensagem usados no aviso local (com o app aberto em segundo plano). */
export interface NotifiableMessage {
    ID: string;
    Text: string | null;
    DeletedAt: string | null;
    Sender: { DisplayName: string | null } | null;
    Conversation: { Name: string | null; Kind: string | null } | null;
}

/** Um destinatário da mensagem: quando leu e quando recebeu (null enquanto não aconteceu). */
export interface MessageReceiptItem {
    User_ID: string;
    DisplayName: string | null;
    ReadAt: string | null;
    DeliveredAt: string | null;
}

/** Função MessageReceipts: só o remetente; em canal Items vem vazio e valem só as contagens. */
export interface MessageReceipts {
    Total: number;
    ReadCount: number;
    DeliveredCount: number;
    Items: MessageReceiptItem[];
}

export interface MySettingsFlags {
    NotificationsEnabled: boolean | null;
    NotificationSound: boolean | null;
}

export interface NewConversationInput {
    Kind: "Group" | "Channel";
    Name: string;
    Description: string;
    MemberIds: string[];
    IsPublic: boolean;
    OnlyAdminsCanPost: boolean;
}

export interface GroupInvitePreview {
    Conversation_ID?: string;
    Kind?: string;
    Name?: string;
    Description?: string;
    AvatarMimeType?: string;
    AvatarVersion?: number;
    MemberCount?: number;
    IsMember?: boolean;
    Status?: string;
    ExpiresAt?: string;
}

/** Prévia de link (função PreviewLink e MessagePreview da mensagem). Status Failed: não há prévia para mostrar. */
export interface LinkPreviewInfo {
    ID: string;
    Url: string;
    Title: string | null;
    Description: string | null;
    SiteName: string | null;
    HasImage: boolean;
    Status: "Ok" | "Failed";
}

export interface GroupInviteCreated {
    ID?: string;
    Token?: string;
    ExpiresAt?: string;
    MaxUses?: number;
}

/** Update group das linhas de Members (fixar, silenciar, arquivar). */
export const MEMBERSHIP_GROUP = "membership";

/** Actions OData do serviço Chat. O controller nunca monta request. */
export default class ChatService {

    public constructor(private readonly model: ODataModel) { }

    /** Com UploadId, Text é a legenda opcional: sem legenda o parâmetro é omitido. IsViewOnce só vale com mídia sem legenda. LinkPreview false não gera prévia. */
    public async sendMessage(ConversationId: string, Text: string | undefined, ReplyToId?: string, UploadId?: string, IsViewOnce?: boolean, LinkPreview?: boolean): Promise<void> {
        const operation = this.model.bindContext("/SendMessage(...)");

        operation.setParameter("Conversation_ID", ConversationId);

        if (Text) {
            operation.setParameter("Text", Text);
        }

        if (ReplyToId) {
            operation.setParameter("ReplyTo_ID", ReplyToId);
        }

        if (UploadId) {
            operation.setParameter("Upload_ID", UploadId);
        }

        if (IsViewOnce) {
            operation.setParameter("IsViewOnce", true);
        }

        if (LinkPreview === false) {
            operation.setParameter("LinkPreview", false);
        }

        await operation.invoke();
    }

    /** Reserva um upload e devolve o ID para enviar o binário (Uploads(<id>)/Content) e a miniatura do vídeo. */
    public async createUpload(input: UploadInput): Promise<string> {
        const parameters: Record<string, unknown> = {
            Conversation_ID: input.ConversationId,
            Kind: input.Kind,
            MimeType: input.MimeType,
            FileName: input.FileName,
            Size: input.Size,
            Width: input.Width,
            Height: input.Height,
            DurationSeconds: input.DurationSeconds
        };
        const definedParameters = Object.fromEntries(Object.entries(parameters).filter(([, value]) => value !== undefined));
        const upload = await this.invokeWithResult<{ ID: string }>("CreateUpload", definedParameters);

        return upload.ID;
    }

    /** Edita o texto (ou a legenda) de uma mensagem própria; a regra de prazo e tipo é do servidor. */
    public async editMessage(Message_ID: string, Text: string): Promise<void> {
        await this.invoke("EditMessage", { Message_ID, Text });
    }

    /** Apaga para todos (remetente, dono ou admin): texto e anexo somem para todos os membros. */
    public async deleteMessage(Message_ID: string): Promise<void> {
        await this.invoke("DeleteMessage", { Message_ID });
    }

    /** Fixa a mensagem na conversa; o servidor responde 409 quando já há o máximo de fixadas. */
    public async pinMessage(Message_ID: string): Promise<void> {
        await this.invoke("PinMessage", { Message_ID });
    }

    public async unpinMessage(Message_ID: string): Promise<void> {
        await this.invoke("UnpinMessage", { Message_ID });
    }

    /** Tira a prévia de link de uma mensagem minha; o servidor não gera outra para ela. */
    public async removeLinkPreview(Message_ID: string): Promise<void> {
        await this.invoke("RemoveLinkPreview", { Message_ID });
    }

    /** Prévia da URL para o composer (função); Status Failed quer dizer sem prévia. */
    public async previewLink(Url: string): Promise<LinkPreviewInfo> {
        return this.invokeWithResult<LinkPreviewInfo>("PreviewLink", { Url });
    }

    /** Reação própria da mensagem: emoji vazio remove. Uma reação por pessoa, o servidor troca a anterior. */
    public async setReaction(Message_ID: string, Emoji: string): Promise<void> {
        await this.invoke("SetReaction", { Message_ID, Emoji });
    }

    /** Leitura e entrega dos destinatários de uma mensagem minha (função, sem entidade para ligar na lista). */
    public async findReceipts(messageId: string): Promise<MessageReceipts> {
        return this.invokeWithResult<MessageReceipts>("MessageReceipts", { Message_ID: messageId });
    }

    /** Copia a mensagem para as conversas escolhidas (1 a 5); devolve quantas foram criadas. */
    public async forwardMessage(Message_ID: string, ConversationIds: string[]): Promise<number> {
        const result = await this.invokeWithResult<{ value?: number }>("ForwardMessage", { Message_ID, ConversationIds });

        return result.value ?? 0;
    }

    public async markAsRead(ConversationId: string): Promise<void> {
        await this.invoke("MarkAsRead", { Conversation_ID: ConversationId });
    }

    /** ID da conversa direta criada ou reaproveitada. */
    public async startDirect(UserId: string): Promise<string> {
        const conversation = await this.invokeWithResult<{ ID: string }>("StartDirect", { User_ID: UserId });

        return conversation.ID;
    }

    /** ID do grupo ou canal criado. */
    public async createConversation(input: NewConversationInput): Promise<string> {
        const conversation = await this.invokeWithResult<{ ID: string }>("CreateConversation", { ...input });

        return conversation.ID;
    }

    public async addMembers(ConversationId: string, UserIds: string[]): Promise<void> {
        await this.invoke("AddMembers", { Conversation_ID: ConversationId, UserIds });
    }

    public async removeMember(ConversationId: string, UserId: string): Promise<void> {
        await this.invoke("RemoveMember", { Conversation_ID: ConversationId, User_ID: UserId });
    }

    public async setMemberRole(ConversationId: string, UserId: string, Role: "Admin" | "Member"): Promise<void> {
        await this.invoke("SetMemberRole", { Conversation_ID: ConversationId, User_ID: UserId, Role });
    }

    public async leaveConversation(ConversationId: string): Promise<void> {
        await this.invoke("LeaveConversation", { Conversation_ID: ConversationId });
    }

    public async joinChannel(ConversationId: string): Promise<void> {
        await this.invoke("JoinChannel", { Conversation_ID: ConversationId });
    }

    public async createGroupInvite(ConversationId: string, ExpiresInHours: number, MaxUses: number): Promise<GroupInviteCreated> {
        return this.invokeWithResult<GroupInviteCreated>("CreateGroupInvite", { Conversation_ID: ConversationId, ExpiresInHours, MaxUses });
    }

    public async previewGroupInvite(Token: string): Promise<GroupInvitePreview> {
        return this.invokeWithResult<GroupInvitePreview>("PreviewGroupInvite", { Token });
    }

    public async acceptGroupInvite(Token: string): Promise<string> {
        const conversation = await this.invokeWithResult<{ ID: string }>("AcceptGroupInvite", { Token });

        return conversation.ID;
    }

    public async revokeGroupInvite(Invite_ID: string): Promise<void> {
        await this.invoke("RevokeGroupInvite", { Invite_ID });
    }

    /** Mensagem com remetente e conversa para montar o aviso local; undefined se não puder ser lida. */
    public async findMessageForNotification(messageId: string): Promise<NotifiableMessage | undefined> {
        const binding = this.model.bindContext(`/Messages(${messageId})`, undefined, {
            $select: "Text,DeletedAt",
            $expand: "Sender($select=DisplayName),Conversation($select=Name,Kind)"
        });

        try {
            return await binding.requestObject() as NotifiableMessage | undefined;
        } finally {
            binding.destroy();
        }
    }

    /** MutedUntil do meu membro na conversa (null se não silenciada). */
    public async findMyMutedUntil(conversationId: string, userId: string): Promise<string | null> {
        const binding = this.model.bindList(
            `/Conversations(${conversationId})/Members`,
            undefined,
            undefined,
            [new Filter({ path: "User_ID", operator: FilterOperator.EQ, value1: userId })],
            { $select: "MutedUntil" }
        );

        try {
            const [context] = await binding.requestContexts(0, 1);

            return (context?.getProperty("MutedUntil") as string | null | undefined) ?? null;
        } finally {
            binding.destroy();
        }
    }

    /**
     * Minha linha em Members da conversa, editável no update group "membership".
     * O chamador destrói o binding (context.getBinding().destroy()) ao terminar.
     */
    public async findMyMembership(conversationId: string, userId: string): Promise<Context | undefined> {
        const binding = this.model.bindList(
            "/Members",
            undefined,
            undefined,
            [
                new Filter({ path: "Conversation_ID", operator: FilterOperator.EQ, value1: conversationId }),
                new Filter({ path: "User_ID", operator: FilterOperator.EQ, value1: userId })
            ],
            { $$updateGroupId: MEMBERSHIP_GROUP }
        );

        try {
            const [context] = await binding.requestContexts(0, 1);

            if (!context) {
                binding.destroy();
            }

            return context;
        } catch (error) {
            binding.destroy();
            throw error;
        }
    }

    /** Preferências de notificação do usuário (MySettings) para decidir o aviso local. */
    public async findMySettings(userId: string): Promise<MySettingsFlags | undefined> {
        const binding = this.model.bindContext(`/MySettings(User_ID=${userId})`, undefined, {
            $select: "NotificationsEnabled,NotificationSound"
        });

        try {
            return await binding.requestObject() as MySettingsFlags | undefined;
        } finally {
            binding.destroy();
        }
    }

    /** Conversa geral (Kind = General) visível para o usuário logado; undefined se não existir. */
    public async findGeneralConversationId(): Promise<string | undefined> {
        const binding = this.model.bindList(
            "/Conversations",
            undefined,
            undefined,
            [new Filter({ path: "Kind", operator: FilterOperator.EQ, value1: "General" })],
            { $select: "ID" }
        );

        try {
            const contexts = await binding.requestContexts(0, 1);

            return contexts[0]?.getProperty("ID") as string | undefined;
        } finally {
            binding.destroy();
        }
    }

    /** Quantas mensagens da conversa são mais novas que esta (a posição dela na lista, de cima para baixo, começando em 0). */
    public async messageOffset(Message_ID: string): Promise<number> {
        const result = await this.invokeWithResult<{ value?: number }>("MessageOffset", { Message_ID });

        return result.value ?? 0;
    }

    private async invoke(action: string, parameters: Record<string, unknown>): Promise<void> {
        const operation = this.model.bindContext(`/${action}(...)`);

        Object.entries(parameters).forEach(([name, value]) => operation.setParameter(name, value));

        try {
            await operation.invoke();
        } finally {
            operation.destroy();
        }
    }

    /** Action que devolve uma entidade: lê o resultado pelo contexto de retorno (getBoundContext) após o invoke. */
    private async invokeWithResult<Result>(action: string, parameters: Record<string, unknown>): Promise<Result> {
        const operation = this.model.bindContext(`/${action}(...)`);

        Object.entries(parameters).forEach(([name, value]) => operation.setParameter(name, value));

        try {
            await operation.invoke();

            return await operation.getBoundContext().requestObject() as Result;
        } finally {
            operation.destroy();
        }
    }

}
