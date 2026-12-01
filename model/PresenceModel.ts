import JSONModel from "sap/ui/model/json/JSONModel";
import type { ChatActivity } from "../service/RealtimeEvents";

export interface PresenceData {
    online: Record<string, boolean>;
    activity: Record<string, Record<string, ChatActivity>>;
}

const ACTIVITY_EXPIRY_MS = 5_000;

/** Estado efêmero vindo do WebSocket: quem está online e o que cada pessoa está fazendo em cada conversa. */
export default class PresenceModel extends JSONModel {

    private selfId = "";

    private readonly activityTimers = new Map<string, number>();

    private readonly changeListeners = new Set<() => void>();

    private readonly lastSeen = new Map<string, string>();

    public constructor() {
        super({ online: {}, activity: {} } satisfies PresenceData);
        this.setDefaultBindingMode("OneWay");
    }

    public setSelf(userId: string): void {
        this.selfId = userId;
    }

    public onPresenceChange(listener: () => void): () => void {
        this.changeListeners.add(listener);
        return () => this.changeListeners.delete(listener);
    }

    public isOnline(userId: string): boolean {
        return !!this.getOnline()[userId];
    }

    /** Atividade de cada pessoa na conversa (userId -> typing | recording | uploading). */
    public getActivities(conversationId: string): Record<string, ChatActivity> {
        const activity = this.getProperty("/activity") as Record<string, Record<string, ChatActivity>> | undefined;

        return activity?.[conversationId] ?? {};
    }

    public setSnapshot(onlineUserIds: string[]): void {
        this.setProperty("/online", Object.fromEntries(onlineUserIds.map((id) => [id, true])));
        this.emitChange();
    }

    /** Último "visto por último" conhecido (do evento ou de uma leitura de /People). */
    public getLastSeen(userId: string): string | undefined {
        return this.lastSeen.get(userId);
    }

    public rememberLastSeen(userId: string, lastSeenAt: string | null | undefined): void {
        if (lastSeenAt) {
            this.lastSeen.set(userId, lastSeenAt);
        }
    }

    public setUserOnline(userId: string, isOnline: boolean, lastSeenAt: string | null = null): void {
        const online = { ...this.getOnline() };

        this.rememberLastSeen(userId, lastSeenAt);

        if (isOnline) {
            online[userId] = true;
        } else {
            delete online[userId];
        }

        this.setProperty("/online", online);
        this.emitChange();
    }

    /** Renova a expiração de 5 s e troca a atividade da pessoa; a própria pessoa nunca entra aqui. */
    public markActivity(conversationId: string, userId: string, activity: ChatActivity): void {
        if (userId === this.selfId) {
            return;
        }

        const key = `${conversationId}:${userId}`;
        const activities = this.getActivities(conversationId);

        window.clearTimeout(this.activityTimers.get(key));
        this.activityTimers.set(key, window.setTimeout(() => this.clearActivity(conversationId, userId), ACTIVITY_EXPIRY_MS));

        if (activities[userId] !== activity) {
            this.setActivities(conversationId, { ...activities, [userId]: activity });
        }
    }

    public clearActivity(conversationId: string, userId: string): void {
        const key = `${conversationId}:${userId}`;
        const activities = { ...this.getActivities(conversationId) };

        window.clearTimeout(this.activityTimers.get(key));
        this.activityTimers.delete(key);
        delete activities[userId];
        this.setActivities(conversationId, activities);
    }

    public override destroy(): void {
        this.activityTimers.forEach((timer) => window.clearTimeout(timer));
        this.activityTimers.clear();
        super.destroy();
    }

    private getOnline(): Record<string, boolean> {
        return (this.getProperty("/online") as Record<string, boolean> | undefined) ?? {};
    }

    private setActivities(conversationId: string, activities: Record<string, ChatActivity>): void {
        const all = { ...(this.getProperty("/activity") as Record<string, Record<string, ChatActivity>> ?? {}) };

        if (Object.keys(activities).length) {
            all[conversationId] = activities;
        } else {
            delete all[conversationId];
        }

        this.setProperty("/activity", all);
        this.emitChange();
    }

    private emitChange(): void {
        this.changeListeners.forEach((listener) => listener());
    }

}
