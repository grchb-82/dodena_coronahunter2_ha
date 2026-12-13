// Home Assistant entscheidet für das angemeldete Konto. Ohne gültige
// Freigabe bleiben sämtliche Eingabewege gesperrt.
export class PlayPermission {
  constructor(card) {
    this.card = card;
    this.session = null;
    this.timer = null;
  }

  bind(hass) {
    const changed = this.hass?.user?.id !== hass?.user?.id ||
      this.hass?.connection !== hass?.connection;
    this.hass = hass;
    if (changed && this.card.listeners) this.connect();
  }

  connect() {
    this.stop();
    const connection = this.hass?.connection;
    if (!this.hass?.user?.id || !connection?.subscribeMessage || !this.hass.callWS) return;
    const session = { connection, offline: connection.connected === false };
    this.session = session;
    session.disconnected = () => {
      if (this.session !== session) return;
      session.offline = true;
      this.deny("unavailable");
    };
    session.ready = () => {
      if (this.session === session && session.offline) this.connect();
    };
    connection.addEventListener?.("disconnected", session.disconnected);
    connection.addEventListener?.("ready", session.ready);
    if (!session.offline) {
      this.card.lock("checking");
      this.subscribe(session);
    }
  }

  async subscribe(session) {
    try {
      const stop = await session.connection.subscribeMessage(state => {
        if (this.session !== session || session.offline) return;
        this.receive(session, state);
      }, { type: "dodena_coronahunter/access" });
      if (this.session !== session) await stop();
      else session.stop = stop;
    } catch {
      if (this.session === session) this.deny("unavailable");
    }
  }

  receive(session, status) {
    if (status?.state === "bedtime") {
      this.deny("bedtime");
      return;
    }
    const ttl = status?.valid_ms;
    if (status?.state !== "allowed" || !Number.isInteger(ttl) || ttl <= 0 || ttl > 35000) {
      this.deny("unavailable");
      return;
    }
    clearTimeout(this.timer);
    // Die kürzere der beiden Fristen gilt auch bei Standby und Uhrkorrektur.
    session.until = performance.now() + ttl;
    session.wallUntil = Date.now() + ttl;
    this.timer = setTimeout(() => {
      if (this.session === session) this.deny("unavailable");
    }, ttl);
    if (!this.card.game && !session.loading) this.prepare(session);
  }

  async prepare(session) {
    const ticket = {};
    session.loading = ticket;
    this.card.lock("loading");
    try {
      const media = await this.hass.callWS({ type: "dodena_coronahunter/media" });
      if (session.loading !== ticket || !this.allowed()) return;
      const graphics = await this.card.decode(media.images);
      if (session.loading !== ticket || !this.allowed()) return;
      this.card.unlock(graphics, media.sounds);
    } catch {
      if (session.loading === ticket && this.session === session) this.deny("unavailable");
    } finally {
      if (session.loading === ticket) session.loading = null;
    }
  }

  allowed() {
    const session = this.session;
    if (!session?.until || session.offline) return false;
    if (session.connection.connected === false || performance.now() >= session.until ||
        Date.now() >= session.wallUntil) {
      this.deny("unavailable");
      return false;
    }
    return true;
  }

  deny(reason) {
    clearTimeout(this.timer);
    if (this.session) {
      this.session.until = 0;
      this.session.loading = null;
    }
    this.card.lock(reason);
  }

  stop() {
    const previous = this.session;
    this.deny("unavailable");
    this.session = null;
    if (!previous) return;
    previous.connection.removeEventListener?.("disconnected", previous.disconnected);
    previous.connection.removeEventListener?.("ready", previous.ready);
    if (previous.stop) Promise.resolve().then(previous.stop).catch(() => {});
  }
}
