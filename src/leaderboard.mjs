const SCORE_DOMAIN = "dodena_coronahunter";

function newRunId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function validScore(score) {
  return Number.isInteger(score) && score >= 0 && score <= 999999999;
}

function validRow(row) {
  return typeof row?.name === "string" && row.name.trim() && Array.from(row.name).length <= 64 &&
    validScore(row.score) &&
    Number.isInteger(row.level) && row.level >= 1 && row.level <= 9999;
}

// Die Rangfolge und der Spielername kommen ausschließlich von Home Assistant.
export class Leaderboard {
  constructor(card) {
    this.card = card;
    this.watch = null;
    this.bestWatch = null;
    this.best = 0;
    this.result = null;
  }

  get open() { return Boolean(this.watch); }

  get available() {
    return this.card.config.highscore && this.card.permission.allowed() && Boolean(this.hass?.user?.id) &&
      this.hass.config?.components?.includes?.(SCORE_DOMAIN) &&
      typeof this.hass.callWS === "function" &&
      typeof this.hass.connection?.subscribeMessage === "function";
  }

  bind(hass) {
    const wasAvailable = this.available;
    const changed = this.hass?.user?.id !== hass?.user?.id;
    const reconnect = this.hass?.connection !== hass?.connection;
    this.hass = hass;
    if (changed || reconnect) {
      this.stopBest();
      this.reset();
    } else if (wasAvailable !== this.available && this.card.game) {
      if (this.available) this.trackBest();
      else this.stopBest();
      if (this.open) this.show();
    }
  }

  acceptBest(score) {
    if (!validScore(score) || score <= this.best || !this.card.game || !this.available) return;
    this.best = score;
    this.card.refreshBest();
    this.card.update(false);
  }

  async trackBest() {
    if (this.bestWatch || !this.available) return;
    // Bei geschlossener Tabelle reicht die Punktzahl, ohne Spielernamen.
    const watch = {};
    this.bestWatch = watch;
    try {
      const stop = await this.hass.connection.subscribeMessage(score => {
        if (this.bestWatch === watch) this.acceptBest(score);
      }, { type: "dodena_coronahunter/subscribe", best_only: true });
      if (this.bestWatch === watch) watch.stop = stop;
      else await stop();
    } catch {
      // Bei einem Lesefehler liefert die geöffnete Tabelle weiterhin Platz 1.
      if (this.bestWatch === watch) this.bestWatch = null;
    }
  }

  stopBest() {
    const watch = this.bestWatch;
    this.bestWatch = null;
    this.best = 0;
    if (watch?.stop) Promise.resolve().then(watch.stop).catch(() => {});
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
      this.render([], "Für die Top 10 fehlt die Freigabe von Home Assistant.");
      return;
    }
    try {
      const stop = await this.hass.connection.subscribeMessage(rows => {
        if (this.watch !== watch || !this.available) return;
        if (!Array.isArray(rows) || rows.length > 10 || !rows.every(validRow)) {
          this.render([], "Die Rangliste ist ungültig.");
          return;
        }
        if (rows.length) this.acceptBest(rows[0].score);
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
