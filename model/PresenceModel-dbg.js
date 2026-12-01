sap.ui.define(["sap/ui/model/json/JSONModel"], function (JSONModel) {
  "use strict";

  const ACTIVITY_EXPIRY_MS = 5_000;

  /** Estado efêmero vindo do WebSocket: quem está online e o que cada pessoa está fazendo em cada conversa. */
  class PresenceModel extends JSONModel {
    selfId = "";
    activityTimers = new Map();
    changeListeners = new Set();
    lastSeen = new Map();
    constructor() {
      super({
        online: {},
        activity: {}
      });
      this.setDefaultBindingMode("OneWay");
    }
    setSelf(userId) {
      this.selfId = userId;
    }
    onPresenceChange(listener) {
      this.changeListeners.add(listener);
      return () => this.changeListeners.delete(listener);
    }
    isOnline(userId) {
      return !!this.getOnline()[userId];
    }

    /** Atividade de cada pessoa na conversa (userId -> typing | recording | uploading). */
    getActivities(conversationId) {
      const activity = this.getProperty("/activity");
      return activity?.[conversationId] ?? {};
    }
    setSnapshot(onlineUserIds) {
      this.setProperty("/online", Object.fromEntries(onlineUserIds.map(id => [id, true])));
      this.emitChange();
    }

    /** Último "visto por último" conhecido (do evento ou de uma leitura de /People). */
    getLastSeen(userId) {
      return this.lastSeen.get(userId);
    }
    rememberLastSeen(userId, lastSeenAt) {
      if (lastSeenAt) {
        this.lastSeen.set(userId, lastSeenAt);
      }
    }
    setUserOnline(userId, isOnline, lastSeenAt = null) {
      const online = {
        ...this.getOnline()
      };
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
    markActivity(conversationId, userId, activity) {
      if (userId === this.selfId) {
        return;
      }
      const key = `${conversationId}:${userId}`;
      const activities = this.getActivities(conversationId);
      window.clearTimeout(this.activityTimers.get(key));
      this.activityTimers.set(key, window.setTimeout(() => this.clearActivity(conversationId, userId), ACTIVITY_EXPIRY_MS));
      if (activities[userId] !== activity) {
        this.setActivities(conversationId, {
          ...activities,
          [userId]: activity
        });
      }
    }
    clearActivity(conversationId, userId) {
      const key = `${conversationId}:${userId}`;
      const activities = {
        ...this.getActivities(conversationId)
      };
      window.clearTimeout(this.activityTimers.get(key));
      this.activityTimers.delete(key);
      delete activities[userId];
      this.setActivities(conversationId, activities);
    }
    destroy() {
      this.activityTimers.forEach(timer => window.clearTimeout(timer));
      this.activityTimers.clear();
      super.destroy();
    }
    getOnline() {
      return this.getProperty("/online") ?? {};
    }
    setActivities(conversationId, activities) {
      const all = {
        ...(this.getProperty("/activity") ?? {})
      };
      if (Object.keys(activities).length) {
        all[conversationId] = activities;
      } else {
        delete all[conversationId];
      }
      this.setProperty("/activity", all);
      this.emitChange();
    }
    emitChange() {
      this.changeListeners.forEach(listener => listener());
    }
  }
  return PresenceModel;
});
//# sourceMappingURL=PresenceModel-dbg.js.map
