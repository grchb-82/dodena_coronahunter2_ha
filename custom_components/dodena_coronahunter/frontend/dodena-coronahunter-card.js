/*! DODENA CoronaHunter v0.1.4 | Port von CoronaHunter 2 */
(() => {
"use strict";

// ----- geometry.mjs -----
// Weltkoordinaten bezeichnen wie in pygame.Rect die linke obere Ecke.
const WIDTH = 256, HEIGHT = 224, TOP = 20, STEP = 1 / 60;
const clamp = (n, min, max) => Math.max(min, Math.min(n, max));

function sprite(key, x, y, w, h) {
  return { key, x, y, w, h, vx: 0, vy: 0 };
}

function intersects(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w &&
         a.y < b.y + b.h && b.y < a.y + a.h;
}

// Nur im überlappenden Rechteck nach zwei deckenden Pixeln suchen.
// Beide Masken verwenden die gleiche Alphagrenze wie pygame.mask.from_surface.
function masksTouch(a, b, masks) {
  const ax = Math.floor(a.x), ay = Math.floor(a.y);
  const bx = Math.floor(b.x), by = Math.floor(b.y);
  const x0 = Math.max(ax, bx), x1 = Math.min(ax + a.w, bx + b.w);
  const y0 = Math.max(ay, by), y1 = Math.min(ay + a.h, by + b.h);
  if (x1 <= x0 || y1 <= y0) return false;
  const ma = masks[a.key], mb = masks[b.key];
  for (let y = y0; y < y1; y++) {
    let i = (y - ay) * a.w + x0 - ax;
    let j = (y - by) * b.w + x0 - bx;
    for (let x = x0; x < x1; x++, i++, j++) {
      if (ma[i] && mb[j]) return true;
    }
  }
  return false;
}

function drift(obj) {
  obj.x += obj.vx * STEP;
  obj.y += obj.vy * STEP;
  if (obj.y < TOP || obj.y > HEIGHT - obj.h) {
    obj.y = clamp(obj.y, TOP, HEIGHT - obj.h);
    obj.vy *= -1;
  }
}

function steer(player, input, boosted) {
  const acceleration = boosted ? 3000 : 350;
  const drag = boosted ? 10 : 2;
  const limit = boosted ? 800 : 250;
  for (const axis of ["x", "y"]) {
    const min = axis === "x" ? 0 : TOP;
    const max = axis === "x" ? WIDTH - player.w : HEIGHT - player.h;
    const speed = "v" + axis;
    if (input.target) {
      // Relatives Ziehen hält den Finger aus der Sichtlinie des Schiffs.
      const distance = input.target[axis] - player[axis];
      const step = clamp(distance, -(boosted ? 300 : 175) * STEP, (boosted ? 300 : 175) * STEP);
      player[speed] = step / STEP;
      player[axis] += step;
    } else {
      const force = (input[axis] || 0) * acceleration - player[speed] * drag;
      player[speed] = clamp(player[speed] + force * STEP, -limit, limit);
      player[axis] += player[speed] * STEP + force * STEP ** 2 / 2;
    }
    const bounded = clamp(player[axis], min, max);
    if (bounded !== player[axis]) player[speed] = 0;
    player[axis] = bounded;
  }
}

// ----- game.mjs -----
const ENEMY = {
  virus: { size: 32, hp: 20, points: 10, leak: 1 },
  virus2: { size: 34, hp: 50, points: 50, leak: 2 },
  level_10_boss: { size: 64, points: 500, leak: 0 }
};
const AMMO = {
  3: { damage: 8, delay: 0.15, limit: 2, strength: 1.05, rate: 0.90 },
  4: { damage: 10, delay: 0.20, limit: 4, strength: 1.075, rate: 0.975 },
  5: { damage: 12, delay: 0.25, limit: 6, strength: 1.1, rate: 0.95 }
};

function heartSprite(life) {
  const whole = Math.floor(life / 10), fraction = life % 10;
  if (fraction > 5) return (whole + 1) + "hearts";
  const suffix = fraction > 2 ? "6" : fraction > 0 ? "3" : "";
  return whole + suffix + "hearts";
}

// Spielzeit in festen 60-Hz-Schritten. Keine Abhängigkeit von DOM, Uhr oder HA.
class Game {
  constructor({ contact, emit = () => {}, random = Math.random, best = 0 }) {
    this.contact = contact;
    this.emit = emit;
    this.random = random;
    this.best = best;
    this.status = "title";
    this.score = 0;
  }

  start() {
    this.player = sprite("new_player", 0, HEIGHT / 2 - 9, 32, 18);
    this.shield = sprite("shield", -4, this.player.y - 4, 40, 26);
    this.shieldOn = this.boost = false;
    this.energy = 20;
    this.life = 30; // Zehntelherzen vermeiden Rundungsfehler bei Infektionen.
    this.immune = 0;
    this.score = 0;
    this.record = false;
    this.milestone = this.interval = 3000;
    this.tick = this.phaseStart = this.lastShot = 0;
    this.lastNormal = this.lastIron = this.lastPower = 0;
    this.level = 1;
    this.speed = 12;
    this.maxNormal = 4;
    this.ironPeriod = 10;
    this.bossHP = 500;
    this.enemies = [];
    this.shots = [];
    this.effects = [];
    this.power = null;
    this.phase = "wave";
    this.status = "playing";
    this.resetAmmo();
    this.emit("start");
  }

  resetAmmo() {
    this.ammo = 1;
    this.damage = 6;
    this.delay = 0.3;
    this.limit = 2;
    this.dual = false;
    this.shotSpeed = 300;
  }

  get age() { return this.tick - this.phaseStart; }

  pause(on = true) {
    if (on && this.status === "playing") this.status = "paused";
    else if (!on && this.status === "paused") this.status = "playing";
    else return;
    this.boost = false;
    this.emit(on ? "pause" : "unpause");
  }

  toggleShield() {
    if (this.status === "playing" && this.energy > 0 && this.phase !== "break") {
      this.shieldOn = !this.shieldOn;
    }
  }

  consume(amount) {
    this.energy = Math.max(0, this.energy - amount);
    if (this.energy < 1e-8) {
      this.energy = 0;
      this.boost = this.shieldOn = false;
    }
  }

  award(points) {
    this.score += points;
    if (this.life < 50 && this.score >= this.milestone) {
      this.life = Math.min(50, this.life + 10);
      this.milestone += this.interval;
      this.interval *= 1.5;
      this.emit("life");
    }
    if (this.score > this.best) {
      this.best = this.score;
      if (!this.record) this.emit("hs");
      this.record = true;
      this.emit("record", this.best);
    }
  }

  fire() {
    if ((this.tick - this.lastShot) * STEP + 1e-9 < this.delay ||
        this.shots.length + 1 > this.limit) return;
    const p = this.player;
    for (const offset of this.dual ? [-5, 5] : [0]) {
      const shot = sprite("vaccine" + this.ammo, p.x + 24, p.y + 8 + offset, 16, 3);
      shot.vx = this.shotSpeed;
      this.shots.push(shot);
    }
    this.lastShot = this.tick;
    this.emit("shot");
  }

  collect(type) {
    if (type <= 2) {
      const dual = type === 2;
      if (dual === this.dual) this.shotSpeed *= 1.1;
      this.dual = dual;
    } else if (type === 6) {
      this.energy += 20;
    } else {
      const data = AMMO[type];
      if (type === this.ammo) {
        this.damage *= data.strength;
        this.delay *= data.rate;
        this.limit *= 1.1;
      } else {
        this.damage = data.damage;
        this.delay = data.delay;
        this.limit = data.limit;
      }
      this.ammo = type;
    }
    this.power = null;
    this.emit("pup2");
  }

  randomInt(min, max) {
    return min + Math.floor(this.random() * (max - min + 1));
  }

  spawnEnemy(key) {
    const data = ENEMY[key];
    const y = this.randomInt(TOP, HEIGHT - data.size);
    const enemy = sprite(key, WIDTH, y, data.size, data.size);
    enemy.hp = data.hp ?? this.bossHP;
    enemy.repel = 0;
    if (key === "level_10_boss") {
      enemy.boss = true;
      this.targetPlayer(enemy);
    } else {
      const iron = key === "virus2";
      enemy.vx = -this.speed * (iron ? 0.4 : 1);
      enemy.vy = this.speed * (iron ? 1.6 : 1) * (this.random() * 2 - 1);
    }
    this.enemies.push(enemy);
    return enemy;
  }

  spawn() {
    if (this.phase === "wave") {
      if (!this.power && this.tick - this.lastPower >= 1200) {
        const type = this.randomInt(1, 6);
        this.power = sprite("pup_ammo" + type, WIDTH, this.randomInt(TOP, HEIGHT - 32), 16, 16);
        Object.assign(this.power, { type, hp: 2, ttl: 1080, vx: -10, vy: this.random() * 20 - 10 });
        this.lastPower = this.tick;
        this.emit("pup1");
      }
      if (this.tick - this.lastNormal >= 30 &&
          this.enemies.filter(e => e.key === "virus").length < this.maxNormal) {
        this.spawnEnemy("virus");
        this.lastNormal = this.tick;
      }
      if (this.tick - this.lastIron >= this.ironPeriod * 60) {
        this.spawnEnemy("virus2");
        this.lastIron = this.tick;
      }
    } else if (this.phase === "boss" && this.tick - this.lastIron >= 180 &&
               this.enemies.filter(e => !e.boss).length <= this.level / 5) {
      this.spawnEnemy("virus2");
      this.lastIron = this.tick;
    }
  }

  targetPlayer(enemy) {
    enemy.tx = this.player.x + 16 - 32;
    enemy.ty = clamp(this.player.y + 9 - 32, TOP, HEIGHT - 64);
    enemy.retarget = this.tick + 120;
  }

  moveEnemy(enemy) {
    if (enemy.repel > 0) {
      enemy.repel--;
      const dx = enemy.x + enemy.w / 2 - this.player.x - 16;
      const dy = enemy.y + enemy.h / 2 - this.player.y - 9;
      const distance = Math.hypot(dx, dy) || 1;
      // Rechts Platz für einen zurückgestoßenen Gegner lassen, damit der
      // Schild am Rand nicht in jedem Frame dasselbe Virus berührt.
      enemy.x = Math.min(WIDTH + 8, enemy.x + dx / distance * enemy.push * STEP);
      enemy.y = clamp(enemy.y + dy / distance * enemy.push * STEP, TOP, HEIGHT - enemy.h);
    } else if (enemy.boss) {
      if (this.tick >= enemy.retarget) this.targetPlayer(enemy);
      const dx = enemy.tx - enemy.x, dy = enemy.ty - enemy.y;
      const fraction = Math.min(1, this.speed * 0.5 * STEP / (Math.hypot(dx, dy) || 1));
      enemy.x += dx * fraction;
      enemy.y += dy * fraction;
    } else {
      drift(enemy);
    }
    if (!enemy.boss && enemy.x + enemy.w < 0) {
      enemy.dead = true;
      this.life = Math.max(0, this.life - ENEMY[enemy.key].leak);
    }
  }

  effect(x, y, organic = false) {
    this.effects.push({ x, y, organic, frame: 0 });
  }

  hit(enemy, damage) {
    enemy.hp -= damage;
    if (enemy.hp > 0 || enemy.dead) return;
    enemy.dead = true;
    this.award(Math.floor(ENEMY[enemy.key].points * this.speed / 10));
    if (enemy.boss) {
      for (const [x, y] of [[32,32], [16,16], [48,16], [16,48], [48,48]]) {
        this.effect(enemy.x + x, enemy.y + y);
      }
      this.bossHP *= 1.25;
      this.interval = Math.floor(this.interval * 1.33);
      this.phase = "clear";
      this.emit("boss_explosion");
    } else {
      this.effect(enemy.x + 16, enemy.y + 16, enemy.key === "virus");
      this.emit("hit");
    }
  }

  collide() {
    const p = this.player;
    for (const shot of this.shots) {
      const hits = this.enemies.filter(e => !e.dead && this.contact(shot, e));
      if (!hits.length) continue;
      shot.dead = true;
      this.emit("swoosh");
      // Ein Treffer kann wie in Pygame mehrere Viren derselben Gruppe treffen.
      for (const e of hits) if (e.key === hits[0].key) this.hit(e, this.damage);
    }
    if (!this.immune && this.shieldOn) {
      for (const key of Object.keys(ENEMY)) {
        const contacts = this.enemies.filter(e => !e.dead && e.key === key && this.contact(this.shield, e));
        if (!contacts.length) continue;
        this.consume(1);
        this.emit("shield_hit");
        for (const e of contacts) {
          this.hit(e, 5);
          if (!e.boss) {
            e.repel = 60;
            e.push = Math.max(30, Math.hypot(p.vx, p.vy) * 1.1);
          }
        }
        if (!this.shieldOn) break;
      }
    } else if (!this.immune) {
      const enemy = this.enemies.find(e => !e.dead && this.contact(p, e));
      if (enemy) {
        this.life = Math.max(0, this.life - 10);
        this.immune = 180;
        this.resetAmmo();
        this.effect(p.x + 15, p.y + 7);
        this.emit("impact");
        if (enemy.boss) this.hit(enemy, 25);
        else enemy.dead = true;
      }
    }
    if (this.power && intersects(p, this.power)) this.collect(this.power.type);
    for (const shot of this.shots) {
      if (!this.power || shot.dead || !this.contact(shot, this.power)) continue;
      shot.dead = true;
      this.emit("swoosh");
      if (--this.power.hp === 0) {
        this.power = null;
        this.emit("impact");
        this.award(this.level * 80);
      }
    }
    this.shots = this.shots.filter(s => !s.dead);
    this.enemies = this.enemies.filter(e => !e.dead);
  }

  advanceLevel() {
    this.level++;
    this.speed += 5;
    this.phaseStart = this.tick;
    this.phase = this.level % 5 === 0 ? "boss" : "wave";
    this.emit("next_level");
    if (this.phase === "boss") {
      this.maxNormal++;
      this.ironPeriod *= 0.95;
      this.spawnEnemy("level_10_boss");
    }
  }

  step(input = {}) {
    if (this.status !== "playing") return;
    this.tick++;
    if (this.phase === "wave" && this.age >= 35 * 60) this.phase = "clear";
    if (this.phase === "break" && this.age >= 4 * 60) this.advanceLevel();
    this.boost = Boolean(input.boost && this.energy > 0 && this.phase !== "break");
    if (this.immune) this.immune--;
    steer(this.player, input, this.boost);
    this.shield.x = this.player.x - 4;
    this.shield.y = this.player.y - 4;
    if (this.phase === "wave" || this.phase === "boss") {
      this.consume(STEP * (Number(this.shieldOn) + (this.boost ? 2 / 3 : 0)));
    }
    this.effects = this.effects.filter(f => ++f.frame < (f.organic ? 30 : 25));
    for (const e of this.enemies) this.moveEnemy(e);
    for (const s of this.shots) s.x += s.vx * STEP;
    this.shots = this.shots.filter(s => s.x <= WIDTH);
    if (this.power) {
      drift(this.power);
      if (--this.power.ttl <= 0 || this.power.x < -16) this.power = null;
    }
    if (input.fire) this.fire();
    if (this.life > 0) this.collide();
    if (this.life <= 0) {
      this.status = "over";
      this.shieldOn = this.boost = false;
      this.emit(this.record ? "fanfare" : "game_over");
      return;
    }
    if (this.phase === "clear" && !this.enemies.length) {
      this.phase = "break";
      this.phaseStart = this.tick;
      this.award(this.level * 15);
      this.emit("level_complete");
    }
    this.spawn();
  }
}

// ----- records.mjs -----
// Fallback für Browser mit gesperrtem Speicher. Keine HA-Zugangsdaten speichern.
const sessionBest = new Map();
class Records {
  constructor(user) {
    this.key = "dodena.coronahunter.v1." + encodeURIComponent(user || "guest");
  }

  read() {
    const local = sessionBest.get(this.key) || 0;
    try {
      const saved = Number(window.localStorage.getItem(this.key));
      if (Number.isSafeInteger(saved) && saved > local) return saved;
    } catch { /* Die Sitzung bleibt spielbar. */ }
    return local;
  }

  write(score) {
    if (!Number.isSafeInteger(score) || score <= this.read()) return;
    sessionBest.set(this.key, score);
    try { window.localStorage.setItem(this.key, String(score)); } catch { /* Sitzung */ }
  }
}

// ----- access.mjs -----
// Home Assistant entscheidet für das angemeldete Konto. Ohne gültige
// Freigabe bleiben sämtliche Eingabewege gesperrt.
class PlayPermission {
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

// ----- leaderboard.mjs -----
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
class Leaderboard {
  constructor(card) {
    this.card = card;
    this.watch = null;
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
      this.render([], "Für die Top 10 fehlt die Freigabe von Home Assistant.");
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

// ----- audio.mjs -----
// Erst eine Nutzereingabe aktiviert Web Audio. Kurze Signale und Schleifen
// werden bei Bedarf dekodiert und nur für die Lebenszeit dieser Karte gehalten.
const LEVELS = { shot: 0.30, start: 0.4, hit: 0.7, swoosh: 0.7, music: 0.55, sparks: 0.5 };

class AudioBank {
  constructor(data) {
    this.data = data;
    this.enabled = true;
    this.ctx = null;
    this.cache = new Map();
    this.voices = new Set();
    this.loops = new Map();
    this.epoch = 0;
  }

  unlock() {
    if (!this.enabled) return;
    try {
      if (!this.ctx) {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) return;
        this.ctx = new Audio();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state !== "running") this.ctx.resume().catch(() => {});
    } catch { /* Auch ohne Audioausgabe bleibt das Spiel bedienbar. */ }
  }

  async play(key, loop = false) {
    const ctx = this.ctx, epoch = this.epoch;
    if (!ctx || !this.enabled || !this.data[key]) return;
    const token = {};
    if (loop) this.loops.set(key, token);
    try {
      if (!this.cache.has(key)) {
        const bytes = Uint8Array.from(atob(this.data[key]), c => c.charCodeAt(0));
        this.cache.set(key, ctx.decodeAudioData(bytes.buffer));
      }
      const buffer = await this.cache.get(key);
      if (epoch !== this.epoch || (loop && this.loops.get(key) !== token)) return;
      if (!loop && this.voices.size >= 16) this.stop(this.voices.values().next().value);
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      source.loop = loop;
      gain.gain.value = LEVELS[key] ?? 1;
      source.connect(gain);
      gain.connect(this.master);
      token.source = source;
      if (!loop) this.voices.add(token);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
        this.voices.delete(token);
      };
      source.start();
    } catch {
      this.cache.delete(key);
    }
  }

  stop(token) {
    try { token.source?.stop(); } catch { /* Bereits beendet. */ }
    this.voices.delete(token);
  }

  sync(g) {
    const active = this.enabled && this.ctx && g.status === "playing";
    this.toggleLoop("music", active && g.phase === "boss");
    this.toggleLoop("sparks", active && g.shieldOn);
  }

  toggleLoop(key, on) {
    if (on && !this.loops.has(key)) this.play(key, true);
    if (!on && this.loops.has(key)) {
      this.stop(this.loops.get(key));
      this.loops.delete(key);
    }
  }

  silence() {
    this.epoch++;
    for (const token of this.voices) this.stop(token);
    for (const token of this.loops.values()) this.stop(token);
    this.loops.clear();
  }

  dispose() {
    this.silence();
    this.cache.clear();
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}

// ----- display.mjs -----
let graphics;
function loadGraphics(encoded) {
  // Das Kartenmodul kann auf demselben Dashboard mehrfach vorkommen.
  if (!graphics) graphics = decodeGraphics(encoded).catch(error => {
    graphics = undefined;
    throw error;
  });
  return graphics;
}

async function decodeGraphics(encoded) {
  const images = {}, masks = {};
  const temp = document.createElement("canvas");
  const ctx = temp.getContext("2d", { willReadFrequently: true });
  await Promise.all(Object.entries(encoded).map(async ([name, data]) => {
    const img = new Image();
    img.src = "data:image/png;base64," + data;
    await img.decode();
    images[name] = img;
    if (!/^(new_player|shield|virus2?|level_10_boss|vaccine[1-5]|pup_ammo[1-6])$/.test(name)) return;
    temp.width = img.width;
    temp.height = img.height;
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
    const mask = new Uint8Array(img.width * img.height);
    for (let i = 0; i < mask.length; i++) mask[i] = pixels[i * 4 + 3] > 127 ? 1 : 0;
    masks[name] = mask;
  }));
  return { images, contact: (a, b) => masksTouch(a, b, masks) };
}

class Display {
  constructor(canvas, images) {
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.ctx.imageSmoothingEnabled = false;
    this.images = images;
  }

  draw(key, x, y) {
    this.ctx.drawImage(this.images[key], Math.floor(x), Math.floor(y));
  }

  number(value, x, places) {
    const digits = String(value).padStart(places, "0");
    if (digits.length > places) {
      this.small(value, x, 4);
      return;
    }
    for (const digit of digits) {
      this.draw("num" + digit, x, 1);
      x += 11;
    }
  }

  small(value, x, y = 14) {
    for (const digit of String(Math.ceil(value))) {
      this.ctx.drawImage(this.images.numbers_small, Number(digit) * 5, 0, 5, 5, x, y, 5, 5);
      x += 5;
    }
  }

  render(g, highscore) {
    const ctx = this.ctx;
    if (g.status === "title") {
      this.draw("title", 0, 0);
      // Originales Studiosignet, die Kartenversion steht in der Kopfleiste.
      ctx.drawImage(this.images.version, 180, 0, 70, 10, 178, HEIGHT - 14, 70, 10);
      return;
    }
    this.draw("back1", 0, 0);
    const visible = Math.floor(g.tick / 6) % 2 === 0;
    const paint = obj => this.draw(obj.key, obj.x, obj.y);
    if (!g.immune || visible) paint(g.player);
    for (const e of g.enemies) paint(e);
    for (const s of g.shots) paint(s);
    if (g.power && (g.power.ttl > 90 || visible)) paint(g.power);
    if (g.shieldOn && (g.energy > 1.5 || visible)) paint(g.shield);
    for (const fx of g.effects) {
      const prefix = fx.organic ? "virus1_ani_" : "explosion";
      this.draw(prefix + (1 + Math.floor(fx.frame / 5)), fx.x - 16, fx.y - 16);
    }
    this.draw(heartSprite(g.life), 5, 1);
    if (highscore) this.number(g.best, 75, 6);
    this.number(g.level, 155, 2);
    this.number(g.score, 185, 6);
    this.draw("energy", 5, 14);
    this.small(g.energy, 46);
    this.draw("damage_txt", 77, 14);
    this.small(g.damage, 117);
    const boss = g.enemies.find(e => e.boss);
    if (boss) {
      ctx.fillStyle = "#361637";
      ctx.fillRect(155, 14, 95, 5);
      ctx.fillStyle = "#f4334b";
      ctx.fillRect(156, 15, Math.ceil(93 * boss.hp / g.bossHP), 3);
    }
    if (g.status === "over") {
      ctx.fillStyle = "rgba(10, 12, 27, .45)";
      ctx.fillRect(0, 20, WIDTH, HEIGHT - 20);
      ctx.fillStyle = "#101928";
      ctx.fillRect(60, 76, 136, 72);
      ctx.fillStyle = "#b5f6e8";
      ctx.fillRect(62, 78, 132, 68);
      this.draw("game_over", 67, 81);
    }
  }
}

// ----- view.mjs -----
const paths = {
  help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4.5 2.6C12 12.5 12 13 12 14m0 3h.01"/>',
  sound: '<path d="M11 4 5 9H2v6h3l6 5zM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  muted: '<path d="M11 4 5 9H2v6h3l6 5zM16 9l6 6m-6 0 6-6"/>',
  full: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/>',
  shrink: '<path d="M9 4v5H4m11-5v5h5M4 15h5v5m6 0v-5h5"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="4"/>',
  play: '<path d="M6 4v16l13-8z" fill="currentColor"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  trophy: '<path d="M6 3h12v5a6 6 0 1 1-12 0zm0 2H2c0 5 1 6 5 6m11-6h4c0 5-1 6-5 6m-5 3v6m-4 1h8"/>',
  shield: '<path d="m12 2 8 3v6q0 7-8 11-8-4-8-11V5z"/>',
  boost: '<path d="M13 2 4 14h7l-1 8 10-13h-7z"/>',
  fire: '<circle cx="12" cy="12" r="7"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/><circle cx="12" cy="12" r="1"/>'
};

function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
}

function view(version, images) {
  const button = (id, label, name) =>
    '<button id="' + id + '" title="' + label + '" aria-label="' + label + '">' + icon(name) + '</button>';
  const items = ["Einzelschuss", "Doppelschuss", "Schnellfeuer · 8 Schaden",
    "Verstärkung · 10 Schaden", "Schwerer Treffer · 12 Schaden", "20 Energiepunkte"];
  const itemRows = items.map((name, i) =>
    '<img alt="" src="data:image/png;base64,' + images["pup_ammo" + (i + 1)] + '"><span>' + name + '</span>').join("");
  const ranks = Array.from({ length: 10 }, (_, i) => `<tr id="rank${i}" hidden>
    <th scope="row">${i + 1}</th><td id="player${i}" dir="auto"></td>
    <td id="level${i}"></td><td id="points${i}"></td></tr>`).join("");
  // Ausschließlich statische Texte und die eingebetteten, geprüften Bilddaten.
  return `
    <ha-card>
      <section class="shell" aria-label="DODENA CoronaHunter">
        <div class="console">
          <header>
            <div class="brand">
              <img alt="" src="data:image/png;base64,${images.virus}">
              <div><b>DODENA</b><small>v${version}</small></div>
            </div>
            <div class="tools">
              ${button("pause", "Pause", "pause")}
              ${button("help", "Spielhilfe", "help")}
              ${button("sound", "Ton ausschalten", "sound")}
              ${button("full", "Vollbild", "full")}
            </div>
          </header>
          <div class="stage">
            <canvas width="256" height="224" tabindex="0" aria-label="CoronaHunter 2 · Spiel starten mit Leertaste"></canvas>
            <div id="loading" role="status">Spiel wird geladen …</div>
            <div id="gate" class="overlay" hidden>
              <div>
                <svg viewBox="0 0 32 32" width="44" height="44" aria-hidden="true">
                  <path d="M25 21A12 12 0 0 1 11 5a12 12 0 1 0 14 16Z" fill="currentColor"/>
                  <path d="M22 4v8m-4-4h8m1 6v4m-2-2h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                </svg>
                <h2 id="gateTitle"></h2>
                <p id="gateText"></p>
              </div>
            </div>
            <div id="notice" class="meta" hidden></div>
            <button id="retryScore" hidden>Top 10 · Erneut senden</button>
            <div id="scores" class="overlay" role="region" tabindex="0" aria-labelledby="scoreTitle" hidden>
              <div class="bar">
                <div><h2 id="scoreTitle">Top 10</h2><small>Beste Partien · Home Assistant</small></div>
                ${button("closeScores", "Rangliste schließen", "close")}
              </div>
              <p id="scoreStatus" role="status"></p>
              <table id="scoreTable" aria-labelledby="scoreTitle" hidden>
                <thead><tr><th scope="col">#</th><th scope="col">Spieler</th>
                  <th scope="col">Level</th><th scope="col">Punkte</th></tr></thead>
                <tbody>${ranks}</tbody>
              </table>
            </div>
            <div id="menu" class="overlay" hidden>
              <div class="panel">
                <h2>Pause</h2>
                <div id="summary"></div>
                <button id="resume" class="primary">${icon("play")}Weiterspielen</button>
                <button id="restart">Neu starten</button>
                <button id="quit">Zum Titelbild</button>
              </div>
            </div>
            <div id="tips" class="overlay" hidden>
              <article>
                <div class="bar"><h2>So spielst du</h2>${button("close", "Hilfe schließen", "close")}</div>
                <p>Halte die Viren auf. Jedes Virus, das links entkommt, kostet dich einen Teil eines Herzens. In jedem fünften Level verfolgt dich ein Boss.</p>
                <p id="dragTip"></p>
                <p><b>Tastatur</b> · Pfeile oder WASD zum Steuern, Leertaste zum Feuern. Strg schaltet den Schild um. Halte Alt für den Boost. Mit P oder Esc pausierst du.</p>
                <p id="padTip"><b>Gamepad</b> · Linker Stick oder Steuerkreuz, A für Feuer, X für Schild, B für Boost und Start für Pause.</p>
                <p><b>Power-ups</b> · Sammle sie ein oder triff sie zweimal für Bonuspunkte. Gleiche Munition verstärkt den Effekt. Schild und Boost teilen sich die Energie.</p>
                <div class="items">${itemRows}</div>
              </article>
            </div>
          </div>
          <footer>
            <div class="ready">
              <div class="record">${icon("trophy")}<span id="recordLabel">BESTWERT<strong id="best">000000</strong></span></div>
              <button id="ranking" aria-controls="scores" aria-expanded="false" hidden>${icon("trophy")}Top 10</button>
              <button id="start" class="primary" disabled>${icon("play")}<span>Spiel starten</span></button>
            </div>
            <div class="actions" hidden>
              <button id="shield" aria-pressed="false">${icon("shield")}Schild</button>
              <button id="boost" aria-pressed="false">${icon("boost")}Boost</button>
              <button id="fire" class="primary">${icon("fire")}Feuer</button>
            </div>
          </footer>
          <div id="announce" class="live" role="status" aria-live="polite"></div>
        </div>
      </section>
    </ha-card>
    <dialog aria-label="CoronaHunter im Vollbild"></dialog>`;
}

// ----- controls.mjs -----
const PLAY_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowLeft", "ArrowRight",
  "ArrowUp", "ArrowDown", "Space", "ControlLeft", "AltLeft", "ShiftLeft", "ShiftRight"]);

function capturePointer(element, id) {
  try { element.setPointerCapture?.(id); }
  catch { /* Bei fehlender Unterstützung übernimmt das Fenster die Freigabe. */ }
}

function primaryButton(event) {
  return event.button === 0 || (event.pointerType === "touch" && event.button === -1);
}

class Controls {
  constructor(card) {
    this.card = card;
    this.keys = new Set();
    this.holds = new Map();
    this.buttons = [];
    this.touchSeen = false;
    this.reset();
  }

  reset() {
    this.keys.clear();
    this.holds.clear();
    this.drag = null;
    this.fireUntil = -1;
    this.queuedByMouse = false;
    this.boostUntil = -1;
    this.pad = {};
    this.currentPad = null;
  }

  connect(signal) {
    const card = this.card, canvas = card.canvas;
    const listen = (target, type, fn) => target.addEventListener(type, fn, { signal });
    listen(card.shadowRoot, "keydown", e => this.key(e, true));
    listen(card.shadowRoot, "keyup", e => this.key(e, false));
    // Ein Touchstart kann nach dem ersten als Maus gemeldeten Pointerdown eintreffen.
    listen(card.shadowRoot, "touchstart", () => {
      this.touchSeen = true;
      if (this.queuedByMouse) this.fireUntil = -1;
    });
    listen(canvas, "pointerdown", e => {
      if (!primaryButton(e) || !card.game || this.drag) return;
      if (card.game.status !== "playing") return;
      e.preventDefault();
      card.focusGame();
      card.audio.unlock();
      capturePointer(canvas, e.pointerId);
      const p = card.game.player;
      const mouse = e.pointerType === "mouse" && !e.sourceCapabilities?.firesTouchEvents && this.mouseOnly;
      this.drag = { id: e.pointerId, mouse, fromX: e.clientX, fromY: e.clientY,
        x: p.x, y: p.y, target: { x: p.x, y: p.y } };
      if (this.mouseAutofire) this.queueFire("mouse");
    });
    listen(canvas, "pointermove", e => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      d.target.x = clamp(d.x + (e.clientX - d.fromX) * WIDTH / rect.width, 0, WIDTH - 32);
      d.target.y = clamp(d.y + (e.clientY - d.fromY) * HEIGHT / rect.height, TOP, HEIGHT - 18);
    });
    for (const action of ["shield", "boost", "fire"]) {
      const button = card.el(action);
      listen(button, "contextmenu", e => e.preventDefault());
      listen(button, "pointerdown", e => {
        if (!primaryButton(e) || button.disabled || card.game?.status !== "playing") return;
        e.preventDefault();
        capturePointer(button, e.pointerId);
        this.hold(action, e.pointerId);
      });
      // Manche WebViews melden weitere Finger nur als Touch-Ereignisse.
      listen(button, "touchstart", e => {
        if (button.disabled || card.game?.status !== "playing") return;
        e.preventDefault();
        for (const touch of Array.from(e.changedTouches)) {
          if (touch.target && !button.contains(touch.target)) continue;
          this.hold(action, "touch:" + touch.identifier);
        }
      });
      listen(button, "click", e => {
        // Physische Kontakte wurden bereits beim Aufsetzen verarbeitet.
        if (e.detail !== 0 || e.pointerType || button.disabled || card.game?.status !== "playing") return;
        this.activate(action, true);
      });
    }
    const release = e => {
      this.holds.delete(e.pointerId);
      if (this.drag?.id !== e.pointerId) return;
      this.drag = null;
      if (card.game?.player) card.game.player.vx = card.game.player.vy = 0;
    };
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
      listen(card.shadowRoot, event, release);
      if (event !== "lostpointercapture") listen(window, event, release);
    }
    const releaseTouches = e => {
      for (const touch of Array.from(e.changedTouches)) this.holds.delete("touch:" + touch.identifier);
    };
    for (const event of ["touchend", "touchcancel"]) listen(card.shadowRoot, event, releaseTouches);
    listen(canvas, "contextmenu", e => e.preventDefault());
  }

  hold(action, id) {
    // Pro Taste genau eine Ereignisquelle verwenden. Dieselbe Berührung
    // kann sowohl pointerdown als auch touchstart auslösen.
    let held = false;
    for (const [otherId, otherAction] of this.holds) {
      if (otherAction !== action) continue;
      if (typeof otherId !== typeof id) return;
      held = true;
    }
    this.holds.set(id, action);
    if (!held) this.activate(action);
  }

  activate(action, keyboard = false) {
    const card = this.card;
    if (card.shadowRoot.activeElement !== card.canvas) card.focusGame();
    card.audio.unlock();
    if (action === "shield") card.game.toggleShield();
    if (action === "fire") this.queueFire();
    if (action === "boost") this.boostUntil = card.game.tick + (keyboard ? 18 : 1);
  }

  get mouseOnly() {
    // Bei gemischten oder fehlenden Geräteangaben steuert das Spielfeld nur.
    return !this.touchSeen && navigator.maxTouchPoints === 0 &&
      !navigator.userAgentData?.mobile &&
      window.matchMedia?.("(hover: hover) and (pointer: fine)")?.matches === true &&
      window.matchMedia?.("(any-pointer: coarse)")?.matches === false;
  }

  get mouseAutofire() {
    return this.drag?.mouse && !this.touchSeen && this.card.config.autofire;
  }

  queueFire(source = "manual") {
    const g = this.card.game;
    this.queuedByMouse = source === "mouse";
    this.fireUntil = g.tick + Math.ceil(g.delay * 60) + 1;
    this.fireStamp = g.lastShot;
  }

  key(e, down) {
    const card = this.card, game = card.game;
    if (!game || e.metaKey || e.isComposing) return;
    if (!down) {
      this.keys.delete(e.code);
      if (PLAY_KEYS.has(e.code)) e.stopPropagation();
      return;
    }
    const atCanvas = e.target === card.canvas;
    const escape = e.code === "Escape";
    if (!atCanvas && !escape && e.code !== "KeyP") return;
    if (escape || e.code === "KeyP") {
      e.stopPropagation();
      e.preventDefault();
      if (e.repeat) return;
      if (card.board.open) card.toggleScores();
      else if (card.help) card.toggleHelp();
      else if (game.status === "playing" || game.status === "paused") card.togglePause();
      else if (card.big) card.toggleFull();
      else if (game.status === "over") card.title();
      return;
    }
    if (card.help || card.board.open) return;
    if ((e.code === "Enter" || e.code === "Space") && game.status !== "playing") {
      e.stopPropagation();
      e.preventDefault();
      if (!e.repeat) game.status === "paused" ? card.togglePause() : card.start();
      return;
    }
    if (game.status !== "playing" || !PLAY_KEYS.has(e.code)) return;
    e.stopPropagation();
    e.preventDefault();
    if (e.repeat) return;
    card.audio.unlock();
    this.keys.add(e.code);
    if (e.code === "ControlLeft") game.toggleShield();
    if (e.code === "Space") this.queueFire();
  }

  poll() {
    const card = this.card;
    if (!card.config.gamepad || !card.shadowRoot.activeElement || card.help || card.board.open) return;
    let pad;
    try { pad = Array.from(navigator.getGamepads?.() || []).find(p => p?.connected); }
    catch { /* Nicht jede WebView unterstützt die Gamepad-API. */ }
    this.currentPad = pad;
    if (!pad) {
      this.pad = {};
      this.buttons = [];
      return;
    }
    const buttons = pad.buttons.map(b => b.pressed);
    const pressed = i => buttons[i] && !this.buttons[i];
    const axis = i => Math.abs(pad.axes[i]) > 0.15 ? pad.axes[i] : 0;
    const status = card.game.status;
    if (pressed(9) || pressed(6) || (status !== "playing" && pressed(0))) {
      if (status === "title" || status === "over") card.start();
      else card.togglePause();
    } else if (status === "playing" && pressed(2)) card.game.toggleShield();
    this.buttons = buttons;
    this.pad = {
      x: buttons[14] ? -1 : buttons[15] ? 1 : axis(0),
      y: buttons[12] ? -1 : buttons[13] ? 1 : axis(1),
      boost: buttons[1], fire: buttons[0]
    };
  }

  rumble(event) {
    const effect = { hit: [100, 1, 0], impact: [500, 0, 1], boss_explosion: [1000, 1, 1] }[event];
    const motor = this.currentPad?.vibrationActuator;
    if (!effect || !motor?.playEffect) return;
    const [duration, weakMagnitude, strongMagnitude] = effect;
    try {
      motor.playEffect("dual-rumble", { duration, weakMagnitude, strongMagnitude })?.catch(() => {});
    } catch { /* Optionales Controller-Feedback. */ }
  }

  read() {
    const g = this.card.game, pad = this.pad;
    const key = (...codes) => codes.some(c => this.keys.has(c));
    const held = action => Array.from(this.holds.values()).includes(action);
    return {
      x: (key("ArrowRight", "KeyD") - key("ArrowLeft", "KeyA")) || pad.x || 0,
      y: (key("ArrowDown", "KeyS") - key("ArrowUp", "KeyW")) || pad.y || 0,
      target: this.drag?.target,
      boost: key("AltLeft", "ShiftLeft", "ShiftRight") || pad.boost || held("boost") || g.tick < this.boostUntil,
      fire: Boolean(key("Space") || pad.fire || held("fire") || this.mouseAutofire ||
        (g.tick < this.fireUntil && g.lastShot === this.fireStamp))
    };
  }
}

// ----- card.mjs -----
const TAG = "dodena-coronahunter-card";
const DEFAULTS = { sound: true, highscore: true, fullscreen: true, autofire: true, gamepad: true };
const LABELS = {
  sound: "Ton beim Start", highscore: "Bestwert und gemeinsame Top 10 aktivieren",
  fullscreen: "Vollbildtaste anzeigen", autofire: "Maus-Autofeuer auf Geräten ohne Touchscreen",
  gamepad: "Gamepad unterstützen"
};

function settings(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("Ungültige Kartenkonfiguration.");
  const result = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) {
    if (config[key] === undefined) continue;
    if (typeof config[key] !== "boolean") throw new Error(key + " muss true oder false sein.");
    result[key] = config[key];
  }
  return result;
}

function registerCard({ images, css, version }) {
  if (customElements.get(TAG)) return;

  class CoronaHunterCard extends HTMLElement {
    static getStubConfig() { return { ...DEFAULTS }; }
    static getConfigForm() {
      return {
        schema: Object.keys(DEFAULTS).map(name => ({
          name, default: DEFAULTS[name], selector: { boolean: {} }
        })),
        computeLabel: field => LABELS[field.name]
      };
    }
    getCardSize() { return Math.ceil(((this.clientWidth || 384) * 7 / 8 + 126) / 50); }
    getGridOptions() { return { columns: 12, min_columns: 6, rows: "auto" }; }

    constructor() {
      super();
      this.config = settings({});
      this.userId = "";
      this.records = new Records(this.userId);
      this.audio = new AudioBank({});
      this.permission = new PlayPermission(this);
      this.decode = loadGraphics;
      this.controls = new Controls(this);
      this.board = new Leaderboard(this);
      this.help = false;
      this.big = false;
      this.visible = true;
      this.frame = 0;
      this.last = null;
      this.elapsed = 0;
      this.attachShadow({ mode: "open" });
      this.shadowRoot.innerHTML = "<style>" + css + "</style>" + view(version, images);
      this.hostCard = this.shadowRoot.querySelector("ha-card");
      this.canvas = this.shadowRoot.querySelector("canvas");
      this.shell = this.shadowRoot.querySelector(".shell");
      this.dialog = this.shadowRoot.querySelector("dialog");
      this.drawFrame = now => this.animate(now);
      this.configure();
    }

    el(id) { return this.shadowRoot.getElementById(id); }

    set hass(hass) {
      this.board.bind(hass);
      const user = typeof hass?.user?.id === "string" ? hass.user.id : "";
      if (user !== this.userId) {
        this.userId = user;
        this.records = new Records(user);
      }
      this.permission.bind(hass);
    }

    setConfig(config) {
      const next = settings(config);
      const previous = this.config;
      this.config = next;
      if (previous.sound !== next.sound) {
        this.audio.enabled = next.sound;
        if (!next.sound) this.audio.silence();
      }
      if (!next.gamepad) {
        this.controls.pad = {};
        this.controls.currentPad = null;
      }
      if (!next.fullscreen && this.big) this.toggleFull();
      this.configure();
      if (this.game && previous.highscore !== next.highscore) this.title(false);
    }

    configure() {
      this.el("full").hidden = !this.config.fullscreen;
      this.el("padTip").hidden = !this.config.gamepad;
      if (this.help) this.updateDragTip();
      this.el("pause").hidden = this.game?.status !== "playing";
      this.audioButton();
    }

    connectedCallback() {
      if (this.listeners) return;
      this.listeners = new AbortController();
      const { signal } = this.listeners;
      this.controls.connect(signal);
      const on = (target, event, fn) => target.addEventListener(event, fn, { signal });
      const click = (id, fn) => on(this.el(id), "click", fn);
      click("start", () => this.start());
      click("restart", () => this.start());
      click("quit", () => this.title());
      click("pause", () => this.togglePause());
      click("resume", () => this.togglePause());
      click("sound", () => {
        this.audio.enabled = !this.audio.enabled;
        if (this.audio.enabled) this.audio.unlock();
        else this.audio.silence();
        this.audioButton();
        this.focusGame();
      });
      click("ranking", () => this.toggleScores());
      click("closeScores", () => this.toggleScores());
      click("retryScore", () => this.board.save());
      click("help", () => this.toggleHelp());
      click("close", () => this.toggleHelp());
      click("full", () => this.toggleFull());
      on(this.canvas, "click", () => {
        if (this.game?.status === "title" || this.game?.status === "over") this.start();
      });
      on(this.dialog, "cancel", e => { e.preventDefault(); this.toggleFull(); });
      on(document, "fullscreenchange", () => {
        if (!this.matchesFullscreen() && !this.dialog.open && this.big) this.setBig(false);
      });
      on(window, "blur", () => this.deactivate());
      on(window, "pagehide", () => this.deactivate());
      on(document, "visibilitychange", () => {
        if (document.hidden) this.deactivate();
        else if (this.permission.allowed()) this.requestFrame();
      });
      on(this.shadowRoot, "focusout", e => {
        // Ein Wechsel zwischen Spielfeld und Steuertasten bleibt innerhalb der Karte.
        if (e.relatedTarget && this.shadowRoot.contains(e.relatedTarget)) return;
        queueMicrotask(() => {
          if (!this.shadowRoot.activeElement && !this.switching) this.deactivate();
        });
      });
      on(this.shadowRoot, "focusin", () => this.requestFrame());
      on(window, "gamepadconnected", () => this.requestFrame());
      if (typeof IntersectionObserver !== "undefined") {
        this.observer = new IntersectionObserver(([entry]) => {
          this.visible = entry.isIntersecting;
          if (!this.visible && !this.big) this.deactivate();
          else this.requestFrame();
        });
        this.observer.observe(this);
      }
      this.permission.connect();
    }

    lock(reason) {
      if (this.game) {
        this.deactivate();
        this.game = null;
        this.display = null;
        this.graphics = null;
        this.audio.dispose();
        this.audio.data = {};
        this.board.reset();
        this.help = false;
        this.canvas.getContext("2d").clearRect(0, 0, this.canvas.width, this.canvas.height);
      }
      this.shell.classList.toggle("playing", false);
      this.shadowRoot.querySelector(".actions").hidden = true;
      this.shadowRoot.querySelector(".ready").hidden = true;
      for (const id of ["menu", "tips", "notice", "pause", "loading"]) this.el(id).hidden = true;
      for (const id of ["start", "resume", "restart", "help", "shield", "boost", "fire"]) {
        this.el(id).disabled = true;
      }
      this.shell.classList.toggle("locked", true);
      this.canvas.setAttribute("aria-hidden", "true");
      this.canvas.tabIndex = -1;
      this.el("gate").hidden = false;
      const messages = {
        checking: ["Einen Moment", "Home Assistant prüft die Spielzeit."],
        loading: ["Spiel wird geladen", "Grafiken und Ton werden vorbereitet."],
        bedtime: ["Schlafenszeit", "Das Spiel ist für dein Konto gesperrt. Es wird automatisch wieder freigegeben."],
        unavailable: ["Spiel gesperrt", "Warte auf die Freigabe durch Home Assistant."]
      };
      const [heading, text] = messages[reason];
      this.el("gateTitle").textContent = heading;
      this.el("gateText").textContent = text;
      this.el("announce").textContent = heading;
    }

    unlock(graphics, sounds) {
      this.graphics = graphics;
      this.display = new Display(this.canvas, graphics.images);
      this.audio.data = sounds;
      this.shell.classList.toggle("locked", false);
      this.canvas.setAttribute("aria-hidden", "false");
      this.canvas.tabIndex = 0;
      this.el("gate").hidden = true;
      this.el("restart").disabled = false;
      this.el("resume").disabled = false;
      this.title(false);
    }

    disconnectedCallback() {
      this.permission.stop();
      this.board.close();
      this.listeners?.abort();
      this.listeners = null;
      this.observer?.disconnect();
      this.deactivate();
      this.audio.dispose();
      if (this.dialog.open) {
        this.dialog.close();
        this.hostCard.append(this.shell);
      }
      if (this.big) this.setBig(false);
      this.visible = true;
    }

    title(focus = true) {
      if (!this.graphics || !this.permission.allowed()) return;
      this.board.reset();
      this.audio.silence();
      this.controls.reset();
      this.help = false;
      this.game = new Game({
        contact: this.graphics.contact,
        best: this.config.highscore ? this.records.read() : 0,
        emit: (name, value) => this.event(name, value)
      });
      this.update();
      if (focus) this.focusGame();
    }

    start() {
      if (!this.game || this.help || this.board.open || !this.permission.allowed()) return;
      this.board.reset();
      this.audio.silence();
      this.audio.unlock();
      this.controls.reset();
      this.last = null;
      this.elapsed = 0;
      this.game.best = this.config.highscore ? this.records.read() : 0;
      this.game.start();
      this.update();
      this.focusGame();
    }

    event(name, value) {
      if (name === "record") {
        if (this.config.highscore) this.records.write(value);
        return;
      }
      if (name === "hs" && !this.config.highscore) return;
      if (name === "pause" || name === "game_over" || name === "fanfare") this.audio.silence();
      this.controls.rumble(name);
      this.audio.play(name === "fanfare" && !this.config.highscore ? "game_over" : name);
    }

    deactivate() {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.controls.reset();
      if (this.game?.status === "playing") {
        this.game.pause();
        this.update(false);
      }
      this.audio.silence();
      this.last = null;
    }

    focusGame() {
      if (!this.isConnected) return;
      const target = this.board.open ? this.el("closeScores") :
        this.help ? this.el("close") : this.game?.status === "paused" ? this.el("resume") : this.canvas;
      target.focus({ preventScroll: true });
      this.requestFrame();
    }

    togglePause() {
      if (this.help || !this.game || !this.permission.allowed()) return;
      this.controls.reset();
      this.audio.unlock();
      this.game.pause(this.game.status === "playing");
      this.last = null;
      this.update();
      this.focusGame();
    }

    updateDragTip() {
      this.el("dragTip").textContent =
        "Ziehe mit einem Finger, um zu steuern. Halte „Feuer“ für Dauerfeuer. Du kannst dabei mit weiteren Fingern den Schild antippen und „Boost“ gedrückt halten. " +
        (this.config.autofire && this.controls.mouseOnly
          ? "Beim Ziehen mit der Maus feuert das Schiff automatisch."
          : "Auf diesem Gerät dient das Spielfeld nur zum Steuern.");
    }

    toggleScores() {
      if (!this.game || !this.config.highscore || !this.userId || this.help || !this.permission.allowed()) return;
      if (this.game.status !== "title" && this.game.status !== "over") return;
      if (this.board.open) this.board.close();
      else this.board.show();
      this.update();
      if (this.board.open) this.focusGame();
      else this.el("ranking").focus({ preventScroll: true });
    }

    toggleHelp() {
      if (!this.game || this.board.open) return;
      if (this.game.status === "playing") this.togglePause();
      if (!this.game) return;
      this.help = !this.help;
      if (this.help) this.updateDragTip();
      this.el("tips").scrollTop = 0;
      this.update();
      this.focusGame();
    }

    audioButton() {
      const b = this.el("sound");
      b.title = this.audio.enabled ? "Ton ausschalten" : "Ton einschalten";
      b.setAttribute("aria-label", b.title);
      b.innerHTML = icon(this.audio.enabled ? "sound" : "muted");
    }

    matchesFullscreen() {
      return this.shadowRoot.fullscreenElement === this.shell || document.fullscreenElement === this;
    }

    setBig(value) {
      this.big = value;
      this.shell.classList.toggle("big", value);
      const button = this.el("full");
      button.title = value ? "Vollbild verlassen" : "Vollbild";
      button.setAttribute("aria-label", button.title);
      button.innerHTML = icon(value ? "shrink" : "full");
    }

    async toggleFull() {
      if (this.switching) return;
      this.switching = true;
      try {
        if (this.big) {
          if (this.dialog.open) {
            this.dialog.close();
            this.hostCard.append(this.shell);
          } else if (this.matchesFullscreen()) await document.exitFullscreen();
          this.setBig(false);
        } else if (this.config.fullscreen) {
          try {
            await this.shell.requestFullscreen();
          } catch {
            // In WebViews kann ein modaler Dialog den sichtbaren Bereich ausfüllen.
            if (!this.isConnected) return;
            if (this.dialog.showModal) {
              this.dialog.append(this.shell);
              this.dialog.showModal();
            }
          }
          if (this.isConnected) this.setBig(true);
        }
      } catch {
        if (!this.dialog.open) this.hostCard.append(this.shell);
        this.setBig(false);
      } finally {
        this.switching = false;
        this.focusGame();
      }
    }

    update(schedule = true) {
      const g = this.game, status = g.status;
      const active = status === "playing", paused = status === "paused", over = status === "over";
      this.shell.classList.toggle("playing", active);
      this.el("tips").hidden = !this.help;
      this.el("menu").hidden = !paused || this.help;
      this.el("pause").hidden = !active;
      this.shadowRoot.querySelector(".ready").hidden = active || paused;
      this.shadowRoot.querySelector(".actions").hidden = !active && !paused;
      this.shadowRoot.querySelector(".record").hidden = !this.config.highscore;
      this.el("best").textContent = String(g.best).padStart(6, "0");
      if (paused) this.el("summary").textContent = "Level " + g.level + " · " + g.score + " Punkte";
      this.el("start").querySelector("span").textContent = over ? "Noch einmal" : "Spiel starten";
      this.el("ranking").hidden = !this.userId || !this.config.highscore;
      this.el("ranking").disabled = this.help;
      this.el("ranking").setAttribute("aria-expanded", String(this.board.open));
      this.el("help").disabled = this.board.open;
      this.el("start").disabled = this.help || this.board.open;
      this.el("announce").textContent = over ? "Spiel vorbei. " + g.score + " Punkte." :
        paused ? "Pause" : active ? "Spiel läuft" : "Titelbild";
      this.canvas.setAttribute("aria-label", active ? "Spielfeld · P für Pause" :
        over ? "Spiel vorbei · Eingabe für Neustart" : "CoronaHunter 2 · Spiel starten mit Leertaste");
      this.draw();
      if (schedule) this.requestFrame();
    }

    draw(input = {}) {
      const g = this.game, active = g.status === "playing";
      this.audio.sync(g);
      this.display.render(g, this.config.highscore);
      const notice = this.el("notice");
      let text = "";
      if (active && g.phase === "break") text = "Level " + g.level + " geschafft · " + Math.ceil((240 - g.age) / 60);
      if (active && g.phase === "boss" && g.age < 120) text = "Boss · Level " + g.level;
      if (g.status === "over") text = (g.record && this.config.highscore ? "Rekord · " : "") + g.score + " Punkte";
      if (notice.textContent !== text) notice.textContent = text;
      if (notice.hidden !== !text) notice.hidden = !text;
      for (const [id, on] of [["shield", g.shieldOn], ["boost", g.boost]]) {
        const button = this.el(id), pressed = String(Boolean(on));
        if (button.getAttribute("aria-pressed") !== pressed) button.setAttribute("aria-pressed", pressed);
        const disabled = !active || g.energy <= 0 || g.phase === "break";
        if (button.disabled !== disabled) button.disabled = disabled;
      }
      this.el("fire").classList.toggle("held", Boolean(input.fire));
      if (this.el("fire").disabled !== !active) this.el("fire").disabled = !active;
    }

    requestFrame() {
      if (!this.isConnected || this.frame || !this.game || document.hidden || (!this.visible && !this.big)) return;
      if (this.game.status === "playing" || (this.config.gamepad && this.shadowRoot.activeElement && !this.help && !this.board.open)) {
        this.frame = requestAnimationFrame(this.drawFrame);
      }
    }

    animate(now) {
      this.frame = 0;
      if (!this.isConnected || document.hidden || !this.game || !this.permission.allowed()) return;
      this.controls.poll();
      if (!this.game) return;
      if (this.game.status !== "playing") {
        if (this.controls.currentPad) this.requestFrame();
        return;
      }
      if (this.last !== null) this.elapsed += Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      let input;
      while (this.elapsed >= STEP && this.game.status === "playing") {
        input = this.controls.read();
        this.game.step(input);
        this.elapsed -= STEP;
      }
      if (this.game.status === "over") {
        this.board.finish(this.game);
        if (!this.game) return;
        this.controls.reset();
        this.update();
      } else if (input) this.draw(input);
      this.requestFrame();
    }
  }

  customElements.define(TAG, CoronaHunterCard);
  window.customCards = window.customCards || [];
  if (!window.customCards.some(card => card.type === TAG)) {
    window.customCards.push({
      type: TAG, name: "DODENA CoronaHunter",
      description: "CoronaHunter 2 mit Originalgrafiken, Power-ups und Bosskämpfen.", preview: true
    });
  }
}

registerCard({
  "css": ":host {\n  display:block;\n  min-width:0;\n  color-scheme:dark;\n  --ch-ink:#f6f7fb;\n  --ch-muted:#adbbcf;\n  --ch-mint:#74efda;\n  --ch-bg:#111925;\n  --ch-panel:#1d293b;\n  --ch-border:#344257;\n  --ch-mono:ui-monospace,\"SFMono-Regular\",Consolas,\"Liberation Mono\",monospace;\n}\n*, *::before, *::after { box-sizing:border-box }\n[hidden] { display:none !important }\nha-card {\n  display:block;\n  background:var(--ch-bg);\n  border:1px solid var(--ch-border);\n  color:var(--ch-ink);\n  border-radius:var(--ha-card-border-radius,17px);\n  overflow:hidden;\n}\n.shell {\n  font:500 14px/1.35 system-ui,sans-serif;\n  container-type:inline-size;\n  background:var(--ch-bg);\n  color:var(--ch-ink);\n  user-select:none;\n  -webkit-user-select:none;\n  -webkit-tap-highlight-color:transparent;\n}\n.console { width:100%; max-width:768px; margin:auto }\nheader, footer, .brand, .tools, .actions, .ready, .record, button, .meta {\n  display:flex;\n  align-items:center;\n}\nheader, footer { padding:0 12px; justify-content:space-between; gap:6px }\nheader { height:54px }\n.brand { min-width:0; gap:9px }\n.brand img { width:28px; height:28px; image-rendering:pixelated }\n.brand b { display:block; font:900 15px/1.2 var(--ch-mono); letter-spacing:2px }\n.brand small { display:block; color:var(--ch-muted); font:600 10px/1.3 var(--ch-mono); letter-spacing:.5px }\n.tools { gap:3px }\nbutton {\n  background:var(--ch-panel); border:1px solid var(--ch-border);\n  color:var(--ch-ink); padding:0 12px; height:44px;\n  min-width:0; justify-content:center; gap:7px; cursor:pointer;\n  font:700 14px/1.1 system-ui,sans-serif;\n  border-radius:10px; white-space:nowrap; touch-action:manipulation;\n}\nbutton svg, .record svg { width:20px; height:20px; flex-shrink:0 }\n.tools button { background:transparent; color:#d5deec; width:38px; height:40px; padding:0; border:0 }\n.tools #pause { color:var(--ch-mint) }\nbutton.primary { color:#0a2527; background:var(--ch-mint); border-color:#97f7e7; box-shadow:inset 0 -3px #39bbab }\nbutton:focus-visible, canvas:focus-visible { outline:2px solid #fff; outline-offset:-3px }\n@media(hover:hover) {\n  button:hover { filter:brightness(1.12) }\n  .tools button:hover { color:white; background:var(--ch-border) }\n}\nbutton:active, button.held { transform:translateY(1px); filter:brightness(.85) }\nbutton:disabled { opacity:.45; cursor:default }\n.stage { position:relative; width:100%; isolation:isolate; overflow:hidden; background:#0b0f18; border-radius:6px }\ncanvas { display:block; width:100%; height:auto; aspect-ratio:8/7; image-rendering:pixelated; cursor:pointer; outline:none }\n.playing canvas { touch-action:none; cursor:crosshair }\n.meta {\n  position:absolute; bottom:9px; left:50%; transform:translateX(-50%);\n  background:#101a2eee; color:white; font:700 13px var(--ch-mono);\n  padding:7px 12px; border-radius:6px; white-space:nowrap; pointer-events:none;\n}\n.overlay {\n  position:absolute; inset:0; z-index:2; background:#0c1323d9;\n  display:flex; flex-direction:column; padding:14px; align-items:center;\n  text-align:center; overflow:auto; overscroll-behavior:contain;\n}\n.shell.locked footer, .shell.locked #help, .shell.locked #sound { display:none }\n.shell.locked:not(.big) #full { display:none }\n#gate {\n  z-index:4; background:radial-gradient(ellipse at 50% 20%,#193453,#0b1220 80%);\n  color:var(--ch-mint); padding:12px;\n}\n#gate > div { margin:auto; max-width:32ch }\n#gate h2 { color:var(--ch-ink); margin:6px 0 }\n#gate p { color:#c2d2e8; font-size:clamp(12px,4cqw,15px); line-height:1.55; margin:4px auto }\n.panel { width:min(240px,95%); display:grid; gap:8px; margin:auto }\nh2 { margin:0; font-size:clamp(20px,6cqw,28px); letter-spacing:-.7px }\n#summary { font:600 13px var(--ch-mono); color:var(--ch-mint); margin:0 0 8px }\n#tips { background:#0d1524f7; padding:0; text-align:left }\n#tips article { width:min(100%,520px); margin:auto; padding:0 17px 18px; font-size:14px; line-height:1.55 }\n#tips .bar { position:sticky; top:0; background:#0e1625; padding:9px 0; display:flex; align-items:center; justify-content:space-between }\n.bar button { width:36px; height:36px; padding:0 }\n#tips p { margin:6px 0 12px; color:#d6e0ee }\n#tips b { color:var(--ch-mint) }\n#tips .items { display:grid; grid-template-columns:24px 1fr; align-items:center; gap:8px 10px; margin-top:10px }\n.items img { width:24px; height:24px; image-rendering:pixelated }\n#ranking { height:48px; padding:0 10px; flex-direction:column; gap:2px; color:#ffcb68; font-size:12px }\n.ready:has(#ranking:not([hidden])) .record svg { display:none }\n#retryScore { position:absolute; top:10px; left:50%; transform:translateX(-50%); color:#ffcb68 }\n#scores { padding:0 12px 12px; background:#0e1625fa; text-align:left }\n#scores .bar {\n  position:sticky; top:0; z-index:1; width:100%; display:flex; align-items:center;\n  justify-content:space-between; padding:7px 0; background:#0e1625;\n}\n#scores h2 { color:var(--ch-mint); line-height:1.1 }\n#scores small, #scoreStatus { color:var(--ch-muted) }\n#scoreStatus { margin:auto; padding:14px; text-align:center; max-width:32ch }\n#scoreTable { flex-shrink:0; width:100%; border-collapse:collapse; table-layout:fixed; font:600 13px/1.3 var(--ch-mono) }\n#scoreTable th, #scoreTable td { text-align:right; padding:5px 3px; border-bottom:1px solid #263449 }\n#scoreTable th { color:var(--ch-muted) }\n#scoreTable thead th { font-size:11px; background:#1b273b }\n#scoreTable tr > :first-child { width:9%; text-align:center }\n#scoreTable tr > :nth-child(2) { text-align:left; overflow-wrap:anywhere; font-family:system-ui,sans-serif }\n#scoreTable tr > :nth-child(3) { width:4em }\n#scoreTable tr > :last-child { width:6.5em }\n#scoreTable tbody tr:first-child > * { color:#ffcf77 }\n#scoreTable tbody tr:nth-child(2) th { color:#e4edf9 }\n#scoreTable tbody tr:nth-child(3) th { color:#efaa83 }\nfooter { height:70px }\n.ready, .actions { width:100%; gap:9px }\n.record { gap:9px; padding:0 6px; flex:1 }\n.record svg { color:#ffcb68; width:23px; height:23px }\n.record span { font:700 10px/1.4 var(--ch-mono); color:var(--ch-muted); letter-spacing:1.2px }\n#best { display:block; color:var(--ch-ink); font:800 19px/1.1 var(--ch-mono); letter-spacing:1px }\n#start { flex:1.25; min-width:48% }\n.actions, .actions button { touch-action:none; -webkit-touch-callout:none }\n.actions button { flex:1; height:50px; padding:0 6px }\n.actions button svg { pointer-events:none }\n.actions .primary { flex:1.15 }\n.actions button[aria-pressed=true]:not(.primary) { color:var(--ch-mint); border-color:currentColor; background:#103a40 }\n#loading { position:absolute; inset:0; background:var(--ch-bg); display:grid; place-items:center; padding:20px }\n.live { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%) }\ndialog { border:0; padding:0; margin:0; max-width:none; max-height:none; height:100%; width:100%; background:#090e18 }\ndialog::backdrop { background:#090e18 }\n.shell.big {\n  position:fixed; inset:0; display:flex; align-items:center; justify-content:center;\n  width:100%; height:100%; z-index:10000; background:#090e18;\n  padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);\n  container-type:size;\n}\n.big .console {\n  width:min(100%,calc((100vh - 124px)*8/7));\n  width:min(100cqw,calc((100cqh - 124px)*8/7));\n  max-width:none;\n}\n.big .console header, .big .console footer { padding:0 4px }\n@container (max-width:365px) {\n  header, footer { padding:0 8px }\n  .brand { gap:6px }\n  .tools { gap:0 }\n  .tools button { width:34px }\n  .actions { gap:6px }\n  .actions button { gap:5px; font-size:13px }\n  .record { padding:0 3px; gap:6px }\n  #best { font-size:16px }\n  #ranking { padding:0 6px }\n  #ranking:not([hidden]) + #start svg { display:none }\n  #scoreTable { font-size:12px }\n  #start { font-size:13px; padding:0 6px }\n}\n@container (max-width:299px) {\n  .brand img, .record svg, .actions svg { display:none }\n  .tools button { width:30px }\n  #scores { padding:0 6px 6px }\n  #scoreTable { font-size:11px }\n  .ready { gap:4px }\n  .record span { letter-spacing:0 }\n  #best { font-size:14px }\n  .panel { gap:5px }\n  .panel button { height:32px }\n  #summary { margin:0 }\n}\n@media (orientation:landscape) and (max-height:560px) {\n  .big .console { display:grid; grid-template-columns:64px minmax(0,1fr) 100px; align-items:center; width:min(100%,calc(100vh * 8 / 7 + 164px)); width:min(100cqw,calc(100cqh * 8 / 7 + 164px)) }\n  .big .console header,.big .console footer,.big .tools,.big .ready,.big .actions { flex-direction:column; justify-content:center; height:auto }\n  .big .brand b,.big .brand small,.big .record svg { display:none }\n  .big .brand img { display:block; margin-bottom:8px }\n  .big .record { padding:0; margin-bottom:10px }\n  .big #ranking { width:100%; flex-direction:row; padding:0 4px }\n  .big .actions button,.big #start { flex:auto; width:100%; height:58px; flex-direction:column; font-size:12px; padding:0; gap:3px }\n  .big .actions { gap:14px }\n}\n",
  "version": "0.1.4",
  "images": {
    "pup_ammo1": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABg2lDQ1BJQ0MgcHJvZmlsZQAAKJF9kT1Iw0AcxV9TtVIqDnYQKZihOtlFRRylikWwUNoKrTqYXPoFTRqSFBdHwbXg4Mdi1cHFWVcHV0EQ/ABxF5wUXaTE/yWFFjEeHPfj3b3H3TtAaFaZavbMAapmGelEXMzlV8XAK/oQQRACRiVm6snMYhae4+sePr7exXiW97k/x4BSMBngE4nnmG5YxBvEM5uWznmfOMzKkkJ8Tjxh0AWJH7kuu/zGueSwwDPDRjY9TxwmFktdLHcxKxsq8TRxVFE1yhdyLiuctzir1Tpr35O/MFTQVjJcpxlBAktIIgURMuqooAoLMVo1UkykaT/u4R9x/ClyyeSqgJFjATWokBw/+B/87tYsTk26SaE40Pti2x9jQGAXaDVs+/vYtlsngP8ZuNI6/loTmP0kvdHRokfA4DZwcd3R5D3gcgcYftIlQ3IkP02hWATez+ib8sDQLRBcc3tr7+P0AchSV8s3wMEhMF6i7HWPd/d39/bvmXZ/P4DgcqxLRiECAAAABmJLR0QA8QDQAAABnveiAAAACXBIWXMAAC4jAAAuIwF4pT92AAAAB3RJTUUH6QYcCxgzWY7rwwAAABl0RVh0Q29tbWVudABDcmVhdGVkIHdpdGggR0lNUFeBDhcAAAB+SURBVDjLY2RAgP8MpAFGOAHT/P8ukTqVEUwmDM08kRCMB3y8gHA1IwMDw38UzV+WY9iE7rJPnyE0vwEDAxNcFIdmQoAJlwSx4YEwAMl2UgATA4VgCBoAi0KyDEDXTJIB2DTD8sJ/tORJFOA3QLiAEVmAGCDvIAB3ACOl2RkAfQ4jeeY+/7AAAAAASUVORK5CYII=",
    "pup_ammo2": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABg2lDQ1BJQ0MgcHJvZmlsZQAAKJF9kT1Iw0AcxV9TtVIqDnYQKZihOtlFRRylikWwUNoKrTqYXPoFTRqSFBdHwbXg4Mdi1cHFWVcHV0EQ/ABxF5wUXaTE/yWFFjEeHPfj3b3H3TtAaFaZavbMAapmGelEXMzlV8XAK/oQQRACRiVm6snMYhae4+sePr7exXiW97k/x4BSMBngE4nnmG5YxBvEM5uWznmfOMzKkkJ8Tjxh0AWJH7kuu/zGueSwwDPDRjY9TxwmFktdLHcxKxsq8TRxVFE1yhdyLiuctzir1Tpr35O/MFTQVjJcpxlBAktIIgURMuqooAoLMVo1UkykaT/u4R9x/ClyyeSqgJFjATWokBw/+B/87tYsTk26SaE40Pti2x9jQGAXaDVs+/vYtlsngP8ZuNI6/loTmP0kvdHRokfA4DZwcd3R5D3gcgcYftIlQ3IkP02hWATez+ib8sDQLRBcc3tr7+P0AchSV8s3wMEhMF6i7HWPd/d39/bvmXZ/P4DgcqxLRiECAAAABmJLR0QAAAAAAAD5Q7t/AAAACXBIWXMAAC4jAAAuIwF4pT92AAAAB3RJTUUH6QYcDCMA36NzaAAAABl0RVh0Q29tbWVudABDcmVhdGVkIHdpdGggR0lNUFeBDhcAAACRSURBVDjLpVPJEYAgDNxkfItfX7ZACbZhhbZDF761AXwhx3AE2QczMLObXZIQPCz6QN/hyLeRMZX2IpSS5/UAADzXKRIhADYkO2JQBSV3SgPsLjVy6Q0IBHK4TVw5JxJFkGROBbnn13OFJmG7ii0WOahF5D+2mxFC6615YAyCevcgdcZuoUqTlsO2L9EyDa3zC4ARLQmwQVAaAAAAAElFTkSuQmCC",
    "pup_ammo3": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABg2lDQ1BJQ0MgcHJvZmlsZQAAKJF9kT1Iw0AcxV9TtVIqDnYQKZihOtlFRRylikWwUNoKrTqYXPoFTRqSFBdHwbXg4Mdi1cHFWVcHV0EQ/ABxF5wUXaTE/yWFFjEeHPfj3b3H3TtAaFaZavbMAapmGelEXMzlV8XAK/oQQRACRiVm6snMYhae4+sePr7exXiW97k/x4BSMBngE4nnmG5YxBvEM5uWznmfOMzKkkJ8Tjxh0AWJH7kuu/zGueSwwDPDRjY9TxwmFktdLHcxKxsq8TRxVFE1yhdyLiuctzir1Tpr35O/MFTQVjJcpxlBAktIIgURMuqooAoLMVo1UkykaT/u4R9x/ClyyeSqgJFjATWokBw/+B/87tYsTk26SaE40Pti2x9jQGAXaDVs+/vYtlsngP8ZuNI6/loTmP0kvdHRokfA4DZwcd3R5D3gcgcYftIlQ3IkP02hWATez+ib8sDQLRBcc3tr7+P0AchSV8s3wMEhMF6i7HWPd/d39/bvmXZ/P4DgcqxLRiECAAAABmJLR0QA8QDQAAABnveiAAAACXBIWXMAAC4jAAAuIwF4pT92AAAAB3RJTUUH6QYcDCYol2Ev1wAAABl0RVh0Q29tbWVudABDcmVhdGVkIHdpdGggR0lNUFeBDhcAAACzSURBVDjL3ZOxDcIwEEWfIzqimA7hBikTeATW8DiZgwGyDhO4dEQXItESGpLYDkGO0vGLk1z87/v37wQTetZBjGUgP25pTKknERGTi5MBoGvqJBEB9D65a2r/hwBxh1LDbnj4ZGMMZVmilALAOYe1FqnrmUjGRgQWvgwp3UJAvhZwzGD/CenZw/2F1N1vC1IDVb7cb5XPuts8gz8QmK3yUoRxlP4qrz6m8+VA27bjMW065zegSDl8Mqv34wAAAABJRU5ErkJggg==",
    "pup_ammo4": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABg2lDQ1BJQ0MgcHJvZmlsZQAAKJF9kT1Iw0AcxV9TtVIqDnYQKZihOtlFRRylikWwUNoKrTqYXPoFTRqSFBdHwbXg4Mdi1cHFWVcHV0EQ/ABxF5wUXaTE/yWFFjEeHPfj3b3H3TtAaFaZavbMAapmGelEXMzlV8XAK/oQQRACRiVm6snMYhae4+sePr7exXiW97k/x4BSMBngE4nnmG5YxBvEM5uWznmfOMzKkkJ8Tjxh0AWJH7kuu/zGueSwwDPDRjY9TxwmFktdLHcxKxsq8TRxVFE1yhdyLiuctzir1Tpr35O/MFTQVjJcpxlBAktIIgURMuqooAoLMVo1UkykaT/u4R9x/ClyyeSqgJFjATWokBw/+B/87tYsTk26SaE40Pti2x9jQGAXaDVs+/vYtlsngP8ZuNI6/loTmP0kvdHRokfA4DZwcd3R5D3gcgcYftIlQ3IkP02hWATez+ib8sDQLRBcc3tr7+P0AchSV8s3wMEhMF6i7HWPd/d39/bvmXZ/P4DgcqxLRiECAAAABmJLR0QA8QDQAAABnveiAAAACXBIWXMAAC4jAAAuIwF4pT92AAAAB3RJTUUH6QYcDCgG1TQPlgAAABl0RVh0Q29tbWVudABDcmVhdGVkIHdpdGggR0lNUFeBDhcAAACxSURBVDjL3ZM9CsIwHMV/EbeCUXAxi9DVJUcQPEVO2FP0Dp6gY7oI1l6gLrbNh5WUbL4hkMB7ee//IZgxsA5iOkby657GlHoWESF5dzIA9G2VJCKAwSX3beX+4CF0KDVsx4tLNsZQliVKKQCstTRNg9RVJLIhE16EL0VKj+CRLzUcgOPn8QE8Qerb7whSA0W97LeoI3fZNfgDgWiUl1oYttId5dXLdL7u6bpuWqasdX4DWXI3gglMGIsAAAAASUVORK5CYII=",
    "pup_ammo5": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABg2lDQ1BJQ0MgcHJvZmlsZQAAKJF9kT1Iw0AcxV9TtVIqDnYQKZihOtlFRRylikWwUNoKrTqYXPoFTRqSFBdHwbXg4Mdi1cHFWVcHV0EQ/ABxF5wUXaTE/yWFFjEeHPfj3b3H3TtAaFaZavbMAapmGelEXMzlV8XAK/oQQRACRiVm6snMYhae4+sePr7exXiW97k/x4BSMBngE4nnmG5YxBvEM5uWznmfOMzKkkJ8Tjxh0AWJH7kuu/zGueSwwDPDRjY9TxwmFktdLHcxKxsq8TRxVFE1yhdyLiuctzir1Tpr35O/MFTQVjJcpxlBAktIIgURMuqooAoLMVo1UkykaT/u4R9x/ClyyeSqgJFjATWokBw/+B/87tYsTk26SaE40Pti2x9jQGAXaDVs+/vYtlsngP8ZuNI6/loTmP0kvdHRokfA4DZwcd3R5D3gcgcYftIlQ3IkP02hWATez+ib8sDQLRBcc3tr7+P0AchSV8s3wMEhMF6i7HWPd/d39/bvmXZ/P4DgcqxLRiECAAAABmJLR0QA8QDQAAABnveiAAAACXBIWXMAAC4jAAAuIwF4pT92AAAAB3RJTUUH6QYcDCoNcNC0nAAAABl0RVh0Q29tbWVudABDcmVhdGVkIHdpdGggR0lNUFeBDhcAAACzSURBVDjLpZO9DcMgEIU/IneRQtrQRGICRsgalN4gW3mdTEBpt9iSa6fxD3ZsC8KTQILTe9zd4wQLBtIg5m0it584pjSLiNiSbw8LQNdUUSICGEJy11ThCytsM5QGiukQkq21aK1RSgFQ1zXOOaSpfkQuZGJVwk6T4ksIL9/AFZATEejH2GkJ0kB5km65k112D7IFiqNAP66/BNpUG0OLjizcWhl+5eRher7ueO/nYcoa5y9g4jjY9p4FZgAAAABJRU5ErkJggg==",
    "pup_ammo6": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABhGlDQ1BJQ0MgcHJvZmlsZQAAKJF9kT1Iw0AcxV9TpSKtDnYQcYhQnSyCijiWKhbBQmkrtOpgcumH0KQhSXFxFFwLDn4sVh1cnHV1cBUEwQ8Qd8FJ0UVK/F9SaBHjwXE/3t173L0DhEaFqWZXDFA1y0gn4mIuvyIGXhFACH0YwYTETD2ZWcjCc3zdw8fXuyjP8j735wgpBZMBPpE4xnTDIl4nntm0dM77xGFWlhTic+Jxgy5I/Mh12eU3ziWHBZ4ZNrLpOeIwsVjqYLmDWdlQiaeJI4qqUb6Qc1nhvMVZrdRY6578hcGCtpzhOs1hJLCIJFIQIaOGDVRgIUqrRoqJNO3HPfxDjj9FLplcG2DkmEcVKiTHD/4Hv7s1i1OTblIwDnS/2PbHKBDYBZp12/4+tu3mCeB/Bq60tr/aAGY/Sa+3tcgR0L8NXFy3NXkPuNwBBp90yZAcyU9TKBaB9zP6pjwwcAv0rrq9tfZx+gBkqaulG+DgEBgrUfaax7t7Onv790yrvx/c7XLRd6a73wAAAAZiS0dEAP8A9AAAgeqn/wAAAAlwSFlzAAAuIwAALiMBeKU/dgAAAAd0SU1FB+kHDQ4mKTYn0mUAAAAZdEVYdENvbW1lbnQAQ3JlYXRlZCB3aXRoIEdJTVBXgQ4XAAAA7UlEQVQ4y6VTSQrCQBCsSE4eHCFB8KJPiB8QvOQRLpBH+QE9qA/xA8krRJhAxoPX8hBNJrOIwYLOLElVF53uAC2Ifgiax4es8t+YYtGKBCZ5NF3Xbyb7DkkVsVMkAECd/LhdIBIJHKNu2qz0ilDlIO9rqhwEJXFgvVISW9bxvlM5mgDAsKP4yZyVrYOr/kUEkUnLiZ35QGJGIj7VMXufDScAOPCW+nl27w2E1s0uMmx/h9/BcOPe+xyoIobIJACteDpxCSC1f2doNktHREfq7gWrBl4RB7npRNcciET+3Mq9h2m+GqOqqmaY/hrnF+4kkRf23PUoAAAAAElFTkSuQmCC",
    "virus": "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAABhWlDQ1BJQ0MgcHJvZmlsZQAAKJF9kT1Iw1AUhU9TtSoVBzuoKGSoTnZREcdSxSJYKG2FVh1MXvojNGlIUlwcBdeCgz+LVQcXZ10dXAVB8AfEXXBSdJES70sKLWK88Hgf591zeO8+QKiXmWp2RAFVs4xUPCZmcyti4BVdGEIPfBiVmKkn0gsZeNbXPfVR3UV4lnffn9Wn5E0G+ETiKNMNi3ideGbT0jnvE4dYSVKIz4knDLog8SPXZZffOBcdFnhmyMik5ohDxGKxjeU2ZiVDJZ4mDiuqRvlC1mWF8xZntVxlzXvyFwbz2nKa67RGEMciEkhChIwqNlCGhQjtGikmUnQe8/APO/4kuWRybYCRYx4VqJAcP/gf/J6tWZiadJOCMaDzxbY/xoDALtCo2fb3sW03TgD/M3CltfyVOjD7SXqtpYWPgP5t4OK6pcl7wOUOMPikS4bkSH5aQqEAvJ/RN+WAgVugd9WdW/Mcpw9Ahma1dAMcHALjRcpe83h3d/vc/u1pzu8Hb11ypccrniAAAAAGYktHRAAoACgAKAsZYBgAAAAJcEhZcwAALiMAAC4jAXilP3YAAAAHdElNRQfpBhkTLgkzdaH+AAAAGXRFWHRDb21tZW50AENyZWF0ZWQgd2l0aCBHSU1QV4EOFwAAAiZJREFUWMPFl7FqwzAQhn8FbxnadzBZMxi6ZSt4yaME8gLGU8gLGPIoWQLdshUyeA1+B3vIrA6V1PP5JMtOoAehji/Wf/fdnSspxJs2f5XnvuQbtdgHdFMWAID0cKTPufuCL8oWU8RnmGaE8NRCTVlIC/ruoykLr28KgR5WQ0N7sut9NyVBneXwBaECGas5pbCiJFh6T8UEoJuyCDbbFBtrTF4CbXC9qgknj6Gm+NLDEcKY9fBKGXMfp0l1F0JASlooPRzR7HfuQ4Phv5F8jKYemwIlLYy3d/cJCXEfF6Xfk1e+fOosR1qd6OiJJXucv911MqtzuhZpdRrUern9QE2uQyNqKS+kF4g3s6514sK0OGFJXOozS0A3+x3S6qRpDaXMKN4REZGaZIlPFF3723CReGeIawAqAYDH9Y717YJBMEIQvJ5Ss4Z8ttyWupI2FHWW6+Vm1X+MBOLG0pRFel84HydLA61OSEZ2OEOMJJApo0gp11kOm6A0hmp9u+gacD+yCzb7HdC1Fp9Y4+Vm9dcrhKIRV+Za1xFbMjsd0Uh9RrJXvAmDAViEEjpq28sXzvlnsNa+ZP3/DU2mj+u9h1danJOimbMSDHQTjpxFHcw8EnsvoV7vSATqLBfr5QvCClE/E1dCOVVwSxYKLsaEBLzrTj3JaB9KAXXU2skT4iF6IZKzzgUx4gCgfBuSZwNwIxU6ZNg+4RPwksMpzcrTZJPQ//th09oP4IldeAGMIdwAAAAASUVORK5CYII="
  }
});
})();
