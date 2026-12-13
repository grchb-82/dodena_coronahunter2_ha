const SCORE_DOMAIN = "dodena_coronahunter";

function newRunId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function validRow(row) {
  return typeof row?.name === "string" && row.name.trim() && Array.from(row.name).length <= 64 &&
    Number.isInteger(row.score) && row.score >= 0 && row.score <= 999999999 &&
    Number.isInteger(row.level) && row.level >= 1 && row.level <= 9999;
}

// Die Rangfolge und der Spielername kommen ausschließlich von Home Assistant.
export class Leaderboard {
  constructor(card) {
    this.card = card;
    this.watch = null;
    this.result = null;
  }

  get open() { return Boolean(this.watch); }

  get available() {
    return this.card.config.highscore && Boolean(this.hass?.user?.id) &&
      this.hass.config?.components?.includes?.(SCORE_DOMAIN) &&
      typeof this.hass.callWS === "function" &&
      typeof this.hass.connection?.subscribeMessage === "function";
  }

  bind(hass) {
    const wasAvailable = this.available;
    const changed = this.hass?.user?.id !== hass?.user?.id;
    const reconnect = this.hass?.connection !== hass?.connection;
    this.hass = hass;
    if (changed) this.reset();
    if (this.open && (reconnect || wasAvailable !== this.available)) this.show();
  }

  reset() {
    this.close();
    this.result = null;
    this.card.el("retryScore").hidden = true;
  }

  finish(game) {
    if (!this.available || this.result) return;
    this.result = { score: game.score, level: game.level };
    this.save();
  }

  async save() {
    const result = this.result;
    if (!result || result.saving || result.saved || !this.available) return;
    result.saving = true;
    const retry = this.card.el("retryScore");
    retry.hidden = true;
    try {
      // Bei einem erneuten Versuch dieselbe Partie nie zweimal werten.
      result.id ??= newRunId();
      await this.hass.callWS({
        type: "dodena_coronahunter/submit", run_id: result.id, score: result.score, level: result.level
      });
      result.saved = true;
    } catch {
      if (this.result === result) retry.hidden = false;
    } finally {
      result.saving = false;
    }
  }

  async show() {
    this.close();
    const watch = {};
    this.watch = watch;
    const panel = this.card.el("scores");
    panel.hidden = false;
    panel.scrollTop = 0;
    this.render([], "Rangliste wird geladen …");
    if (!this.available) {
      this.render([], "Für die gemeinsame Top 10 muss die Integration DODENA CoronaHunter in Home Assistant eingerichtet sein.");
      return;
    }
    try {
      const stop = await this.hass.connection.subscribeMessage(rows => {
        if (this.watch !== watch) return;
        if (!Array.isArray(rows) || rows.length > 10 || !rows.every(validRow)) {
          this.render([], "Die Rangliste ist ungültig.");
          return;
        }
        this.render(rows, rows.length ? "" : "Noch keine Partien. Spiele eine Runde bis zum Ende.");
      }, { type: "dodena_coronahunter/subscribe" });
      if (this.watch === watch) watch.stop = stop;
      else await stop();
    } catch {
      if (this.watch === watch) this.render([], "Verbindung zur Rangliste fehlgeschlagen. Öffne sie erneut.");
    }
  }

  close() {
    const watch = this.watch;
    if (!watch) return;
    this.watch = null;
    this.card.el("scores").hidden = true;
    this.render([], "");
    if (watch.stop) Promise.resolve().then(watch.stop).catch(() => {});
  }

  render(rows, message) {
    const card = this.card;
    card.el("scoreStatus").textContent = message;
    card.el("scoreStatus").hidden = !message;
    card.el("scoreTable").hidden = !rows.length;
    for (let i = 0; i < 10; i++) {
      const row = rows[i];
      card.el("rank" + i).hidden = !row;
      const name = card.el("player" + i);
      name.title = name.textContent = row?.name ?? "";
      card.el("level" + i).textContent = row ? String(row.level) : "";
      card.el("points" + i).textContent = row ? String(row.score) : "";
    }
  }
}
