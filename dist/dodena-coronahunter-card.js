/*! DODENA CoronaHunter 2 v0.1.5 | Home Assistant */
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
    this.status = "title";
    this.score = 0;
    this.setBest(best);
  }

  setBest(personal, shared = 0) {
    this.personalBest = personal;
    this.best = Math.max(personal, shared);
    if (this.score < this.best) this.record = false;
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
    }
    // Eine persönliche Verbesserung zählt lokal auch unterhalb von Platz 1.
    if (this.score > this.personalBest) {
      this.personalBest = this.score;
      this.emit("record", this.score);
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

function validScore(score) {
  return Number.isInteger(score) && score >= 0 && score <= 999999999;
}

function validRow(row) {
  return typeof row?.name === "string" && row.name.trim() && Array.from(row.name).length <= 64 &&
    validScore(row.score) &&
    Number.isInteger(row.level) && row.level >= 1 && row.level <= 9999;
}

// Die Rangfolge und der Spielername kommen ausschließlich von Home Assistant.
class Leaderboard {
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
      <section class="shell" aria-label="DODENA CoronaHunter 2">
        <div class="console">
          <header>
            <div class="brand">
              <img alt="" src="data:image/png;base64,${images.brand}">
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
            <canvas width="256" height="224" tabindex="0" aria-label="DODENA CoronaHunter 2 · Spiel starten mit Leertaste"></canvas>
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
    <dialog aria-label="DODENA CoronaHunter 2 im Vollbild"></dialog>`;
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

function registerCard(config) {
  // Das Kartenelement und die Auswahlliste haben getrennte Lebenszyklen.
  function ensureRegistered() {
    if (!customElements.get(TAG)) defineCard(config);
    const cards = window.customCards ??= [];
    if (!cards.some(card => card?.type === TAG)) {
      cards.push({
        type: TAG, name: "DODENA CoronaHunter 2",
        description: "CoronaHunter 2 mit Power-ups, Bosskämpfen und gemeinsamer Top 10.",
        preview: false
      });
    }
  }

  ensureRegistered();
  if (!customElements.get("home-assistant")) {
    customElements.whenDefined("home-assistant").then(ensureRegistered);
  }
  if (document.readyState !== "complete") {
    window.addEventListener("load", ensureRegistered, { once: true });
  }
}

function defineCard({ images, css, version }) {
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
      this.board.stopBest();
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

    refreshBest() {
      const personal = this.config.highscore ? this.records.read() : 0;
      this.game.setBest(personal, this.board.best);
    }

    title(focus = true) {
      if (!this.graphics || !this.permission.allowed()) return;
      this.board.reset();
      this.audio.silence();
      this.controls.reset();
      this.help = false;
      this.game = new Game({
        contact: this.graphics.contact,
        emit: (name, value) => this.event(name, value)
      });
      if (!this.config.highscore) this.board.stopBest();
      this.refreshBest();
      this.update();
      this.board.trackBest();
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
      this.refreshBest();
      this.game.start();
      this.update();
      this.board.trackBest();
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
        over ? "Spiel vorbei · Eingabe für Neustart" : "DODENA CoronaHunter 2 · Spiel starten mit Leertaste");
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
}

registerCard({
  "css": ":host {\n  display:block;\n  min-width:0;\n  color-scheme:dark;\n  --ch-ink:#f6f7fb;\n  --ch-muted:#adbbcf;\n  --ch-mint:#74efda;\n  --ch-bg:#111925;\n  --ch-panel:#1d293b;\n  --ch-border:#344257;\n  --ch-mono:ui-monospace,\"SFMono-Regular\",Consolas,\"Liberation Mono\",monospace;\n}\n*, *::before, *::after { box-sizing:border-box }\n[hidden] { display:none !important }\nha-card {\n  display:block;\n  background:var(--ch-bg);\n  border:1px solid var(--ch-border);\n  color:var(--ch-ink);\n  border-radius:var(--ha-card-border-radius,17px);\n  overflow:hidden;\n}\n.shell {\n  font:500 14px/1.35 system-ui,sans-serif;\n  container-type:inline-size;\n  background:var(--ch-bg);\n  color:var(--ch-ink);\n  user-select:none;\n  -webkit-user-select:none;\n  -webkit-tap-highlight-color:transparent;\n}\n.console { width:100%; max-width:768px; margin:auto }\nheader, footer, .brand, .tools, .actions, .ready, .record, button, .meta {\n  display:flex;\n  align-items:center;\n}\nheader, footer { padding:0 12px; justify-content:space-between; gap:6px }\nheader { height:54px }\n.brand { min-width:0; gap:9px }\n.brand img { width:28px; height:28px }\n.brand b { display:block; font:900 15px/1.2 var(--ch-mono); letter-spacing:2px }\n.brand small { display:block; color:var(--ch-muted); font:600 10px/1.3 var(--ch-mono); letter-spacing:.5px }\n.tools { gap:3px }\nbutton {\n  background:var(--ch-panel); border:1px solid var(--ch-border);\n  color:var(--ch-ink); padding:0 12px; height:44px;\n  min-width:0; justify-content:center; gap:7px; cursor:pointer;\n  font:700 14px/1.1 system-ui,sans-serif;\n  border-radius:10px; white-space:nowrap; touch-action:manipulation;\n}\nbutton svg, .record svg { width:20px; height:20px; flex-shrink:0 }\n.tools button { background:transparent; color:#d5deec; width:38px; height:40px; padding:0; border:0 }\n.tools #pause { color:var(--ch-mint) }\nbutton.primary { color:#0a2527; background:var(--ch-mint); border-color:#97f7e7; box-shadow:inset 0 -3px #39bbab }\nbutton:focus-visible, canvas:focus-visible { outline:2px solid #fff; outline-offset:-3px }\n@media(hover:hover) {\n  button:hover { filter:brightness(1.12) }\n  .tools button:hover { color:white; background:var(--ch-border) }\n}\nbutton:active, button.held { transform:translateY(1px); filter:brightness(.85) }\nbutton:disabled { opacity:.45; cursor:default }\n.stage { position:relative; width:100%; isolation:isolate; overflow:hidden; background:#0b0f18; border-radius:6px }\ncanvas { display:block; width:100%; height:auto; aspect-ratio:8/7; image-rendering:pixelated; cursor:pointer; outline:none }\n.playing canvas { touch-action:none; cursor:crosshair }\n.meta {\n  position:absolute; bottom:9px; left:50%; transform:translateX(-50%);\n  background:#101a2eee; color:white; font:700 13px var(--ch-mono);\n  padding:7px 12px; border-radius:6px; white-space:nowrap; pointer-events:none;\n}\n.overlay {\n  position:absolute; inset:0; z-index:2; background:#0c1323d9;\n  display:flex; flex-direction:column; padding:14px; align-items:center;\n  text-align:center; overflow:auto; overscroll-behavior:contain;\n}\n.shell.locked footer, .shell.locked #help, .shell.locked #sound { display:none }\n.shell.locked:not(.big) #full { display:none }\n#gate {\n  z-index:4; background:radial-gradient(ellipse at 50% 20%,#193453,#0b1220 80%);\n  color:var(--ch-mint); padding:12px;\n}\n#gate > div { margin:auto; max-width:32ch }\n#gate h2 { color:var(--ch-ink); margin:6px 0 }\n#gate p { color:#c2d2e8; font-size:clamp(12px,4cqw,15px); line-height:1.55; margin:4px auto }\n.panel { width:min(240px,95%); display:grid; gap:8px; margin:auto }\nh2 { margin:0; font-size:clamp(20px,6cqw,28px); letter-spacing:-.7px }\n#summary { font:600 13px var(--ch-mono); color:var(--ch-mint); margin:0 0 8px }\n#tips { background:#0d1524f7; padding:0; text-align:left }\n#tips article { width:min(100%,520px); margin:auto; padding:0 17px 18px; font-size:14px; line-height:1.55 }\n#tips .bar { position:sticky; top:0; background:#0e1625; padding:9px 0; display:flex; align-items:center; justify-content:space-between }\n.bar button { width:36px; height:36px; padding:0 }\n#tips p { margin:6px 0 12px; color:#d6e0ee }\n#tips b { color:var(--ch-mint) }\n#tips .items { display:grid; grid-template-columns:24px 1fr; align-items:center; gap:8px 10px; margin-top:10px }\n.items img { width:24px; height:24px; image-rendering:pixelated }\n#ranking { height:48px; padding:0 10px; flex-direction:column; gap:2px; color:#ffcb68; font-size:12px }\n.ready:has(#ranking:not([hidden])) .record svg { display:none }\n#retryScore { position:absolute; top:10px; left:50%; transform:translateX(-50%); color:#ffcb68 }\n#scores { padding:0 12px 12px; background:#0e1625fa; text-align:left }\n#scores .bar {\n  position:sticky; top:0; z-index:1; width:100%; display:flex; align-items:center;\n  justify-content:space-between; padding:7px 0; background:#0e1625;\n}\n#scores h2 { color:var(--ch-mint); line-height:1.1 }\n#scores small, #scoreStatus { color:var(--ch-muted) }\n#scoreStatus { margin:auto; padding:14px; text-align:center; max-width:32ch }\n#scoreTable { flex-shrink:0; width:100%; border-collapse:collapse; table-layout:fixed; font:600 13px/1.3 var(--ch-mono) }\n#scoreTable th, #scoreTable td { text-align:right; padding:5px 3px; border-bottom:1px solid #263449 }\n#scoreTable th { color:var(--ch-muted) }\n#scoreTable thead th { font-size:11px; background:#1b273b }\n#scoreTable tr > :first-child { width:9%; text-align:center }\n#scoreTable tr > :nth-child(2) { text-align:left; overflow-wrap:anywhere; font-family:system-ui,sans-serif }\n#scoreTable tr > :nth-child(3) { width:4em }\n#scoreTable tr > :last-child { width:6.5em }\n#scoreTable tbody tr:first-child > * { color:#ffcf77 }\n#scoreTable tbody tr:nth-child(2) th { color:#e4edf9 }\n#scoreTable tbody tr:nth-child(3) th { color:#efaa83 }\nfooter { height:70px }\n.ready, .actions { width:100%; gap:9px }\n.record { gap:9px; padding:0 6px; flex:1 }\n.record svg { color:#ffcb68; width:23px; height:23px }\n.record span { font:700 10px/1.4 var(--ch-mono); color:var(--ch-muted); letter-spacing:1.2px }\n#best { display:block; color:var(--ch-ink); font:800 19px/1.1 var(--ch-mono); letter-spacing:1px }\n#start { flex:1.25; min-width:48% }\n.actions, .actions button { touch-action:none; -webkit-touch-callout:none }\n.actions button { flex:1; height:50px; padding:0 6px }\n.actions button svg { pointer-events:none }\n.actions .primary { flex:1.15 }\n.actions button[aria-pressed=true]:not(.primary) { color:var(--ch-mint); border-color:currentColor; background:#103a40 }\n#loading { position:absolute; inset:0; background:var(--ch-bg); display:grid; place-items:center; padding:20px }\n.live { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%) }\ndialog { border:0; padding:0; margin:0; max-width:none; max-height:none; height:100%; width:100%; background:#090e18 }\ndialog::backdrop { background:#090e18 }\n.shell.big {\n  position:fixed; inset:0; display:flex; align-items:center; justify-content:center;\n  width:100%; height:100%; z-index:10000; background:#090e18;\n  padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);\n  container-type:size;\n}\n.big .console {\n  width:min(100%,calc((100vh - 124px)*8/7));\n  width:min(100cqw,calc((100cqh - 124px)*8/7));\n  max-width:none;\n}\n.big .console header, .big .console footer { padding:0 4px }\n@container (max-width:365px) {\n  header, footer { padding:0 8px }\n  .brand { gap:6px }\n  .tools { gap:0 }\n  .tools button { width:34px }\n  .actions { gap:6px }\n  .actions button { gap:5px; font-size:13px }\n  .record { padding:0 3px; gap:6px }\n  #best { font-size:16px }\n  #ranking { padding:0 6px }\n  #ranking:not([hidden]) + #start svg { display:none }\n  #scoreTable { font-size:12px }\n  #start { font-size:13px; padding:0 6px }\n}\n@container (max-width:299px) {\n  .brand img, .record svg, .actions svg { display:none }\n  .tools button { width:30px }\n  #scores { padding:0 6px 6px }\n  #scoreTable { font-size:11px }\n  .ready { gap:4px }\n  .record span { letter-spacing:0 }\n  #best { font-size:14px }\n  .panel { gap:5px }\n  .panel button { height:32px }\n  #summary { margin:0 }\n}\n@media (orientation:landscape) and (max-height:560px) {\n  .big .console { display:grid; grid-template-columns:64px minmax(0,1fr) 100px; align-items:center; width:min(100%,calc(100vh * 8 / 7 + 164px)); width:min(100cqw,calc(100cqh * 8 / 7 + 164px)) }\n  .big .console header,.big .console footer,.big .tools,.big .ready,.big .actions { flex-direction:column; justify-content:center; height:auto }\n  .big .brand b,.big .brand small,.big .record svg { display:none }\n  .big .brand img { display:block; margin-bottom:8px }\n  .big .record { padding:0; margin-bottom:10px }\n  .big #ranking { width:100%; flex-direction:row; padding:0 4px }\n  .big .actions button,.big #start { flex:auto; width:100%; height:58px; flex-direction:column; font-size:12px; padding:0; gap:3px }\n  .big .actions { gap:14px }\n}\n",
  "version": "0.1.5",
  "images": {
    "pup_ammo1": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABg2lDQ1BJQ0MgcHJvZmlsZQAAKJF9kT1Iw0AcxV9TtVIqDnYQKZihOtlFRRylikWwUNoKrTqYXPoFTRqSFBdHwbXg4Mdi1cHFWVcHV0EQ/ABxF5wUXaTE/yWFFjEeHPfj3b3H3TtAaFaZavbMAapmGelEXMzlV8XAK/oQQRACRiVm6snMYhae4+sePr7exXiW97k/x4BSMBngE4nnmG5YxBvEM5uWznmfOMzKkkJ8Tjxh0AWJH7kuu/zGueSwwDPDRjY9TxwmFktdLHcxKxsq8TRxVFE1yhdyLiuctzir1Tpr35O/MFTQVjJcpxlBAktIIgURMuqooAoLMVo1UkykaT/u4R9x/ClyyeSqgJFjATWokBw/+B/87tYsTk26SaE40Pti2x9jQGAXaDVs+/vYtlsngP8ZuNI6/loTmP0kvdHRokfA4DZwcd3R5D3gcgcYftIlQ3IkP02hWATez+ib8sDQLRBcc3tr7+P0AchSV8s3wMEhMF6i7HWPd/d39/bvmXZ/P4DgcqxLRiECAAAABmJLR0QA8QDQAAABnveiAAAACXBIWXMAAC4jAAAuIwF4pT92AAAAB3RJTUUH6QYcCxgzWY7rwwAAABl0RVh0Q29tbWVudABDcmVhdGVkIHdpdGggR0lNUFeBDhcAAAB+SURBVDjLY2RAgP8MpAFGOAHT/P8ukTqVEUwmDM08kRCMB3y8gHA1IwMDw38UzV+WY9iE7rJPnyE0vwEDAxNcFIdmQoAJlwSx4YEwAMl2UgATA4VgCBoAi0KyDEDXTJIB2DTD8sJ/tORJFOA3QLiAEVmAGCDvIAB3ACOl2RkAfQ4jeeY+/7AAAAAASUVORK5CYII=",
    "pup_ammo2": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABg2lDQ1BJQ0MgcHJvZmlsZQAAKJF9kT1Iw0AcxV9TtVIqDnYQKZihOtlFRRylikWwUNoKrTqYXPoFTRqSFBdHwbXg4Mdi1cHFWVcHV0EQ/ABxF5wUXaTE/yWFFjEeHPfj3b3H3TtAaFaZavbMAapmGelEXMzlV8XAK/oQQRACRiVm6snMYhae4+sePr7exXiW97k/x4BSMBngE4nnmG5YxBvEM5uWznmfOMzKkkJ8Tjxh0AWJH7kuu/zGueSwwDPDRjY9TxwmFktdLHcxKxsq8TRxVFE1yhdyLiuctzir1Tpr35O/MFTQVjJcpxlBAktIIgURMuqooAoLMVo1UkykaT/u4R9x/ClyyeSqgJFjATWokBw/+B/87tYsTk26SaE40Pti2x9jQGAXaDVs+/vYtlsngP8ZuNI6/loTmP0kvdHRokfA4DZwcd3R5D3gcgcYftIlQ3IkP02hWATez+ib8sDQLRBcc3tr7+P0AchSV8s3wMEhMF6i7HWPd/d39/bvmXZ/P4DgcqxLRiECAAAABmJLR0QAAAAAAAD5Q7t/AAAACXBIWXMAAC4jAAAuIwF4pT92AAAAB3RJTUUH6QYcDCMA36NzaAAAABl0RVh0Q29tbWVudABDcmVhdGVkIHdpdGggR0lNUFeBDhcAAACRSURBVDjLpVPJEYAgDNxkfItfX7ZACbZhhbZDF761AXwhx3AE2QczMLObXZIQPCz6QN/hyLeRMZX2IpSS5/UAADzXKRIhADYkO2JQBSV3SgPsLjVy6Q0IBHK4TVw5JxJFkGROBbnn13OFJmG7ii0WOahF5D+2mxFC6615YAyCevcgdcZuoUqTlsO2L9EyDa3zC4ARLQmwQVAaAAAAAElFTkSuQmCC",
    "pup_ammo3": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABg2lDQ1BJQ0MgcHJvZmlsZQAAKJF9kT1Iw0AcxV9TtVIqDnYQKZihOtlFRRylikWwUNoKrTqYXPoFTRqSFBdHwbXg4Mdi1cHFWVcHV0EQ/ABxF5wUXaTE/yWFFjEeHPfj3b3H3TtAaFaZavbMAapmGelEXMzlV8XAK/oQQRACRiVm6snMYhae4+sePr7exXiW97k/x4BSMBngE4nnmG5YxBvEM5uWznmfOMzKkkJ8Tjxh0AWJH7kuu/zGueSwwDPDRjY9TxwmFktdLHcxKxsq8TRxVFE1yhdyLiuctzir1Tpr35O/MFTQVjJcpxlBAktIIgURMuqooAoLMVo1UkykaT/u4R9x/ClyyeSqgJFjATWokBw/+B/87tYsTk26SaE40Pti2x9jQGAXaDVs+/vYtlsngP8ZuNI6/loTmP0kvdHRokfA4DZwcd3R5D3gcgcYftIlQ3IkP02hWATez+ib8sDQLRBcc3tr7+P0AchSV8s3wMEhMF6i7HWPd/d39/bvmXZ/P4DgcqxLRiECAAAABmJLR0QA8QDQAAABnveiAAAACXBIWXMAAC4jAAAuIwF4pT92AAAAB3RJTUUH6QYcDCYol2Ev1wAAABl0RVh0Q29tbWVudABDcmVhdGVkIHdpdGggR0lNUFeBDhcAAACzSURBVDjL3ZOxDcIwEEWfIzqimA7hBikTeATW8DiZgwGyDhO4dEQXItESGpLYDkGO0vGLk1z87/v37wQTetZBjGUgP25pTKknERGTi5MBoGvqJBEB9D65a2r/hwBxh1LDbnj4ZGMMZVmilALAOYe1FqnrmUjGRgQWvgwp3UJAvhZwzGD/CenZw/2F1N1vC1IDVb7cb5XPuts8gz8QmK3yUoRxlP4qrz6m8+VA27bjMW065zegSDl8Mqv34wAAAABJRU5ErkJggg==",
    "pup_ammo4": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABg2lDQ1BJQ0MgcHJvZmlsZQAAKJF9kT1Iw0AcxV9TtVIqDnYQKZihOtlFRRylikWwUNoKrTqYXPoFTRqSFBdHwbXg4Mdi1cHFWVcHV0EQ/ABxF5wUXaTE/yWFFjEeHPfj3b3H3TtAaFaZavbMAapmGelEXMzlV8XAK/oQQRACRiVm6snMYhae4+sePr7exXiW97k/x4BSMBngE4nnmG5YxBvEM5uWznmfOMzKkkJ8Tjxh0AWJH7kuu/zGueSwwDPDRjY9TxwmFktdLHcxKxsq8TRxVFE1yhdyLiuctzir1Tpr35O/MFTQVjJcpxlBAktIIgURMuqooAoLMVo1UkykaT/u4R9x/ClyyeSqgJFjATWokBw/+B/87tYsTk26SaE40Pti2x9jQGAXaDVs+/vYtlsngP8ZuNI6/loTmP0kvdHRokfA4DZwcd3R5D3gcgcYftIlQ3IkP02hWATez+ib8sDQLRBcc3tr7+P0AchSV8s3wMEhMF6i7HWPd/d39/bvmXZ/P4DgcqxLRiECAAAABmJLR0QA8QDQAAABnveiAAAACXBIWXMAAC4jAAAuIwF4pT92AAAAB3RJTUUH6QYcDCgG1TQPlgAAABl0RVh0Q29tbWVudABDcmVhdGVkIHdpdGggR0lNUFeBDhcAAACxSURBVDjL3ZM9CsIwHMV/EbeCUXAxi9DVJUcQPEVO2FP0Dp6gY7oI1l6gLrbNh5WUbL4hkMB7ee//IZgxsA5iOkby657GlHoWESF5dzIA9G2VJCKAwSX3beX+4CF0KDVsx4tLNsZQliVKKQCstTRNg9RVJLIhE16EL0VKj+CRLzUcgOPn8QE8Qerb7whSA0W97LeoI3fZNfgDgWiUl1oYttId5dXLdL7u6bpuWqasdX4DWXI3gglMGIsAAAAASUVORK5CYII=",
    "pup_ammo5": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABg2lDQ1BJQ0MgcHJvZmlsZQAAKJF9kT1Iw0AcxV9TtVIqDnYQKZihOtlFRRylikWwUNoKrTqYXPoFTRqSFBdHwbXg4Mdi1cHFWVcHV0EQ/ABxF5wUXaTE/yWFFjEeHPfj3b3H3TtAaFaZavbMAapmGelEXMzlV8XAK/oQQRACRiVm6snMYhae4+sePr7exXiW97k/x4BSMBngE4nnmG5YxBvEM5uWznmfOMzKkkJ8Tjxh0AWJH7kuu/zGueSwwDPDRjY9TxwmFktdLHcxKxsq8TRxVFE1yhdyLiuctzir1Tpr35O/MFTQVjJcpxlBAktIIgURMuqooAoLMVo1UkykaT/u4R9x/ClyyeSqgJFjATWokBw/+B/87tYsTk26SaE40Pti2x9jQGAXaDVs+/vYtlsngP8ZuNI6/loTmP0kvdHRokfA4DZwcd3R5D3gcgcYftIlQ3IkP02hWATez+ib8sDQLRBcc3tr7+P0AchSV8s3wMEhMF6i7HWPd/d39/bvmXZ/P4DgcqxLRiECAAAABmJLR0QA8QDQAAABnveiAAAACXBIWXMAAC4jAAAuIwF4pT92AAAAB3RJTUUH6QYcDCoNcNC0nAAAABl0RVh0Q29tbWVudABDcmVhdGVkIHdpdGggR0lNUFeBDhcAAACzSURBVDjLpZO9DcMgEIU/IneRQtrQRGICRsgalN4gW3mdTEBpt9iSa6fxD3ZsC8KTQILTe9zd4wQLBtIg5m0it584pjSLiNiSbw8LQNdUUSICGEJy11ThCytsM5QGiukQkq21aK1RSgFQ1zXOOaSpfkQuZGJVwk6T4ksIL9/AFZATEejH2GkJ0kB5km65k112D7IFiqNAP66/BNpUG0OLjizcWhl+5eRher7ueO/nYcoa5y9g4jjY9p4FZgAAAABJRU5ErkJggg==",
    "pup_ammo6": "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABhGlDQ1BJQ0MgcHJvZmlsZQAAKJF9kT1Iw0AcxV9TpSKtDnYQcYhQnSyCijiWKhbBQmkrtOpgcumH0KQhSXFxFFwLDn4sVh1cnHV1cBUEwQ8Qd8FJ0UVK/F9SaBHjwXE/3t173L0DhEaFqWZXDFA1y0gn4mIuvyIGXhFACH0YwYTETD2ZWcjCc3zdw8fXuyjP8j735wgpBZMBPpE4xnTDIl4nntm0dM77xGFWlhTic+Jxgy5I/Mh12eU3ziWHBZ4ZNrLpOeIwsVjqYLmDWdlQiaeJI4qqUb6Qc1nhvMVZrdRY6578hcGCtpzhOs1hJLCIJFIQIaOGDVRgIUqrRoqJNO3HPfxDjj9FLplcG2DkmEcVKiTHD/4Hv7s1i1OTblIwDnS/2PbHKBDYBZp12/4+tu3mCeB/Bq60tr/aAGY/Sa+3tcgR0L8NXFy3NXkPuNwBBp90yZAcyU9TKBaB9zP6pjwwcAv0rrq9tfZx+gBkqaulG+DgEBgrUfaax7t7Onv790yrvx/c7XLRd6a73wAAAAZiS0dEAP8A9AAAgeqn/wAAAAlwSFlzAAAuIwAALiMBeKU/dgAAAAd0SU1FB+kHDQ4mKTYn0mUAAAAZdEVYdENvbW1lbnQAQ3JlYXRlZCB3aXRoIEdJTVBXgQ4XAAAA7UlEQVQ4y6VTSQrCQBCsSE4eHCFB8KJPiB8QvOQRLpBH+QE9qA/xA8krRJhAxoPX8hBNJrOIwYLOLElVF53uAC2Ifgiax4es8t+YYtGKBCZ5NF3Xbyb7DkkVsVMkAECd/LhdIBIJHKNu2qz0ilDlIO9rqhwEJXFgvVISW9bxvlM5mgDAsKP4yZyVrYOr/kUEkUnLiZ35QGJGIj7VMXufDScAOPCW+nl27w2E1s0uMmx/h9/BcOPe+xyoIobIJACteDpxCSC1f2doNktHREfq7gWrBl4RB7npRNcciET+3Mq9h2m+GqOqqmaY/hrnF+4kkRf23PUoAAAAAElFTkSuQmCC",
    "brand": "iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAYAAABccqhmAACAAElEQVR42ux9d6BlV1nv71trn3L7nTszyZSUSTJppEFCEJCeUJRAFAERLEh/KA9E5RUVhRdAfCKCoICAivpAURAEqYoiTQglJpAQSK+Tqbffc87e63t/rPattfe5UzKTzMS7YHLvPWeX1b72+8oC1ppvdH93YK2ttbW21tbaWltra22trbW1ttbW2lpba2ttra21tbbW1tpaW2trba2ttcPT1lxfQ5qbGAVghggtsp8QACIQk/uTwID7L5jZ3mw/Z/8Ydj8pXGMvt1fOGubFyn50xJrWGgRQVVUzDIyRGCYj2QiyI9lX9jsCSFxE4TsigBkgYtipKAnYCaA0R3R0a+1QW3F/d+AobzMA3sOMM9yOJvuP2ZIGuc3Pgmzcd5ZOEGnG84TwDwCgFb2pYv7rB516Kr53441HbiS295qB1wJ4GoDKdcIzgdBZcUet+Ys4/k3xXsvciMOYbwfR8wHc4hjCWjvK2hoDWL21GDgdwDlICcJJ9v1tam76IEhMxz82AsDC3NwRHQiBvd6yFcApzddgv3oIr/Y3hx/suF8XwOgRHdhau1dtjQEMa0G4e20dBlLdPfTm72VmJnbWw627dh3R4SjlhmXgbZCaVt6o1t+7QRJZM2qtHaVtjQEMaX7XmqjiUrcocNr6DdQuNBjWKGBmMBje6mfDIKJoHYCFYESw/plBg7LE7MrKxvlBeRKBVVmZigg7APSXy/LwjocsNQ7EZy2lcc7mzRjvtGGMIRMgjNB/MszenndjddzBXsARICAwG1x3zz2YXVlxnwQ7aK0dpW2NAey/hQ180vQ6vPvZz8bG8XEYY+w/Nh7NCwxBMgAHDlobmx1KyAxmxuLyMv7npz71sn+/9Zaf1orAjH0F0QsZ+M8jMQzKaHGi28EVl12Gc44/ngb9vsUnXd9J2Z/GGGLDYGMCIwApIiKA7LA9KLDY6+GFH/4bfOvOO+TkmTXr/+htawxg9eZVfwCAIsJYq4WJdhuGOWL5iWWPmszzdMPMJEBCjHU6aLWKdQBmjGECYR9ITdw7C2NYU7WOaSJ0lUaHFFpFy4t2a/2QZResLLNitgzMMjaSop0s/Ge4Ggxyfd+Cgvfdeq21g2xrDOAgGoNROcnfjIZJZd+D/hJLsK4DEAep6aSydTFYXqKOBPkTmnVxU1WAMbHfnqojn0KAB4nIjSBe7ofCJBwC4r0UXKRHbmHW2iG3NYBm9ZbQjf8jqPjSmQ44yiDh9k+xNH8PCfFp6tLeHAkFQBFB265JhyWYTUKxOfoXtH5qluMioEFEFcgJozUF4ChuawzgIFvY546Qw/amSPBUu4eC2JTXENXscgazORImAAViJLHmnlVZF76V85wrMuIZrr8cY56SzjsNQTw+/netHZVtjQGs3pKgHSCqv/aP9Cdz/SaHmIMCg2DPOYiIoBQl7xpCW4ehBQ6ghw+WHaRh7f4wEKkHOSkvIM4YH6kIpNa21LHU1lZr9VYzAWLj5t+o4YacoD3SnpnLaFQKDmeTQIX8iMSfbHF7cWk+HnamTGRUNsRIKQWdDorIeiDX2lHa1hjAQTS2mFf4owZsSXOApDkQCUqaydxwK0CEI8IB2PvxIwYAR8z+b/ZdZRbu/+ZhpmMgOM5FdTa5ZgIcxW3NC3AILRKH04+bYmgdUMApvSH61+qC2DGNI+I28/EJ9V5yVOHZhjQlKGXW+zjmRkUlnwXDzGbNAXD0tjUGcAjN28gJQVH9qiglhSotSUtI2eQ5R4BgjNVYOEcYWAAWTCmoERyUIqpR0H/WaTAblgzPDX2N/I/mtsYA9t+SdFgKub8iQRip0GRhPzOzjxOOHMD5zWoII7OVmUeAZpgZJvPTEcA2po+soa6sQlAZAyBoA9I8ScZIZIOJSCkGKWjVSzQbtibmmpl5FLc1BjCkOSJOQMDKGOxaWGBjTAiIocgBAoJnEXSGUoTpkVFo73kjr/5HDD0zEXLP2+Edk31xIMiBMbj2nh28POiTYYCJ0dYFzty4Ed1WO94otRLRuUFV8VU77sZCvw/SGisrPcz1evKVmo/QHnOD0CDaAmAEMd0BIGLyyQzuciJScPAmgUkEXsEwW1OFiG20ZmB1i2C+gwBTHaE1ub/bGgMY2upO7NtmZ/Gyj3zEue44vTTEBXgTn3H85ATeevlP0KbxiehfT1xqlHjS/KOOSCQgsQ/KD6HN870efuPTn4KyBTyIwdg6NY33/fRPY9vMenCIEGxmSUuDAd7w+c/j23fcAaUUCMDKYJCMJ5/DwzcgAMAEM7+TgQcDQj+pa1Ce8TGIGHVokhkw0q0B6y79ogJeAMLyAxXKXGMAwxp5fCwq5CtliRv27AaaIb+ajFwcDNAfJFl9PnEwXhjDaomy+w9nMwY+FykwAMOMhVRiY6nXB7EFBI2sW+QHIPJ8/ZwsDWKOYZYSUbL9d9ibs6o0g7cAOBEp2Q9HUg7QvHLQ6EYTTL4HZltjAEOaI3uZybY/W9bTs/QP2MA++zXVAvIzp7971xGpnmVtC5KpSmE8JDz/5GwYNiyIxRDnyb0hl6H2HiV+ZwKOiPZMIaYqrNF+qxkd7CsAaG1NB5QPUCxzjQGs3voArgKwhFgQJIHKs1ifgoHt8FVwiEAh8tbRXoKq10KFiIjGtVJjZFh7GC7mDKFS4AUweHCQSbaGXBAv0ZccYRtYEHAcwGPBPB6DADkzgGI3CXkyQbiCACwqor83wA5YlXoXgF3ER8qssf314n6i3cEjTj4JY52OMK98shKiXpDMuu2ZUgo3796N79x5pxy1Jg8mrDGA/1rNLfc+AC+DnaeQCCe0YFk3iAlYx8DfA7gAgBHxQE3PhnCa+ceOVcb8QUWYZb9r7RM0GJqAHzLRKwDsOViSIqVQDgYVmN8J4I/9OwulThkY8xkAE7Dh/L7WR7gVHjEL7kH7e2bnEwF7FNEbCXz9WNHFbH/5iHkBqcY7gU0TE7jiiU/GlqmpUG+tPudCSxN9a2mND1x5Ja66667kc0U+w/GBWdZ0jQGs3gyApFhfrmdmfxsAPfG3FeKpayxIEzLwQJu/oGDgfBkfkKTlEiYJNHIoAxn0+/7XoJJ3tIaxRYJCDzWRDOdNbIYoQGNKU8bgKsNcAcBsf/mILozAS0ICklIEXegIWRDVhD6Cc4Ct7sBRA7BLI5EE6hJoc2mq2YJI+e/cnO3FA6DYyRoDOEzNQswOTRZNaL9JppxLHG6Aozm/X74icePd21bZYCZp7ENlgYpB0joVx9NNFiAgu3uf0ESqpGQ9WBVO9QFcrnZ5qNzEKE2Sic0AP6hnyo+CUYp5JwauIdDLAMwe65HOawzgsLWgHjc4oYjAbP3OAvNTSuGkdetwxoYNaOkCREDpCo4opcDMuGXvXqzE+oDEhzu/njkWMLB9RepCrxnN1kvgCTAdrMYq2YaHtdsWHWEQ0iMVRL52GnEdsRe2Sj0TKDK1ysAIbz9ZZWAEtiJ0HLx9eg/g4ggFbd6nbY0BHMYWgenkw1ognd+UhdL4H0+4BP2yhFIaIKCqKnBloLXC7sUlvOBv/wa37NsbYvjoMO45R+cKBOXhCK0UNKL3IqYwi3oGPtAhD/wFkqjhI95s6ELjm5L8Rl/r0CGBVvanACcpBU0KrUyzYVegxUR/jnYRlO6CY5sFrDGAw9Q4BvElKjpxhpiFCrv2z6lOB+h03cVRuiswD8oqRxHN4WQArkNJuK72JoDx1U2zzEYSTAE1LdsQ35dCMY1sDKkOTsQnoZbMFDUAzgIwCUYRHnXiyfjdbeehGpQw3lRQCsvlAO/eeTPdNejJFzPhCPk478O2xgAOWxsm+jhE4FBkEoknze9SSUwG4fyxcJmrInL4umx7ocGRiBSRBSsiCCDGR2EUMZjxfk//rcVSs6/ZDqG1WGRVFmQS8RoMNganTk5j8/ot6K/0UYGhiVAohX1lHx/ccwcEA3DnrNzHIz0CbY0BHLYW8H0J4nl9Mm7IbAOKC2vWdnq+gL+dDpsS4PAyjUQDULF2ISW6f3qvz33IDJ6G2KAjNNsJ3YemlUJLq5CyHaugMcqyYgaHkuYSkiFmGFNhYCqr7JMFSblilKam1igGZ/XPjs22xgAOU2uS/wnpkowo9RtQFAjxpnVQrVO6C88/jMiTI14FIuUlvlYKSnsmQGnKoxthGruQ9DN6CI80cTjvHYCW/2ih18enr7sOM+OjFnetDAwYShcY67TxI5u3YqTVjnwhQ2VkNUbl3uEPPshMfQpTs4YBrDVg+H5PgfKaNBdiP9rUEpRPAlhYYlGHoc/coAEoBa2V8AaIFODQkfqAPQ+7j7XiBAO4e34Ov/25zwbNJJQ1ZMaJU1P4y59+DrbNzMgFCJ33kY8e2nRZhfDFzuWoKQ0CO6bbGgM4gi0QTG7gu889fSWuqpoTIRExh9XP7tTkAszBdaeUC1+mQAPihT7q3qU11E0AX1z4vpziZPYGxnsvkh6jNyhR9kv7gUJO/EShDBqHwEdfnI0adJoHAvEDawzgcLeaFyCcAMJWlCS1QRItWqQR5fibfzihrYimmXlutNXSnN4dQ4dFxqH7jMkHuVEISCINMn1THWeqKvi0tUvr9eoBp4OBtFkaKpgqIiouPfkkumrHPQpEbJQCjLHJNGzQN4bKyqCyigwb65vj8iBzBlVknI2JFY0xQk0cS66Dm83A+dw8PJBrmq0xgCPZxE6MB4iKaFQ4dd8FpHn6j1uPpTlgmHnrSln+BZhXQKQR97yH6D2JqvhmG8hOLpmJs3sImAIwBle+sCBl/eWhwzLzAZE/eaM/9VTMGOY3f/bmW/b5Pos++eEp2KIbBsAiCG8BcMPBTy655MZI68eNj+PnL7oII+02BoPSHtRaaOhCY7zdxsapCceeU0yDxAMd9hECnWxSZBatmaRBHdttjQEc5lZLo/GQc9OFQKhKk/4nEeHhFgY6YH6o/ePg9t9qGAWJ04i0VtDK8xbrOfM4WcgEDBwqBtQ4gdw1zJetOidp26dAHwD4hoOmJstEDQilf/jM6Ch+4aKH4riJcZhKBABpBQZRZapgoyR2VeBxilpE7LMz2OEgWqyGCP95IHgB1xjAYW6JG9DbyQkildB1dC8lhUN9kk1T0dAjkJYmX6GVQlEULnBOmi/xGv+rqSpUxnijwD/GrPZ8AXl4OlSrsoghTRBk8MYxA/2yQlkZK9eVPc8UZRVPJ0jyN+MTCIQVrnDd0gJ6yyuAshmCRIQ9vR5W0qJgqepxDLc1BnCYGscfaTKP3KlSqg6zVClm4CkA60ZGeL43Zm3zHI0XAURJnj7QAM7FUASVXWvYVsOqjMH0SNer1mlMQvI2+ykR0eRIFzOjYyg8duCuq2EHrk/zvRVaKcuQhIdDTm4igFlZJz/H1ygFkCIOJUwoOfvAI/32cw4ml1KE2wfLePUd38WuxcVY8JQIlTGYryo5F2QPSj72dYA1BnCAzW4GaMN4PAMnw2XSWW85ebfxeGXMZiQ0WrMfIeOCEhRPCCUGMDM2hrc//XKUhlPEXdSoYDDIuOJdJCIFHcVz8l64E8ko9oKIjDFeW8ZEt0uaVELCSficQxMJhJFOG69/8o9hpV/aFGIbQxzH529yv5TG4Lc+82l89dZbbFdE6s7BtjhdLDsKUmRZSqKHiRng+oP8eWwEwiJXmDPlqu8FYED0gIAG1xjAQTRmtJj5lQz8GIAKzOSFua8mixoM0NwowPL+D+8osL8wrAp62oYNQIC72B/ymaBq9t0CtXfsIKlPbt9DURNx3RO99ZwhoN5p9SL3WRyVIoWTp6cRWRiDmrie6+/KYIBuUaTdaS7Suf+1sJzTVjvPJzYChHEN8lcQQCwObqkYMMaWDyawiUpQknnsfhp+gFQIWWMAB9h8YW9js8GiCy5D8KRNCthCE3JH+ZbE+4lIwKgW2I1s4PKJ3Mty+kp+Y+k1CC6tCN+DEy0jPECIa2lKBG2ChDMgOjateyEnDTeI0OnQX6tKc+q7s9r5IYU3htmo46vhmRJ2odQJGhYrIBowZYXKHcvgJu1OIvonMK/Asgj/+JsArBzsHjoa21HLADa0Wqi0pkFlqKUIVBRoE6FoKxRUWNIxhru6AIhQErDUH2ClKqnqD0AEHut2+PYW4Z079+GX7mV/XJUcLgFPMGQ/V1AO6A9kZtFxKhzxA0iIKNzsfwm0EyrWJxdR+h/bOAvKzUKH3W5H8sZMLY+YQh6hKHkChR9pOoN/C4Qrw72TxC/Ch0akkkhhZiZiK8bbWqFfHbhQ1UqBAUVkdHgFR9ZZ4ynBgvJKPNvUoMydKbBaYuB6BfwKA4uJ1wB11+Cx2o5KBjBSjGL3YOlnMBg8AT5uq9eza7eYJGFVSIt1KuFn5tneyp0KeOsrCLvvLWSbeLtdG2218PIfeQS2bVjvSkoxqqqCMUykCOPdLqa7I+L4rVTll1Kz5mhCPUNQtihHmweW5xIA0m+Vk7Cr8ZPlK0TwP4r1NDaR8wdnJkOQpVZcqxr36BhjXgngaaVhVhQAPY852vW1GAsFQx1QS4OBUsAkAyfF2Y2RfPlceZNrUBlmRWBjwKbyRhJpIpTEQf/xz6geIIQ+rB2VDMC0AZR4LIAX1dHkOmHUvGvxi1tB9GcAdt9rp00qfAEAnaKFS884Ew/eshlGOZEX7WkwwZWZkoh/8AUIYmEhdileJTxwzWNM7VxOrvQbOb5PRiGGbR4OP/I+/VT7qLGg4EdP8bsQ3JRjbpLmMy0IQIuBZ8IP3esiAhD1aKfkOV6HcI45Qx6toGhS+ZIAckZu3bOH3/CFL9jTi5jjwScWP8XSoI/ZlRUxnw/8dlQygN7yMhBBlka9kFf/2/mXYZQz/u71YhYOBTDROU9kjdgKQFVV3hlg1Uk2iEcCQEj9sFuTuntRpYwSKKL1gq44eRQag4z850n4QZrHHxzyOVeJdgxSfd/jB/ZJwY+QvN8zlPASK3dtDm7T2aS19c0d7E3r1rD2spfBNErgGSIsDgb42s03Y+fi4tBlpiGfPVCZwVHHAKwgzEFkwkS7jUKlLuMAiAlUfL7XQ2kM0RCl4ND75fNlYkAIMwClQEoRedg4uMNSODA34aNeLGz5rMsJgcZPa8FBnua8KZ4QPnHCBMLbObP9AywnOiupMcH4/EdCvgaGIRhYrk0wo1C2yIZKLXJLxMlp6ge+NBaMhN0fIkiXvX+PPdpYy10A2XJo2RyHn4rwwG5HHQNoA1jB6SD8IGSojbXa+D9PehLOOe44e3Jtlp5lBSyhV5V43Wc/jyvvvCORdodrEanpg8BqKGT3IeldRgip/Zw6pwJCVpc5Akmrf+hpUHwfwwEkpiDNEJd/wJQ+pAE3TMedHhoST0X2OUiRQXHoiuUKraLAyx/1o3jWgx8MUiq4HeXRyTF8QbCnsJCBgBu9jROdDqZHRpAUWm+eaQCAIlomotsY7MF/Rsxf0AB+iAeIu29YO+oYAIHwI7gdENVltVJ0yoaNOGfTFlTGsK9V4e/wht9KWWFqJJbNd2o0N22Wg+5XALfjs+V7MiBdqMbCXEiu84ZuLiX9V7R/zpU/S6gZXNvxqTebIRQUobEEN6D4zmsVXvuIpXQ8UCgdmIQ0wSFqRJoIDz9pm5sPG9mUD9HifM0jZ88AfJ8E+u9HZcCJq5H9YWeiBAiiiXhNtyh+vl9Vc/ZUdnccSwRDBniAuPuGtaOOASgCvs7LQakEPLrrWLPQVL27mZzntjIhzTS0w2W7WfMjSz9j2PocDQCEJM6hNqQVgcFKFU6sOghX1x4isdbZ0X5mQCgaSOk19F3q5mExGtyT4R25/zB+zA7+YzAMS5Yh0QlEplTHHYVxQ8LryNIDWWvxcPdazK7/u6eAu7pFMT+fHZL6X6Xd5wzA7eMW2eOzJuOnAMBYAVShlGbgRB+jbgyjMpUrw6KIOJxokUbdcB0/OFAG4DQKRfZsvxnZKUWExZWeUkSjADYmNxqBmFEGi2UYWv2dcMXpkXMNud8bJxCrGMw5kDa0rXJNJNGcuVACb8hvazXyAiRPYOFqrM1NXnaQ8se4WRV0bB8t4vmDyZNykMT8yrQ0AFwB2L5xI/7z9tsPYMIeeO1+YQAETDPwdgbOh7TOrAShyip7LbA359ja/q4xZSCAdCGlu4cPtEy1S6DvMviNYFyKiIWzDxmpGNodFiFMcl8dJ37KCBW1Q388HO7+8KSRTgz8G8W3nHORbCfLR1A9+jdKZjEpQX+Sh2fUp6mh6n8kXO97k+8ARHgtw1cOskTqU6CyHJqc2AXOGzX8UJkvBfEoHrbihUGsuZBpK/XiJWFKb9q560C2yAOy3S8MAPYMvAkAY4iBPCKvE2zSzceKlC2syaaxHjOBQIqgarjtAeoAlhgUM08DmBKapd3nCVYnVHb7SSRuZqQ7XCD66YeJOEtUWW+TN1yaxOfn+IGfRKaA/kcCkGY9QdCoeIf8MJs3+bUUufn7Q/drUlh8TI33DcM8PFhZ06aC5sBhOghIvCH5c9Lga7ttHghZfYfa7nsMwKnasg6dNzGHkapWhKIo7Pq6Es3pmjnJlIFKFKB57BcE1NZKJSO8SOLrlBu5rSrK3bj0/VXMDxLnfFqgixtGYSkkeY67MvFtc2IeBNp0E+NjYUmgfD5LgAX7ikuShylnij8LDwcHfSE9QSxd5GjjS7BWOg2QfpzUPmp6Yo6+imlKvT11T4b/0UDnBADt4j45zeyobPc5A1AgMEPBnkgDANjc6uKn1m2BBqPk6LAiENpEGOm0sLXThTEu24UiAw8eZCeFk/ptRFA4sPLtba3Rq6pEXR5vt/Hk08/AWKcTQkLJSQw2jG67hfXjo17FDe9kNOn4wh/GlKTtJIAbMv96/Cr5nbJbg00upX7yLPuJ1QRkTozwUiScr04tEbITVCj4a92GF0ZQAt7mj29YIWkVQv4eBxjNrnqQU9AC3LPiQcACcHRhXQeTg/BAa/cXBpAcqbShaON5607AGKkk5UrB2gp6pI1uq+sOb5S2XEoWoehF+IhbStNmgBcIKhTDFPt8wET7TFWZhX4fLaUSw3dmdAz/4wmX4ISpSaoqJ1+V3PFkq84YgGBjDrmhZw2Sjbx7smbey90uniIJzFcLajojhPzFEAdfxhmy5lNdBAe1vo4JOKs6mhvhlD0WhBbgz2YzO31b7Zo0SDmog9nwuIkLDrEm6lpAPU/AA8z9wfD8/wd6u3/cgAQZlYKSGQtViZYqgszQjhgqtmy6bQwK771NJEzqdhIQgGFgY7+q/hzMi6gjaAzgJiJ6eUvruwZVBWWFt0mkj2GC4brLmlTY/b6wRhTxsVsSrsjsiDofS6SeG1te+hYkKC+H6SLwGPT0RNJb1LwJwc8ek/pbSXa42a8W3sLDiByNanuiy8QYowjy1pShIdhIrf8prupQ2IZBp4cj/1dr9zkDEDncyawrLz0cESuxgMawJedgiNaR7bpFbcfHzNvlB16ouMdPABgx8ilJ3okoLOl77Z7ivdnRAcGiXzaajShYK4RIszXJlk5Q8ChmsEVUpzl0hgOPII9+eTyEhUNBqs3pa4Zb8OIE3UY6TNZzuGciPJOQ4JfhTUkabvCAxEu5Ya2Hcpim+awpU7JPRNrtu/+iSsD9oAEkWzB8oslGinkhD4ogW0giUUldrBQ6dzQj3YWumYbXSxNcoMDiSBn/bkXOrk/R/dwdlTUXrchQ9pCNaJs3qN8pwBUz8Tn5IlVBPOhnYCJBeF9YeK5PMqrD7UPL4zfNWsIsvEYS3W2JVF+FLm2dPZV84FOQmQEYhjGlxXFU3a6XnKgJ5U/6i4xhDTnLR9MBs5IHZLsfMACGK+MUczHhGD35M9kYxoKFUVIpCvo9GzB5YzbYw3bvn795C7Sr5hoBLpt8MihLXHXnXdi7sixUCcCItNCkgAWIlGMACXqVU2IN4bKEsVyW+P7Ou9CrSmTYJCLBImoYHInLdQbeJq6fMs7YOjGJrVNTyK0TGUeQIvU5QrHK7s+tqwTQpyBZVyVEOatOGfr+znswu7xsX6vsEvgSPBpEZ65bz6OddnhhHlglu5fPeT4Wyi5MczUAAKqqqu5KWfaR8Rr3h1FAH3jgKgj3vQlgF8wL99CCBuC4Q3QLMhQRVKsAKeVixQMxsAQU2q0Cr37MY4QD39IzkYJuFVhYWcEL/+ZD+LqL+pISDfBmSPDpSzxtqNShOu0HH9kds3P47x/9CO5ZWGCqKb8ZcC7t45yeG4A+A8bLHvZwvOqxj4WJxojsQHI9+/845uAQAayWcxAKhPjYBsG4crqLakuKe8gu9coKb/785/GVW26GJhWP4XL3T4908f5n/TQ9aPNmVFUlmECD4sTI+pEGguVGj8cvBCtnZj67V5X/DzbmP2w5B50oAN8ywOsJeMDGCd8PGED9VyZgGYw5U2FQDmBMVA80A60Wgfo90BLApQEBRFqDAIwWBVra+XGJ0HZFJ1MDw7aWLlDoGH4QrHu2zwERw4jSXsGzIGDp7LGcC1VLLmDDGAwGmF9ewfxKD9kD5F2HrIH2K2Oz6jwlNIw5pBZIUJIF6j5UA4jMQhJ/E8PbX94Sk8/IYSz1B5hf6dXMesCeSpRaQXGW0omKbCNBNjxDEFZi5lbJlZoZ2KjPxv4A6MA6otYYwOFqwlwMxuAt/WX891uuAoFdvY1ooCsQtNbge64NJoAiAimFQin878c9Do88+WSYTLrVatk5GzPbqFoTzRRK7QNIGeYxAKMprNDY/+YNL2J9JYDYcPtq7YAZAmkdB8gimEZqzA3A9wFzHYIrbsKNc5FYQqu8JKjUzKE4atNENAZ3NZpczU9ontx4ymkdWK09TcZfKhzYeh3T7X6IBAQAKOl7WapKXFfNr37f8hyQLUinKDDf71tCqEwwDHIXk1IEHwkiivMaABsNmz8zzD0DpSo2yjBv8++JacerqMmIfvNEHaU0eeUINO8CoFjDuu5cS02TzKV4gN1rqkwU1CRqIP6mZ5PFWowZHnTj/fIJSCmdAGFQzR2veSp8nLMDQtpFgS2TE2i7Yq2hSpG7Z1BVtGtxkWUdwMZ5fAC1+wsDAGK+vxqifjUzfqHsEmBVYKUIFYNcPnuCyTmxSFQv70JAmxnnlIZhrWqWz7e7RomTq0SCiXDWRReXH6DbYEeonEyYimpQwVQm2fkJ0BXsZI7SNHy1uvd7qOtddOBg+BsHwl79reyi8kgh0V7SZCvfLa9NRKA2U7jYX2UM44TpabzrWc+mclAySIGUTSdnwyi0xg927cKvfOyjtGdp6YFK77V2v3gBAKww8E0C9sFKYn96bbzMrZvHqwhUEKENYKthPj5cGXxI7AF1+xbyHjF7ygYRmDKKdKtsGrLhSHyB4bWqOJeAtrK3R67TuP5cmAzjewc+ly7OwHtQiDgW0A3QKAtTOJ5AmBNiAArzqZAuzProm0eSMwwXkECEkKzV8CoG7PniyeOY3VpGrl7rSi4pGrwBDHChFJ20bl28w4OchlEohV5VoVD/tfIC7q9Q4D0AXgqg8KdcKReyT0xQiijs4Xiitu7oQi0M+r8B8K8wYBTZk1tVxTZA0GEDQNy0TAQYBhtDWms8aNPx6FclFIVDfYQ3jgIDMWywYWwcLa1E4A0yaWvdi1yxLQxCrvilYZBhFHaA1p1Yp7cQySA2fFPOS2ic0Vy300a71eLBoA8issCoG39VVUlyUsJ1AtdIe9RgI6djRkpf3HANsT0MhQPTZHeODgP90mos8NoYCR5hvT2dTgetosBgMHB52O7hyu4UI1DX3PPS3DhoZ96rHP2sMSzNwOeR1AXBA7kdMwOcGeliz/IKFNHrDPNrAZhCKzzx9DNw0vQ0jD+s0YkyBmN6ZATPv+ihWNe1ZcJYWd98OShhTOXqRAb3kBOMFMiQmTHa6qQpxuS1fIXdy8v4f1d+E/uWl5ntsVIgRTCW4WCqpbGp1SEubZKR8g/13MZrsCHRSAYcJ841p+gYBoMUEbqtFu8yFfYwwwxKKJsxSaQUqqrCeccfh8effkajyh2IasjqB1/YKriHNYOi7UMg9AclPvTtb+HmfftARBbQtWO291QVpirGhNZctAowOGACRVGgaLWw0xjMD0pUpgoxAD7tcLLbxc9eeBE2jI4K8h8yjkwrkbUSiDxz8tgGQ5PCtTt24Gf+8gO4Z2HBP+ELCngagMVDTRciogeD+bFueT2w6A019qyYgYrAlePyblPSvzHzVW2t0a+qQ+zB6u2oKwk2rK2U7nRW5jATZWXwqeuu83/WlL+tU1P4ybMfhHXdkbARR7QGlBLAdqYOS3BLfiab+/ue+Xm892tfwa4hZabP37gRH/rxp/G6bpeCR8CVLGNf40I+UiJrbkhRZUc4f5AYaBUab/6Pr+EPvnmlfGWgip+98EI8/owzA4qfRgnQqvY7wbtAh0cMJu46p6NVAP7x2u/hKzff3Pjc0VYLf3Hpk/jRW09ApRTYGAvGKQWlFRaqEs/+6EfxrR07Gu/fNDGJy84+2zEA15Vh45ABBgIL9O7dZDasqTjEzLuXjfFYBt4KiIIwcZrlLOYQBwj4VQBXQWvgvzoD8Kofx6AsCXfJFiZQkQIp6SqLvn1hBgZJU1MpG43NKJWawIO8J/3BAFW7xVCKfIBRKFfd8OxgGADZ1qDwGQHg/oD6VZXuqAg5cKsowimXsfJP5gUYNnWc+lLyxIHm0gqWwalwUHJtZKSJoIsWKgLKqnQeGyuPTVlyf2UlmAj5rPjxBaSThyETmfBPwM8GXyUP/3P1xT3QVkNWmjozzPDSdr6PHCZ5zDCAorR0T8BOAN9HjCWI/lqiAszHsw3giLHCQWIhmeoAjgUJ4VTCfFtJD0BgHIpVvQBJioURuSPDANjCtOSLdjSG/VG2VWWhO3+jF1OqobKWACNj7NKQmPom8nEzVqtClswDEvNAskBm07hZc27gXaSBzQjuntNC+pdHOxFUqKYWprg2RFGAVKKPLJYD6c9722I+hnVstEKYutsfrsCEPbas8qp+8HIxALXGAFzdMLv2fwPQZ50ZHWwpImKt1FS/LN8L5ovZKb61ZM/MHYZ8I2cr78FzQUAUUPZMpcsFiA9Y8khziCuQKrnP/qMAUq0isKIIlwdtUnx/aD6UVvq67TOy+PpsbsSP9LguONXZdTApSiRuWE1asZsGD3xaCMFRBxGU1l6DGHq/n6uA6qVdrzHk/P68RrOntCzCcah2cQjNJ7AzEeHlD38EHnHyNlRsMSOtrZaqAHzu+uvxJ1/7qjf1goa72pzc23bMMIAlwC/4HMBzABI2PtIqAPA4gIW42ZEVgRDrWnNyo3H3UDAbwhfs/dVshChsaAT404Ep23KZh5ADgp54HKQJICSUSBYKwH3eC6UybKN2UXhZ/CST/OnlPBQPAHwdhP34+X3FJiJy2VwIk+H3e/P9AbUPHWWDhJXTahSb5hzkjFX2Q/JeAtRIu10cNzmtVpYWaGBK6hmg8vneIHP6wPDtRNjLQ9OFEr/iWRs34gnbt6N08Qeek2qtcfPePbkWaRNjj+D5RMcMA9hf86XqJEiYwD1BqUJQQ1dVrLyEs9eFdfHmJzEDtmz5MHltN7sknFTTDapAzNjLYSBpycabXYX9tFJyRuJaKeuOM67mKsUf7I7k9sXSglqxGpUg7FX4CyOcHdH++LBGc9qe/NMUNEDWhMjPdZD3KgI0rItVWddgreRjLWJDaAl5rdNV1t9fefbKYPDeW3fv7MHChJ7NsFNdvnEN8E5wPVmwgAWrctI1xqA0Bh7u97km7PaZ1CLJVXZVtMYADqCFnWmSDzzelpjaBzahvUGJG3ftwqCq7O7z2WnWJ4c79+2j0yYncXynw96Ws+9kNszYPj0NpRRMEe2+rCqNo33yPCYR2T5SwRFXoD02ho1hjLU7fNzoqKuz6MImiOyJxGWFHfv2gZSyrjYiJm2T7BUDk50OCq2FwG3AoF1/9xO81+i3GL5KDnV3mz7RbgiY6XaxoTsCLaSer3C2cXQE8/0+3TM/hwocciEMW7drWymsGx11od9iGBmmWjMNPCE6hiq6tZGZn1kbcGzrALwLDdnC4qpK/sm+PoSJUasEb05RwqPI7eVztm7Ff9xwwwHt2YNtDxwGIK2msJcpSnsZFOPcPpKhZxwCigh7lpbw6n/8OG53fm3xNRjAqZPT+L1HPJJnRkYArYIibK8h6E4LY+s3Wrejl8CJ2i3wbacFqEDwURuWAB8DIMNgNvwzF16IHzv1FBBsWDADUO0WtNb4l5tvxk//1V9BEcGwRdmUUgwGNk1M0P+97GnYMjVZq1OQWwqxvn5daqcjiSDGKisE8jlgblGkwjBStHDFox6DlcEguEV9qK5SCvPlAL/3uc/y7QvzJPvmE8hOW78Bv/+0p2H92FgjAFBL5fZfuT1jqkoe/uxbk0rCsKp9NQwsqNJr4zuVAkjVNJW8VoELjPtRRTT39RtvJH8OjqumzUT0RcN8rfIM/hDb/ckAmijhkJs4Uy4gJjHQR7xSouDJm+s7hAnYt7KCPcvLjf07rjuCdaPjWD/STdSOkGjSboGLItIvwaqtNXnp4SlPWDm0FTEDAsCKSVHBG8bHsBHGdtSw3Vhao90p+Bt33YUf7N7VCMotDvpc2kAIW8bUPbju95cOUldmvAF1CziJXYhV1pOQIHjhynjyz8kTE+FamahDRLhjYQE379mDm+ZmG59eKI1BlZJeptAMbUSETruNrZOTGCkKJlufgpRSPj6Ll/sD3DU/h4obg6YPqClvtiiiWFLSdTDFq7gyfDkDT8/e5VWzVwG49t66CO9PBiCZZ5PNeFDNe/IgQBfrhpOSXSLulO4OKeHcQsi05MYBsE1isImG9uhK9sfjWqlEnrGk3E7UI8sUaDEZHnMIR4dRdq9F1dlDxa6Un0E1KGGqaui5eSoFBKJnJMEiPFOSQKTAUMQqxhHsD1UBZfQfiy1GaR44g2clxi1PtR9JR0QgHUuw5d6fgGE0gIAMxrb16/HeZ/80TFmBGaS080xoDQXCd2+/Hb/0sX/AvpXlfBus1qn6FcEP6NbVe4aMCdeaem34VJQR6cMRH3B/mwCH093iW/15Ihc8xpAg6ryhJ2l3nG3Iq72HHEeRAjHclKnXwx7T5PcLdB+Qp+jEChwiwJKWgIJKbIzNBVhFEHOm1NeoZchC1dJ0kzGuCsWLOaDwQf215H2M9vQEwZupAb6pzVzm2ZCYZhPxh9sYaCmFrdPT0vMZxqyhsGdy0h0SG97b6mqtl6sKv/WIc/H6J74OT/6Dn8KTzn0cuv05/PK3vgUFFAZDeXGSar2uO4Jzj98EW4VOwTCTcYfP7l5awt0L83IpdDK+Q2z3NwPwAzp8T0lc7MLV4pEkEb6apsRGA9inA+yPMyVuLC+J2SqulHOAYc9IHNCC+Vho0McO1qeKnCrjcxmkZGULMuVvD1/7A5X9gxokf/6+xD0W5kaIchfzQA3nsCRWVzhXIXK0xCMT5yGgou4jSmrC1n0V5GMzkmPPIRiV7JlY68habb0IEvdGC8kASkG5NG+3fc7vG/NORbT8hq9917zxa89kgPDP//FvBQOkiKqK+WLA4p3K7hNiE+Il2Gtfxhg8+tRTcdHWE6BcOrkHJzUzPvDNb+LN//5vEN0r0h1zaO1oYACHpQ3z7njU3Tuu4q7Jg2Hc30I5WKV5WRXUN/ey0AO/4RKQvSa9aAiPEITnjUSK3n8pQRP0SNA0GrycOQgeapWnwxIqPoUgxFqdQn+F900QEanmOABJj+Q2N4zANMKQAqCQaU9EpG1dx+Yzl9xrGEmJ4lxDqa+g/DU91IU4nVoAZEyMdHRW4paK+RcbHpnvR3sMVgawxJFYBKXbKtBtFTZ71WEiZJO8MDE6ko/gsCQHPGAYgGgJzQFe5feVQfxVq+uS+wvzt7dQvtIphMzMFMVLg5nR/HxOXiDQMlkj3zMfSkmC2YOQqsn6zIbbIBKzXwP4h+ZLEQJ6yGlbTbMZ14GqijUBRmtiEfcf6ifIGz0D1cpWerZScTU/AyvtC/2z5MfDJiDVPCQvDXzEjc55ckxaVYrzRwxrhgEyxoLA2jn8gschalFpvobrlIvpyNoaA5BNSLcQfE+c790ArYnPKAW15NZNMLm6tmWlY1pAX9rKPOxG8YrEBKltIU7Mfo/U+3HUQEoO5r2tkjTkoST3V5Lo06imIB7s3dBv9mcNMaOssF4V2KTbKJQKSRr++k5R8M75edy0dx9YWbWX/dnQRMjdtTJfQmuFexYWsE4VdEKry4qSCtJEYGxudbmltVXljNgX2bCku5NzHugnW46VCEyEdruFDWPj/myDRi0rbqHISbzZVGiFkXY7MDoW/yUCzEofpl/aIDNfwooBwgqqxeXk+ZS869DbA4YBuCYZwHANu6nlglke+Hngr3dgQFCP62SVbUapIPi/60NapaO1goTkdObhW0Oqun5zxu8YeZRkAM8S29pvX2eqM3GLNH5lw2nomWkutAJspTYX56+wUlZ4y3euwW/3vwadEMGq3Qxtmgr8z3Wn4MSNI1QBKA27sFygReCxdROYVLrZbMlxgUzip/BK+hszozIVTppeh/f+9E+jdHkWduaF6Il2EcsMTAZIKwVdKBw3No6yrFK41wHTy1fdhMGOvQ5LsWthGNAgrNxzZz4dh+VE0wcMA2gSTqte2XBjCivtBxb3n4ZAmZTok8aoFeCJpJ9pI9ITnF0ddGJPtQxmk6nRDik7EMlg8QsK/VttqPGepPtRCyGCLgps7nRh2iM2XZos+uUBsBUyWO71cPfS4mqv4CGfkSk62Lihi62qiwEMjLIImgJAzFDUAlUmSaEISGJ96uOMD7Vwgp4AZnuC9PYNGxA1MHg4MJ26eHB6avQRgdnAefuCNxpEQMUwy33wch/QVuPwGc9EBFU/wbimyx5KO2YYgNv3RESPJuaz2ZYTs1EazFwaY0AYA2FrIuLCzXLFM0YxbAc0S9H41FCKXPi4Gwt8icemEFwmz4fsfc45GwNQHGraiXF674PYLrkZ4PaikzyhVoLfbE1dEN95u9oviH+iPWfPVmADi6Qm2/kKLmZhdaVqtW9ZuSKILl6PAnUBNtbRpWgoeFiNhlNIzgSo+buUITMq5yYQHhUEPcgHUoXYiuwpwjNDwQXtw0bYFUfxz40l3pvAVV8c5mB11LwdMwxAu7komV/EwPNgY0bITUSKpSB6c2zL0G551lRicyKohQfAWTmldo62srwkRZJlj9zPrBzJavn0UpPwyy8dyf4pMsE9fR0DYHKIfeh3mCP5UpE0nL4CIXMhnw1jS3wZuBxY56r0Ti9jbDXCRmRif40ABWIitswEIs82u45DR9PBhwnwl2brHYlz+IrLqU9emqzLKk2CEjZyLOxaCv7FgP5wUyKghwZr3TiEdswwAHcSEHFVdWA1yuhuR7JP00pV3qdqOAWZGiO00j/TvJ3wyPTvHIVjZqECBkKK/Usz0glSE+CgVITIEalMSBr1qj9lKOGBzCW8ywweQYvfCAJKapWISbH9aggbFra3rK3oHxGIbz/Oj4b+hr4ZZnt+O0MgvDYyQflgKKmEoU6ruZcjXcqUXQyD+BNmITS02hGujCGdcNf6G8IhtHA8MuIPee0Jq5w27N9DaMcMA2C/oarKiyMCgEKpMCE+Ccy4QJe2Vq6+PIfJTKFsgRLmsaNsCXI1kvKqmvsjYRf+LDpI4qd8/0kcWIhGrncnLra/kynysniosc1SNp5BJBZGxPIYxlcNzojfv8ETqoz881sz9JsFATixSEoe4hzrnQLu2Pd0+oYDINk8gxkVWxWc/AdMIYLZJlsN156Exh2YZdoBiXTWP21aCrl9JP/NkhwzgDEKhMTpYAMgOcoPD7K49TL3ntib2jHDAFxF3cSm6hYFfvkRj8T2mfVQWlngyTCgbA7AaLuNDSMjrggFGizhIX+7Dc21I0z301iAgAlAmL5CMoGa3d+AQZJPK0hwewLZ8uOsVHD7wVRsT0mqqpp88H8bw8SJmpReEBmDSEuqKU6RO0g0PBQ29szIjdEDgQcGT9ZWhgFYBsAMzcbZMh5ssEiGr8bs3GgJFbN8Wm3gTa+rp2Qx1W/L4SUlFjkYdqIORPAOCGbvEiSs1s8W0PR1KBhgMk1M6L8YBuDtPUnHWik8+tRT6eEnnWTBGT/BSjkfKqN0R4bVVVbXxOZPIVt3TmGT7ubNYdtY2tyBsIVwTVMMcvlPDf1x7zQGqDiizU6kEhGTUtjbW8Ge2X32WUoxKbLHhJUlL1Qltq2bQdvVIjDMIZLtxJkZdNoFIlSWsqSkRgCn3EscfyjG4C5lQ+i0mCZGQ9COcWJaEUFVJTZ1u3RaNcouITaApxHy4mw6CAYgw8wbWm2MjI9AjY1ZTc8zaOX0rdGuKxISdGmBHsdnSuabKtaR7Dm8nZGAFvI5Ekh05uWexSX0BgMfjGXfYgDDJr6N/HdxPomB5d4yBmXfuTW8IUAomLBgjswB5ccMAxgmNwwBJTMqNiAop36ZECfFq96dvkFWtomHhBxQ1xoYsTjkNKRyIyXwRiFE0WO40gPPLSCq0tE5VLQKfOLq/8Qffefbof4+WYAPlTF4ypln4cM/+3MoOjbwxJQleFCCiNDqtjHV6YpanD4Mmhv6E9X9ZMgN9icphZELTw/zF2hJWY2l2+/j1xShv2cWHEmLlUs0Zl9sUEyr1SAIFRsqum0+8dEXojMzCVRVOEZMLhS1W1mptRzRjWGZ6cIJu1tAhf6/Ob6UTI/7bnkwwP/6p0/imrvuYpszYAOGmIUwYW+yRXvQHoBCwHIPXMb6IUy2eoJiwr5qkL2RqHHbHWQ7ZhiAbcRoCIAIVWYF4p7aexGQkz5yzggwLq7zvdrklsaOAKHGR7onLDFaAz1koBDltC86JToREGGrjBhmVGXAI5gjsbIpMbu0hDvsIRb1VhS0df2M3V0uRl6qL/IUnMBypO3p1Ji8YEgtWg9IpKDutn3F1HCTR7dJEdZ3uyiLZZgUckun0KvgLtLPpzaodofa3Q6U1oxwzDt7uySYNVGrqRN/toQpyCq/qe2dpIOhj56OiYmrssIte/bixj170uEcWqvdJ7Y32KUX/JcxAcIMZKsYSCcvqeKuTO3sqHr7/T5sAsOBk6u0iNimCmJkMGaod0iaGwKHI/bkSFH7luZD8Bkbg/5wYIgItjIwOchA2qpR0FNUk0VP5ZylVYKoRqoJQ5UzHwKjkKwAE8EwyJCTekMmx9fKk8EHUWqyB//Yzlk4ADjfKzVPxTBtsPZNptfl3osketNpZ0NSx4eW9E3iKrD/5i91syDOwDv0dkwxAIrlku3f/n8NLhHKSN+lmNewAImMA0g30pC5Dfd4CckOksoZjL+hYd8NYy3uWNPQm3RTxXHmx4/nyLMxBkJIhX5wdkPkqQKbyAW8wDXtBdnOXQ1QzZqo8pNEMEQO5ZhKAqIgaD/+b8Gr4kMyez8sDaUE27i4KQCUOhRqYxS5zOITF2Ahu1IR8H0G5inAWEG/kOWgjHuSEq/2lfCtwha/90O6K072oTOBY4YB6ATTFb+pdBEigQ/z4TbsWJaMIApEzhhF/iivSgeN18Z3cjRHKFE/vJKS9CtB4YM6az80DK5YqOcI3xMQ4umbFBWCROQbYgyzDe0TJ6Ku5BhoFlbMoQtx43lJnUs0yibN94coRrFwDJmn5CXwNbFt7wz8IZ91hi/fIw4RjuMMxC3BvYzRhfsayjwLxiJjrBrOVxW+AxABe1tav7RvzNUEhDRFzl/NMjolGFmBkRi5LLFvy6mIO7R2zDCAwAEG4jP2drG0+TnZnAASNdUvUa7uBdoT3+fIca0xAy6jTdr4XotI8f562G7WBf9StuXFfDitL4xDoT58KCUdc9Nrj4KyugQM1zUkqvfDE2yN2BvGznXqqk1SHlykABvWFqR3Qu8ND7D/iUqAZ4Bc75RQuTyFZT3LR5BpQgnhJrkEiSkRtb30yQ3Kk2fhCtjbVmqfPfGnmVjTofDQ71a771DbscMAmIYspv/e/zJcuY4XZsKG4wZLXPfcPMn+Y6UIhdLQcHXrKEajcVDBh/RHSMXYK/Fy9xwFcqqlr7jjNllV+WqwjS/wNRAkV/KitokJ1bqZgvG1mWT5F2U8pUFzCo/11XC8yZJLc7Em8YfLmcmtIWSELvHLbCi5pG4abI3wKb8oW7TanOfMmNyqHg5SPTLt2GEAZBrUWCGyvMQIdC4BLiCVVELRG7IzmIEChPO7kzh+hOWtME5lPqk1Sj/Ytw+3aGVLN2kF5dDpcjBAt9vF6WNjKIRPMRbfhDAHRKFSOH1YK+xaWsLtu3fb0NfglQBxZViBoSumi0anogpufQWoqgonFB34qmF1BCsnYUqphCV2UucWUpmW31EDs0iIjwE1MQptKqGVOOerNw+crc9J9ISlPep0bNHPpsbpT/lOieuQ4CzJOBrMgaBNBHyF0i2W35c/qNkVcVS1Y4cBhFCgLCDCUXlkylFVlPsxShJh7VOdCQT7H8B00cZvH38mzMRKsN4MgMowFUrhTtPD//jXf8E9Zd/BEfFBlWE8aP16elf7Uns8eYbES8kpFVAPkhVE+PS138Xvff0/moiQiIDnT5+Id594gTu4RAFkbWWUA4xPbwmbXEIMQc8gYfNLAASBLg+4pUgcalQfnHKaMPqQ7U4L4UBdibmQyHwJ4tk+U6Hj9GXjS7SCnBFIFb+2f7LxCAoPXpCGog2+cEeAGIRZlkzO0asAHFsMoGYohgnPCkBIKq7ZVCJIpYHr24usoakAjCpFhty7HSpltDveYrCMvb0eZst+eITcdwv9vitlzalE8r8EbmBk9+APgVjpD7BnZWXojKz0B+hAoV0oaPd2AwCFQkcXbmNy0wzYTsoJbcAFPNHVpjHlZMi/DuPM+CsDUIWODACISUOJpmJRRmYPtFHapyEtMC65Fxr6lQxj2DWZZpiYB3Fywtd2qjl/PlHguIe1HTa2cgwxgHqzTJfDxmFXQ1rE0onZZzQKtsbFifPrENronIeV1wpIgDi/H8JhD4F+lACaks5bbzbJbcQxaWhIEJIkJpsWaz8xYCih1AYMIHzSQI35g4X5VOtwEKv1B0TCSwk10mPTXs00NsRnJNfbtfWO/8QkaOrifpvQHFalIEnLNbAhWUZr2mRuWTE1h6N8f0PvDk87cucOH+4RB0mWuaVMDLGE/GkvDeyZBfmCh6+/FTxe7wzEm5zXrDxomCLZefpwEKzUvP8pZBuy75N8Jq+2zAwAhSIUZBkSCQWfAKtU+Lnx9whp2xQEFXiAnDc5U0351rJHGTBe73HEPDzIWSMoIVnDdAjmJOc5/z1MWyIfG9hC/toQzyHekU/MsEWQO07kOjnGx4abCrTf63bYdIpjSwOwU50Wsg6CIcrdmgZHcaMk8kbs58S8CPTvpDJYri28yWH2w9pt0o6H9xrWTKq8/gO/oTndhpncdWTC1jvqtRT3jXI73DrXKUAMNTxUPnSYkpDgA1L/5UQ1DmZVwp2RvTje7iG+oSG3DbUEmicZDQsrPm9SFQRv5byDw/CPqExx5NZJD1iqAAEXOPwgwGE1KI4ZDQAIqqTAfIgVqWQvQxArpRe7bxE5ddi88YG5dHD2KvnqGezsbCPs2GGNCCClQaRASa/SPmXKREpUqBF/3jf2mIIIRnJHZOV7Ja19L0VdzDUYrh4HjUAMgHJJ3qRWeIZKqZbRZFHkXR6626WCRA18augAsr+z93D+bMDWnvJVOfIKUnCHHPtFqEEjRzECiGNIA7DmYSQIh8xCKRWlH6JYr62z0BGbKt5EKeSRafIgI5GtMGLj2GFXWcGeVd8IM4sPWkqhVRTiBNeoo7KHl/2wXAwYgaErA3KFzbjx6bYYiiJ3Zh7LGGLrRCNFwXcuQH9qRkPS+aipwBwJN1J0Jt9y4vV6iutYnd6jipDEDmRSPcAPTU1ofcneaFh/amBSqZ4RhxeckCElQWAeJhyFEKQ8NTNAA3eC8GFsh/VxQxmA1oRWG+it8OPBOE8sXdxRta6l/JeBvQA+DmABB9gU0AagY1UZO/XL/T5aWreIqG0C8HYA2pAAfQ5wdt3+MyAFtI6fBlZ6II7V+0AErYDJpRYunl2H2UHfYgTevnbv21B08bU77sBotwOIgx/9i2Rsu/3IjsiwAQ0qzM0t4BEj01kJ7bgzT56ZRrFlBlxWoWKMJXqCmhiBINLoMfNKlHAt5qb90LoJsiJG3XxP5zy71a5WTXqKP1LmnmjlLH5KpuPmkLJ7D1pHbmBcSbS+v6gswSvLktskIUzc68VSbaHvRwACPIxtOAMgBV0pBQyey8CLAM5Htr9nE4AbAHwFB8AAtD35RBtjfg3AYyt2R0ZYDVcBQK8sFYBzIbCkcLz1Ko3Ff2PXVrnekYvqtDH2I2fH4fo8d1e/7eTds3jtYsXUG7gz48jhhvZQjO/2FvDrX/xXzFXlqm9s6lnFjGdMbsbbN58DKJWq0GSJafSsk9E65xQUxh5QwnDBQj6IPh15Xb5nqdE1NbrBdvdIvyQ2qQXEMOgm3CNhRQCn5TYko6jBDkKCS9NaKiQ1TGcVDYKy50imJT53iqeKXGGl5xciVKMNj+738hcpHOVm9nATgGGPegIVaWGj2qpK7SufZOUUauwPCdUAGKQM4WIAT2qiawkE278pnD7jL6ipfzXDtaHYpVvbpG6c+9xXbkkOnHQ3KQa6StmCpY46fTqX1gpdrdErSyyWMoHhwFubgdGiwMC/zz8fDCKFQutQGNAHAoE8A0A2mPpy1Ta8nN0MEEyUBjGlSUJMmP/VailmKhnLZ1Dk7EgDuRr2QcqQJLEHUyq9J8SKCPwhKDao8RFERV+isfG8mdRMCkBIoyl4tLahDMAJOXJEHCZHKxWKPnpzU05yaQxcNTqXtkE0dCVFaykFMKhi+z7Es88SZDWZWI4nLEiRYfuaSipfJi742VfrzBBRGMAe97kihZYAwHzgij/SugAl0YEHvThk/csKIjjWv505nMXnNz0pUY8vmScPKCb7uNEZkE5wSuBNy0jZT3+B3wEpjImwNj7ZKb0/e/owpS0HcGsGONfHLS4ZKrHyHsR7AvsLYcFinJR2Q/IUgIjoKLYChjMApVFoBYhjjDpFQa96+MNx/qbNqNjX2rNToIgwMAa//6V/x3d37ozDP0CrrHDEuWwc+AaQJsKJExPoFoXYrFH3Gut00G0VYAiAaYgBSz6LjGqyL9s2zRs9t0mJAKUJmkDioFv7NTv0pzKHQv2hGxXC2XeJEwNwacj+9AOfLJTrsRxYcNDA0iT8TGPKtaAadXtJ6si4iSizEcsZTg4tDtc3T1FTqm5iywgpLi8M7wtMOaI6uSY6jJmxfAmAUFUldEviJy5sMytI4xmDAojvhRA40m04AwDQFqXcAYs6X7xlKx6zbZsttimAJKUIy2WJ9115Ze1ZB6AAoNXp2L1cVcG/3i0K/M6PPgoP2bwJZeXYrq/XVyioosDEunUwPuU135RiFaTtWutfBjLVMroaACmp3BB8qpIgQWaUYiwH2BLBXTKocvMnDUmTBK6QK4oZXiu6Hqky2c+UMbvAR+JniTmVYXdUs6FQA1rTZfCEHwHM/JphMiImSbHo92omJWf3R4Y3BHdM/ubG56VGh5hIOa3NfWo0w46etioDKJQCZ+CfcRu78mGwbhMyU8YULGFoUqMKPAqllDDVxBVWo5pbXsJIqz1C1gvgviVMdro4bnTcSTwjg1tAWsOQBvxp7hSfmdqxTZQvMPXc/s2Tb+TmCMyCYSqG50tiOIkNfID0z8M+FM9jX0iT4SUbQIpivEl4oSRQGvrcWv+G2gLivlTQrTIAyn7zgF/y9kbmmryC4UyJiAsIdK7hrdHhaO+QOn+qt8v8kVregl/s/BWe6GuaEsstlU4DD+FuR0EbygCICC176EZSec77wWUKZ2hp4okB0fEG/P6KeRHMPp0vnR1Rfr3s9VoMnOkn0Ut1w0yGYNFwuPPZjWEYE6JbxcR7V74fSNhEiFsirI3rdmZjZqKgRhjxhspwmCGl/BlxCP0yh879SYFRGIPKoh22bpRjuvaseYTy5wKpOOAX5DEtebhdU3pvcoN/HWefU/LLkJu9BtWwHkj5ViM+sOpIM2U/wXTyfoa5EGTK3tQkzwg8xjdMAxo6TTxEMzhK2uoagB1Zwj8Ne4Zmi9ZApRw+RYq5zcDFw1+f6o2CPzPBnqfebreItAa5UzqCu8ovQlkF3yuHTeV7TOBWIR7O+dsjLlDvx9APwqZoa3RO2AguKwfA2zcbd3z01EIbj9+zAUtViaCkr0af9lwIrtxWO+/4TWidvAlUlmQMs6YYeUcA9PS4yFITWX5o5FXDpj2hj5pZLwG3fD4ofZt8Z32s3MAXUuIXJQFX5R+ZDtGoa/h+CcM9AWpk98J2rgy417P3e33V30sEVCWiSUiNmZa1rh6rGgCgwFwA/uALNz6h4nONKzaLjEM6x9wLedL2bHlTmUixFM0AXlqS9/gzIWw/lQJNTVrNYbiBKn/EcSI/MKPeQz3axfjFZyJEDsJFizq74NR79uK1ewcojBGuJhF4g0iLnrANWeGuFTBy9knonHsKOmVlhZAmF+JrB+HTanPVp6bir6bN0BBmIVTimiT1lwq1IX8GQxKifL8s15rnamZ928/+SDlRrLgnILoMhGxgcmFMBC5L8OKinBefQEWpqUDpzXGCGmyGo1j8YxUGwGCU1hOn5WeSk3OU/sQACq35J846Cxdt2gRFKtSDF8tLiVGWGWDE/rh0u3AdRTi+OwLjY4IaVEuCfL5E8BxxsFz8uHuDrJS7QixVmiyAMI640WRfOJz5EMJ7lYIuWigKxVQar7UIy4RqdMn2WHgqNEHDnXXtasOSJieV/PCGGZyoMbgYwSilfT1QR9ZTSIglYxqcvc5rUDW8I7ErasZ0oq8EpV28KykGklyb2u9hdyZKfGY65FoM5dchr0HUYDD63S5fawfvXMDpLvLHBhy9CsAqDEARShuDGhhAqgL6zWn/sbG+/Oeed76D5LxEjBqTu5dqW8U7sJk58ZmygWHmytTBQyJONLCmORYhncPtMF+WihM4InmXH7QnuQR187wrtzk1QXU0Ck1UlX5vhtpd/rJEcLpnM5EtLuFPiSEflIE6kZHEKzyxcDObzGYwvrim9wczD9nBWHXtwhN/MqeoMQ3JCOI8+T40cOEMHHRZ2akZL55dDzZpPtQt4d0Naxwnx852fspxHWcR9G5d2VHp54x/HYVtOAgIex57OlXhuKMweHeeE0TCfkxv99fIScvnLkVQKaIm/lgtJzaTIhUUUdqUaFMLM0i/fGRp3ygzDmvSMdv9wRIRA2JxsVfnldZQWqFKaFQ+Oyk8HrBIAsdTxXTcnD6JKYH8omCqd1cQaOPwM+M/M8+t9SeVtlzjlUs3zMTKOyUBgpoWU5e3SR7AsOf7LUNDCFxqFfK2cH08Z96PMyDJ8rRXaR4lz6KwrmmRV3+649HbVs0GpIYPhKkvCE3MHvnp8JuGEBc9SB6Ks54UZHY2LJO339IMa6c6c9LFDIcRmH5YKE7WLlHuOOmXewdSKmd/BWcSuM5aZKFSNi5YJyfDHI3ybxcAmAMGRFaiGIvXujjWyg/vDBqvM1cyNTrQccbfmta6ZmRwNuFcv0cylGRZajOW6xbpxZwRW/59453c+LShVni2BM4sY4CJBaiViJD6PNn1ESnRqUQ6yGQgFxCnK8MPZ2ATKAZMchTIDAtLkuhbJAwKtfHvUYq+CqCshpwitSoDsM6nbO9Y27VBPAZeyWFTCqjHEpsfCsGm1yV06j9P1TkBQ9fTd4M6wJKoEiFHXhMQ3D4IH8eAZN59gx0s57hB+ITf/FiDtVNWKCvrvVDhgW4sXmES3IYADtMiq5SIjJOGFH+EOodJf+Lfyt3IYiK8zS6ZLKUPqBEyZ5/njKRmitTmKL8/MmHfD0+EeUJP9mt9vfzUNnKz1Zs08qQBku5OIdm54QliK8pREpE+GA7AdhwdBn6DgSeRDTVxNJcykwYUyHWSGRYx+ncwfoKI5oZxweEMoKpsHHsTBwun1TNRng0SKr2zkGaZfScu57By/n5KLk2z/cSpvUyuNpDQJyXeI3dDrupyXNxgezfsmiZTtl6YjGsXS9CNGYAhn9CXDCuzawBm8iyXYM8dSJ+dinIVNQR7LpWKzEPGIvj7PLERyB5XHfIoxPd+JTgdXrrC8Y+UPNBIfLVQ/aAEZs9hxkpVgY2xrlQApG1txFAunCGZIHurmxnQzGjpItGIhrZUJZRKRVbtLXwUI0XzYZL4N2ToB9rEhmiRxd8OGkNwA1EAOkTy7Kx6G84AQqUXMvW6SXAnzriETn8cF4EUKYYQyKHGGydiMHlUXT2kILH8mfa12Uwe415CmTPcMHh5JQQQZe+0u7/dBmlFtWd65pVIQIlmJBTvPo9/c2WgxroYe+jpYGPcCdlur4bCMtlutnXG7LO0QjEz4cWIsFdtU4pw++w+fOSqq7g3KK3aR5EYYtkGinQPhF38qG0n4+GnnOJnomkRausjtkaCCSSaEjfv+iaJLp7ISincunc3/danP419y8tuKe3DtMOdLNMSM+2epcgeif7oU7bhlY9+rN9vw/sxxDxhpMVfa6RO8iGIAUFCMU+H1fjpqk0wy0QhI8Sy86s9UJy96G4jOiQGYAyjqkz+dAzmllDunUdVmYTT2vh8zTcNlrGv1wObSoqg8ASiKNbiEVfSzrHPUqRQKMIpExMYLVrZ6LxciyTBTvmwXpmoHHFvJeoI8QfYsE3jbbf9dCfUHMypoH0L4hYmQ2omSKbAUK2CO6ds8YRHcVlTwZ+8UDIGb6tQ/VIiwu37ZvGOr3yFFnq9DMJq3hvyu0I/Do889VQYVzg0jEgSiOQ4OYPI+HjdXBK3sBhKo/i0P5b6fXz7ttuw0/vih/Q9e3xomycnXGRkWKgkqJOHMAWpVoXDVOSk15Tveq/i9FB+yUExAE3KbTFntTMw1e3iBQ9+CG2enAApBea0RK4Pj9+9vIT3Xnkldi8vh4HRfnSQ4ZGAxrg84CgDuTJY/N5tmLt9MY7dlcpSilAS4Yo7vouvLuxpVKn9XIbY3SaTRlilk50O3vPjl+G8jRthTCXMCdRz9/13Qc2Xdr3LBpQbVoB10ZhicBZOJ0Yv9orDDpINU9sb1kJxmUoebUgISfDXpLy43DoNKid57aYy+Szvj0jCo5R78HCiQEb82W5vkqJDtAhpNzdyKCI7HmOa5FUTc2skKq382RECmRnCEhOhIMgpCjR3vwBIgtlYO5EkaoWJGeUSAQ8GBvS1XAbiyNCJTgfPOu88nDYzg8oYt+PEGenOHLxp31588OqrsXt5OXRPYXUdYJVAIEKZ5TgyA6Yy4IFJ1GF/Va+qsG9pGbMrvdVXav+NARtn3+8PHNSZipx8UuUG9JKIahfkCyaGxwEC8tSNumEsn8auhl+m2gawzkGxlDKiWicYafEKil807ngPa6ikDv1+paO4kOErPXB2u6yKQkjCgOtqSHO/Gt7XCP80901x8Po2X9IEv4UliF4XP7yo2CXLSGm/k3l2pi+L9UqHzbVtED6ztlewfP1p1QdDBRb3IcQTwwFlbSQMKgMTmKTAosjWqiyNyferO1P2kBgAY2Aj8LSUfkrbslcseJvXbSsGymh7eql2sCWRErupMgZsTJ5eF1e5pqOGriJU5nCrHLG0aLz6jcKSg9RQq3wbyL2QimlZaCO5SXyQEA3ykljpm5PPpRJCCNWKDr6JCMmkigXVmSZnfwviadLkh32U3JOfqw24w1Q5ZxgHSjlOkDutSLm8M4paobC/EuFB0cijGNKNWqTm6o2yn+HZrUKpqZamzkhRqBBW721emy1GxumrBPik2XEqy7Z/oqUl471y4qUkznoIh8cmY1PWKh7aVnEDMgz7+jbJQ0Ega6kIPivtEns3A8CSJvokgHvY1chwX/tcI4ZldW6rUYvBlxnmbQCMVgRdOCDUJPpyMCojgWQaApByerk8SXgwEuJPJXqde3ubKyxBg9HbyPPFcxP2UoMGSLypYav5Dw1CwFHTZRhCPIkm7pg0SWglaCXNT8z5Qc7tWH7UZBoxOUcFW0xUXGNc/YSDUZklT1Rap0yRpfrrBUHGbimsqWfh9X436fFiMUleF9/GYJ5aKQdvXy6xl1wiLSedCQdehmkja521DXCeH55hZlOWEfwRk8vy1bWIxSGLINqqkYAsAsH8Z47ZJDNoK1MRKZA0mQnAnoLot3vGfH/nC1+Om/btwsP+/m8b33dcdwQgdHatrGwDsM0N3C5qoRAT71NuS1F1j1ybWUg2L+1ThhGSc4xxXgIJFjm/RoIbJPsjaHiJkRQwCmkrC2UlPN9PEEUvSabwe85vjxoXDEeqpSLXYdgSDvtSKQ0qNGhgnEfHlRRT5FRpE3cWxf3Ow96SaQYJYw6S3Y2nqqyNRcoO37AFt+BKnB9ci6qy1uiOdFGVJdgYFkRBNrnNnpwMZialKBC2VPuDqpgeolozB5q4HNUYZFExXyxsgmSfDW2uI57tGOZY9IaIfRUieC1A7Ks8yH5/71s9EMj+JzE0tTuzjn219IBS2/JYKj1LkitmUxBh4/v+eNUxD6rS3ib0HDYG/T0LKNvj1hRwabaRVxKKiS6gQ7qCtLUFsu+5ZayT76UcG0MBzoumt4VgIkcRc+JTcv3TQ5n9XKltFIOyolC6h7x6Gs2QHhvMLi6jGpRePwwMQBvG7MICNnRHMNFqpRGEkQGGbZcbSoqIdyzMU9nv2/MH7IdQRYGxdhujugjZhsF7O6xl/Cst8hmYMxtF2L2wiJWlZRhmFEUBUmQ9EczYtbBA56/fiKXJvkdnQkCod+yIgKcQ+eaDhyaI8JGrvoOBqdg4L5U73YmZgZnRLn508xZbf9IVUfWCnwmwZacawI6mXADBFyKA2GiSmWwLHXCTtyitPZOMCQfZRSyEYXjEaiAvVsUAUF90oXKm2JCtzqtUvebHgUIghhsCQw1j5fo7sXTHIkrnAw6BMqSgOgXGzj8ZxZiuPzBhW9EODH1mgCsDLCyKwJYogS2fsWGJPghFzgNAoE4LGBmJXNizekHE4eNktSh+WFsduym1Ilx5y2143Wc+jZXBIFH12UmEs2dm8K7HX4LRTscB6RyI1gdMsY8fZbZeCUVQrQL/8IMf4Kfe/z5bc90xC3//cx5yIV7+oz8aYhIa8T0a8kXTZmNiUoS75+fw3//u73H73n2WfzvAi5nJGMb6bhdvefRjceLYmHUz2+1EwgolIhWDnTwXV9Zl/PU77+SXf/xjWBgMah2tmHHxpk146NMvR6vdisTq5tIq12St2cR5RsmzckxU7ldNhK2Tk9jXWyEl7JvkfMbVWy130jBj8+QEOq0iav/p5MKfDCm1wbg0nOXvpG0oA6gYaNtpiBLZ5br72EYSSJoCUNSHR4yGyMmmFkko9FaD0KJoG8anEogqEOtQhCN9Kxz1Irj/xOTECgdWBcgmLS6BXOBEUvtnFR4fNchPD0yIXwwwMQ+Q2FLCnrMzO7+0zD/cuQu9qmzk4VtHRnDq5CRGOx3hRnQ7U5olLjabrPoIRUDZ7+OGXbtkV8MU7ZpfAEwaetSIaUgNJ6BBKQ5AsJoaQOgt93HLnj24c26ucfUHgzG0CRhvt6iOaEeDIr7Yl0cDtCLuFgWY4atSZ7MKDIxBVVUgtCkMmKNERWDhsfdNmzTZG0GhNBgpCvzuJZdg4OPR2CfQsxQRQbhaTT4Jq4omKlwJPANutQraMDYOk3QrWqhRfpGwDly39gNmDmcAxmBg59b4HpbM+OLcTtzTW7QvdzapcpraijHYVfbjmjWaJcNaVKSiusoh9idMmp+7ZDbRLE0pnSAB2lGsASUJMpPQYamzJinGmLAgTBzmpU44kp2kmmbex3Ar86rqm4INMyhdRSLfN39aYvBucMyvYFgmPoRG7HN9eLEMdUsSF5v745PAQjhiplnJwLJhmmE5qBJtMFKGMEht7EkwDRgMYxCCmrItEIbI8Ndk6yMla5IVNmzmpTPQH/Fm523j6JgTSqIwTd4XT8AxGCUwM5GJHFJcoCibC3eHsPIEu5IQl32cOgQNIHr6Ywh0nw39xd7bhmp9gVABQWar4VRNUyv6wCDnVvRhPSnmZrh+5BYysDQHCL1FkO/AALBRGqxTa0IVl5Pubclhgwk2SKY3+0nOP0rh/aynorkiIUnsv/8XYAhpN4MVqZhngDohanuwqMgua+i3uDuZaWEuBUnqz1wnJCYkZT/B7IrN+gXhJIcyWTIWCKsHY1INWMyl/cXiV8qVU/fShBLmmdwtyjcEjTETGpz8yWzYAEZRk96bFDGlOE8ypsaHIgfiJk7MAs8kwmdKbGwxQWFiGFQcGgMASvdrLrtWo+dMceKDSYdMNkN8QBCENSmZ6xfBnZU+1H+WqtoeCJBrL6lGrKzXd4WWYIJk9c8S2zlfMUjyEQvF2U7NBr+/ME77NOEKpGygeR/cwNkeYzZ0XUJ5MofIRwU5GYUY7hA9R8wXscWImlmIeC8ANlb7SFNss/RhaeS62VcxOCpdasHHnMkYSDvpj8V9SRBfvJ2D1eh0e1mvQqr74jnZuHJ1zj892RfxM2e4qWQ7Bl6V6v6g+miydWhuq3oB2gD3gB5ZXiDq/wxtMq9PgVESDtQECKOklN2kmyrSTtoVr7GKOYz2QtblgAsAqHOVbLbTi+KzU90mFWvhOgqUQg3PqUFsfouFZIPGqY77CpKpCBNICkfH0GSCEMf927g0aURHyrwCZYklqnVT0qiwJnIGkL+cAGitoYhgsvzu3GThpBOwRRRVDQxOxlh5j5WSXEtsBIrywqv20g3EkqNlwwwuRRbzLbULv7RJ15p+tfo/1zaHHH6evZq9JH5KAFCaCsPaqhqAOwf1/Qx80a8PRZDOT64vFEzuNgObxqgA7AOwY+hOy7rtrdR0gikh7MQUre3GIa22QZ16KaR1XccWo5LvCzukpus0rENiJMS3hEFwINb0YA+ZeLrKnAEudNW9INFgm5iHUF1XmbOUuOLcx+nO+F5NQUrqyEJs61UPSjFg502ijOBDcV1vVXCuvxCAyuRgMaKAhfOSuPDsNI41GXjYWEKzb1wJwWKzUnYsvvYjj71yvCGzZqxG4oNX/XxGhEGo/t6EBQk+z2wzZ5P+7U9gr84AHGTzTfdPLGjzZBzM53kTPZUcLLFnpT2WB3gFLZjcmmdqvFfBImt105kqi4nJEAeRWF3Czo61BGtMrjFZwX8RtAuSvLxWXGM/kxfiR2smCyIP8eOntP+rVqpkbsRBQpBTWskMwtpHchCHeAQDIMM4XndARceaGMEUt1dM6zbtXFjk0W4HAMilgjPF/e8JgEgkbjAxE0Bzi0vYWnTRJ1sTwHjCdcS+pdWFhg0ACuGItXlOwvkiouFEnSlL7z2we41iXCwY0O0CqqVhDwVL7Em5veK4veJAYJAiriqwYYJyzmcblGXjH7QGK0WJpktCY2uKAtpPKw7gmvux5YdrRtkbBxgg7owIM1s7MaQ44gX5vLknSTaR6rnxoCuYClhaokRrCSya4c4ki24rqUMyA+02o9Oxq28ZCsEGVzHYNAppiVLE5P+6AZOrmEmBElLIA4Vkswooi5kQc0mRqERHcuvc30degwMRHV908OZNZ7NZ1wMcgYIsNqCVor1VH7/3ja/T3VXf1gCwErshJQdArJsEAKjY8Fmdcfzh5nNorLBBTFVZgcFQrQJKa7SnRjGuW3K9U/ZPHneJ3hM5d+W+RSx9/w7AJ+SQ2BsM9Jnx7SnG8mgLSlmw0eRqP0VMQGxPK3CZ+ewF0Al9WwU66A4MQCu0zzoBxfQ423hqIS7T2HTZKjvNwyXJUcMAhMCRwG+qPEmN2u4tlkE8MnUzXeJct0BIVkq0QKma+yWqWWHCmwAmMiVCSK6gDHubDXl1e0kQhmMj2scRsNDv7Es4Zig1zpMcR/w8yRIP7LJmKRHqOnT20FoGSbRW0noBAv6oSVNyldDdVLYKhRO6XVTWf2zPjodFmbVS3FWKdi4t4pbeEvbTGjt/XKVx/Po2xrS2Y9WA0mArjYmoaAHKFhaxTFAnphkBZE9c9sq35YMOYYQpK5QLyy7F1k6UDANdLgf8B9ddg+/156E9gztAFdhf9usbT8NzprcCxKThtjQpG3NiglHQrCwKINBvC2pSyUQ7ahiAGwhJEDDupxQX8JI/CNYk5Tb8R1xct/Drv0NECDU9L9/5CTcJHye8nQV9u3745weXozAnksftFwHIWFOi5WTRySwZRI0Z1rSAkIOwil3HiMwHQJI2wfEpsZucrmlS/4Bt3IkN0mkcp1ystK/+Q7KReKyAamDV9KLTRjEzBTWzjtTG9Wht24rueaeBxkahx8ZA3a4NryUQjGHuD2CWlsBLyzBzs6j27kO1Zw+Z+XmYlRXmqiJUlcu6835+CrtWa4ImRmkMKtO8fjRkcL4ZtjhIrqQQRPxTWN9UI07saE5xhmHtqGEAHAgmQTFZBRWMg7WZV/ClJGjFPy3AM3UrjDJ0SEj84Z63lOf6WAP/dxDgiRLhAIkYyZ71Iyk+G3966qIa96pPm0SGBOOSECT7GQkUuvq+UIqYlCgmJl8ovS05foZoFSR8RmCawmqoWWuovy5buFU+dK/Q01MYOXErRs4+HSPnnYX2GaeS2rAOamIcaqQbEr9iIlDoLCWuEWbwYEC8vAwzN4fynp20dPW1YP1lDG6+DTw7D1NWYK3gc/KVje1LZC550Jy8OZsBpBzQYgCAJuKCEKP+ABfvwj6iM+x/YU8Gb0um7tcLMGXtKGIAAOqHrdmmvFYmDU9kYQCR5wVZE3lAOgl+4QXrzIt8St4aI+rc1W4RfFHNSPiiOITUFhoAtYAvSJNG9ED4wBvt9PgGb4BLukvtCf9J+vcqzauSMawRAGexLekTeX8PzozeRGoFJYGxOmuqD4GIsG7dOr7woovw7Cc9mU655MkY3XYi1MQ4qLBuQTZi8UIwhCuFxvHE5cSdQQC1WlDtNvT0NFonnoTuhQ/B1E88Df1b78DSt67B4levxNLV30e1Zy+4IpTMGJjwKlJKLba0/vOyLO9QSiutFQBwVRmwxXgqQ3gkMz9djspDCyb0V+BeKbQT+t5kbQRgYJV4kqOGAZTRfk6YegWXSE0eVHWAmbE5Auyrx8KBVzKRI6P8xH/K4rNkgshzZWLi4YSTQmTJFanB4j8myDTllDHVn5Mpd7U+hC3NUaLUchEyzSBRQDJojRue3wCAJGCox+elmZY8tbH7nM6Q05QsNYj406buiM9arRbOOPNMXPbUp+LHnvJjdMEF52NqejrMs8VRq4bHNMT6MuCLtiVAiQQD3Sd6agKjF5yNkfPPxrpnX4beDbdg/l+/ivkvfBWL1/8weZVSamHDunXvHpTVNffs2Y2B6M5f/c//jp/93bej0PqlxpinO+YXVs2A4Qu+uRxAWwUaYlnlKBzjyILHckWt1o4aBhBOIBADW2GD9+y6BRvm2sFu9FlWhhljrRZ+uTweJ9JY0Ljh3ClRq4ugTjjHTXLUulXm8ZQYiZ8ckZtvn4zJ5KBlvEdwYhHp5pE1qckDIT9fvKpBOLqEEY7Hh6Uvjr30z7S4lpfwEPhA8tjAWLLSD0lH5LmxyYwIHiuGZ9/FNmCWnDEnRo7SsK9vmR83Fl7b6XTwkIc8BM997nPx1Kc+FSeffLJF3GUmZG2eRFlv71eQuSMJVVHCFTn90/70x8GPdDF6/tkYPfcszDz7aZj86pW44E/fST/413/mleUVEBG1ux3CoMQkAJkC9YLft+nxSinFvtoxgXWI/LN9Vs4SVKC4xtKN4fAjRVTL+iMxpGHtqGEADeamTT5a2C0vSYayoTuCn5tdxCZqu5QABmkFpZVFfhWRGu/YZAhuIPkmxCkasaH0GnkVmyItx/vTHUJkNwg3UQa8ti6quuV70P5u606aJL5EcA87Fwp2gyh/dmDoW8ovotFNziglmAhS1ujfmEp4NaLdGUwhOV75FhJEL6KmLBPwCHY8j4DZV5yxG5ihoEBc2A1NIaiHGUprOuf88/nFL34xXX755di8ebNNgY6nL4nBspgH3w0Onh9J/Bn6mTymXiKNk2vAgD+4snX8Rhz3kz+Gtz76YlzyiU/gPX/6Hlz9n1ejaLUBpfHjAD4kHrW51cItZQmCi6Rzc7ZoSuwo++i7czmKwuZEm2qA42bnMeoqZGXdAINgFldibYes28PaUcQAAgvwihKl21hANf7DssLSD+7GQmceAycFlQdbiIi0wuj5J9uiIZBUSMJKlngqQGQTORi2KOmuxQVUlbFhrDJ5S9iuUdGym9EYA1MZdDptrB8ZhRKoT5pU5yrvBMRd4ACDCh1mbBkft8UegRDlZjcn82S3Q7v6K1xUJcmxxIUPVfBgN437zmXEbR4bs5LFo/5gMsyYbLdBbJg4BuTGShxCfY9goF28WKzB2aYc7mEAKBRGzjqBeVCGjLmwHkph83IPv6JWUPb61NYaJQODyqA4biM2PvOpePhzf4pO2bYtjE366r36blchUcnEerv5S8Lw5G6L+6zuesiIX1zMTmkHA+vXr8fzn/98euITn4hPfvKTrXIwWP/Vr34Fr/7wR/Chiy8Mtx2/fTtuufpqeyZFGRn6B/fdjo/tuwulYRSKoEGowGiTwq9VPTx0fB2KsA/tiIyL25pbWYJZ6Wcd5GMDA3ApoAxgDwG74BgBCTIj299xdv1m2CrFxnFhqiwTCM5nCSk0mbPINkuQCnbD7FlewCs/91ncMT+fBiSlMcHiaW5RmGEYOGP9evzBpU/EunYnim3EW9EbAP1BhjzZONfKABdOT+MvnnoZlNYAbOEKWB7FBYDr9+zmF3/+c1gaDDyA5gQJ5RpIIqkZjKdtPx0fvOzptiyYVR2J2TKjmbFRmNm5CN57EZ5En8hfWDC3SNgintB+ykD7uOloU0uGqhSmlnp4zO3HQS/30WoV0K0WRh75UKx7wXPQPe9MUKGDqp+YJ8HOyEx48TNmGGYbr0nF9wNPRps8KPSfM63A92/Lli38ohe9aLoqq99/wQte8KbZ2X2fnJ+fX9k6MYE5ADfv2OEfntTbuHvQj/EDghONKY2qX0L1BqHeQSIciYDeIFn3CHMNVwGOGgbgrJeSgNcBeBvcRvagCAGkQVN9Nm8F8GAAhoQKSmwzY5X0AiQL6pV/gfiTYAJizn2GXWkMbpubx61zs/vrfqOl1dUF+v0BuNWx78oXloPPyNGONzOsRjDRavHk9LQ4n5YC0Shm3L2wiJtnZzHfD1yfDqCfAIC2UnTGhg0wEJMhZ6yqUCONGkLXHIIaAMbMvUlibUJRO6/4ObNAaUJVGbSOW4eZFz4Hkz/xJKiJcWs6GAexMyWSOQRTNI0+swbCUAOAye48dtevaOfB16MIY0jyPWTp8JzrAP70PF3oi5RS75uenvnQ8vLy788y//CrX/oqLnnSJQAAY8N8wxnQxgh2w0FuQBNhRNnCOyWs2SCVURsnkDF9kfU1rB01DKCMy3WzmMXwa9dO9DjbBCMArtCMuyQWI2OftxhOvBu6LwJ6LmYT0dZXWZnlIW0oezXM7IpghKiaBOsI4KB/dwDE4cO9ov3su8aw8DCxMcM5+7B+BoFbFGyUoqosIcEOqQNF9YtS21/22We/eVAhDE1mNAbi5NTfEc8yJCJQS6MoFHUe+mAc94pfxMjDzncn/RihzGX4S56EFRY3zrFU//3ikn9gMCMIJMqE5YSfnN0gFSCS3KXRYDVEmGy1ipcoPfaw5aXl39x8wuZPX3311Wb79u3odDo/pH7/L9kYLo0JR9UrW13zgorNuf4NhtmFDKdvsdpVvQSBrxleqAKBwrJ21DCA/TWhyCdlY83w66Kd6GFlf413xyXrJv+gZsk2tFurfEeUCc7ojUjUZQRDwDJ/J558tEFQviPzoNUqvazaaYfGp15Kub1Texixbxl2gkAApFxKDsTkesMtPizIq8BfPBBoGKQ0Tf3Ej2H9zz4bxZbjbEcdRpJ3KJ14TplqxhC8/U5E4KUl9G++CeW112LwgxtQzs+BjUExOobWqaegddZZKE47DTQ1lVp6iarvj1MTBiqLsaaaQpgyrfVDiOj9mzZtetOePbv/9K4771i64nde/y/f+uY3v3DrLTdjYWkZ/XIAJsJ1v/t+PvPXn/+/TcXnAtak7LE7KhgQ4ciOKKi+GR3vo0IfQkGQo61xw6+VG3jqzRF2JSjGoovc/CRKMNswFs9xUm11BsANfydbTymC8sEoEeNwnaPmB6ZChELct3g6wSJGqr6wB8yxjFOnSalA0gIUYYQj5kGCR1melMQqR3tZ1Fmz8Y8QfDfBSkT+FhFTVYE6HYw/6UkYe+yjoUZHbHxH8hpOBxAASEpoLw5USGdF4H17sfzZz2Hp7z6MpW98A9XdO4CVHkunsO60gJn16JxzLo1d/nSMXH459AknhPdFrwhFZ4N8l/g+fu5vBhNglFLHt1qtN87MrD95aXHxijf9/v/dMzk5WVu3bb/yPHSK1sDpVsRJVIrTmDzuEuRIQ+QIYdW8j0M9WuaoadblHzaDhQWca4y0KKaG+NMfFhSlW4Yau4tJqXAy7aF1zRbBcKezyDT6xhVJiSXY0aL0gByMtD0PvrE/l4MkEyRfYow4BAvE7iHKbT9xUeL6KBQVd2RSqSh0n6PAdiaQmpigqZ/8CRq/9AmgkW48k4AR3SbhXSRMFTeQNCQ0vZ4N+l/8Inb9/C9g1wt+EYsf/jvwzbeAVlaYwNAANBiaGNzvo7rrLix+/nPY/epXY+dP/RQW/vqvwMvLqWbB+QbK1i18n5Cjh6wMEY20Wq1XjI+Pv9VU1ebBoI+3vvUPk2vlPvGogFb2mHkPSBu/Im4Ni0KjdgwYg8tq+FkLx44GwPXt7gso9GFCLTnyMdlQ0MwYTbVHEZRv/6+9Gu2SrNhVrSEiaKLVCljkFFhjvswM5ZI7bCxCvNLmkOcFMjIp1/hoS0XMTKaqAbwHzBVIuZRTk552FzsoVXyufe2/y/39nPHTusdEAGXGoJiYxMTlT8fIQy+MQJt7SI45Bjuc5Eo6DbtB/0Wvh8W/+Avse8MbMLgt1rI0AKALKqYmWU1NWufG3BzM7BwGgwEUwGowoN43voHey/4b+t/8FqZ/8zdBMzPNu0DaJfJXlpLHMRB3NBIR6aIofnZkdGRyaXHxlS//by+9ddvJJ+I5P/Nc9Ho9NwTHSJ01P4DBAlehRH58PaGlFHqZQWxNA0L/WPACHEijLD5srhrgjXddjy4pG9gCFzFF1jyY6HTw2rOPw3YagTFO5nl9keyZ8tft3o2FXt/745mUInJMYN/SIk5fN42N3a4LVBEE6nm0UMtSM5SwYWQUV995N8a7HWsKsN30BgZQGpPtNrbPrENBDvoJpS+EewsIgGBULO3BLJPdDl28eTOWBwNHfBLn89LdYeyGYSxSBwXCiVOT7mEshlSDyoXakoVMB8YQxBAAk2afsHhWEOShQ9CjY5i8/GnoPvQiYUcjml8+ecbj/Ll0C+h9A1Lb62P+j/4Ic1dcATM3BwXrT1frZjD++Meh+6Qno3PeuVAbNgAEmD170f/+9Vj613/F8uc+B7r9NuscWFzE3DvegWphAevf/GaomRkXR1HbC4i+UFmggtO58jvG7kPSuri8OzJKKysrv/TEJz35juM3b8beXbswv7AAXWiicgBmoMcGf7jjBrvXOfoO/ds0EQbG4J6yl8z8kNkJ7ZhhAIYchQgsr8+GvrM0Ky9LlmOi38HsYOAoMpKHV5mWBiV++9/+Fd/ZsYO96qQc1zXM2Dw+hj95wqXYOjkZD90Aar5g+XLAeg8KrfgHu3bj5f/8eexaWYZGCLaxC8iMBx+/Ce9+6lMx3e4I57NYMrFxRB0BIoArAKevX48/+bEfRwi0YcmEsgAfe7Iss2EordBtt1FVJjHjA/15ZifQ7qRyvghbkAaJNyUkgO59WWljqJERTD7tskj8XmWuXZyq+2kIXMptZIbm4gc/iL1veCN4bs7WsSsUuo9+LCZ/9dfQecxjoMbHxETb1n7Yj2Ds2c/G4OqrMffOd2Dlwx8GlpagqhJLf/HnKGZmMP07rwN1OzVLLCaFOYWdvedEToj7jwhesqp78fSR7sjCSm/lVd+75ppdH/u/f4znve410EWLbElOe1DvdSsLB2P1MQGslOIa4xTtmGEAwWMTj1CnON2C4UZD2ZJPOFfPpWoG7NlifUtlicXkJJnIRNaVHUx0uphMiIXzy9IbHYFoRWhrjcVBHwvOT5+YiADm+31Uxu9aCXMOW+W03IMCMNoqnDnarP17+xGavepgY40oMTDTSUT2WWLkZvhljRFQ9Ec7jpv8zQwUBcaf+ESMPPxhgqAbiD8j+PrZj14SEzw2SUqh//Wv89wV/wc8uw8liEy7jZkXvwiT/+t/g7ZssRK8MrVxMAHUbqF98UOx/h3vwMLZZ2PhDW+EmZ8DDUrMv+vd6Dz0Yow+65m2PxyFSlJHIqCfgpHLsTUkYmmtntPpdObn5+de89zf+fX5573uNSAiBbCugcMN69UEgShF0D5deUg7ZhiAx+fJxgn8ADFSEIA9lhAEDebjGOgCdpN7TDqpnOPVXh+EHeezNs2GuSm2P7xZosjhHcai5QrgHJQJobWWDVHt0FOfFRJ9FSIXoYHMa8oe1z8OHslYNjtq55KlxKs9Vi+RSS/RXQG77C3+vZHY4zO9xmAHN/aIR2DsMY+yuflpTr4LymnQBmQgYm6OSTff4iLP/+HbUN54o8cYeex5P0eTr78CtG5anDKdz5BIoTYGNDaGiVe9ClRW2Pd//g+41wPmZrHw9reh86hHQW06PtsOUfSw9Aik20XMbiZCiLTW+gVjY+N333TjjW8C0B8ZGbl+0O//Y1VVyhhDrlZwPgDFTjMO2CpskhERXau1HhzS0WBHW3MTtQLgNSAa8RuMLJEpBVKFVt2lsvwjZr4UDiRVthxUXCQXBx8jv+Lzm0jcn8ueYz32F6kap7Extpgj+/Pm4urIlfMDgJAGycavJy7JA7sSnpQQW11cRNd8DBOWtwTb3PUwutbSGUodFVH0N8xdatKQjY/unHUWxp94KajdTomfxRwiYgAEMdAGKZq+htD72n9g/lOfgYE9qm7skT+C9b/5G6DpaUf8DDG4oGVQXjqDGWi3MfZLv4Tlb38bS3//d9AAVr7+dax86lMYe8EvZvNIqKVb5wtUWxeW681E1G61Wr96/PGbbmLmDzz3mc/6h72z+z6xd/cump+bQ69fWubE1o1bmQplWaJkJmPxGvY4EmlFIDKK0H/2pU/E2z/0QTS1Y4YBVHG1d9V8wsyY6XagSOnFwWCPvE9p6xMwlohTcLnmqWnQlVzR82DPAqJOhlTlcuBuiDYtek4uCUbiX/7GUJQv4QB+3EE+1zPWkBOjqGIcZJxw7VPKZFJQLSWKwO7kx4G3eqaRJNrEUy+YqdiwARM//mPQU5MNGlXiIkESwtpkw9YtMHBZYvGjH0W1bzcAghkdwdQvvwLFKdssyBtAoNxrkIEgiIySpqcw+UsvR//f/hXYtQtVv4/Fj3wUI896JmhsHJIpJk9LgZCEqdffGa5hIppod9q/sby8dNWf/7+/vuqOO+6oTj31VNybNoz4gQdAHIBvi2XlbfmYXOGpUCH4/i0YIAg68pIGqAoAqXiQrP/CAxDINLuQj+5KEih78u0w4IaBkBUXnyOemqglmUCl9GcyZtGi2s7iZ/wyEfLBQyKHFCYuSH2ugYQIKrh8XExaY6BoYezSS9E+6eQ68XOsaiMThcKbc1MgzI0IOiRCdffdWPn3L8KFXkFdcCE6l1wqwnrjHKeWXzTnwmbw9xiD9sMehu6jH43KTUnvqu+guuXWWHaC0/kNJkwewUgUNmKsNi3W2C2WUuqMVqv9P3srKxPHHbcRR7I9YBhAaQzK/CR2BlBVCbP1G1ppBd3SOcGw+Gf3rdYotLaACjX/U+KnIoJWCkWhPQNIny32nrFla1IB12SThF55Qy/avJIT1NRwCrfECQAEN4xJ2O7gPvgTfJS1xZncseI+qImcNp/Sv2CHMlxWpOyOnHc+Rh7ykKgUhI6JIwhC8E5qoqRn6qVmgcQyBjfehN5ttxMBKECYeNxjodavF9VNGSEcJy5z+DWpdUiRCaixMbQf91iAlI3p2LWTqxt+GG/1xI1o0kWm0NziPRyYmRgzK1KXd7rd546NjeOee+45ZLrYXztmTID9tVGtoYkw24+VZRWAat8y9VtztrooAIcIQrcKKGNwTmccGFkObiztiMAw87r2CH33nntw++K8O1AyxhnYlTfJsUhe3VZKQSmFu/ftw1ntcd6Ktv2cbFYXYKvgbu+OQVc2qCezrutN4AipyeBGFRP3U6CeEoW/WZt2GpGXujsWF9EbDMCVcYF9ZA+7I4W21lg/0oX2h2HkveGAyvlJomLDBoxf8njrPjMmnDEXCFAEG0m7OqjSiRot1K90rnhw220w8wsgENrdNkYecgFBK3eALCJmIcYaNS/PUOThM7GXrTPOhBodAS0tAoMeyjvuiEuTgDjxPtE1JCYG1b/yfWCvshFGtNa/vrS0dOXMzMw3P/aRv8Plz3jmvaCQ5vaAYQCEYHeFWB/NQP+GHZi/fQmsXJSrJw6liInwq+MnodfZzIbZHVBBUFqTUsT3DHr8ii9/me4YLIcQSwpoOKLqKvsAWIJhxrbWKP7v5gdhvS5cjjfbPrjoQz3exSgpGCNKPgvUPSkwmgN37I/bhSB4SqSJvz4rEh6+CJoqECT/7uVl/MpnP4Mb9uyBViqUqDawxLltahpve8pTcPzYmMNHvO0fdjL7LttPCaOPfCSKrVsiTiDHF+hbgKmNYF/DmkuCAYB9e0DlAAaMqtOF2rQps6J8QFVqqoT3ujHWsAwAemYGNDICLC6iMoxqbi4kSyTRjsN2p8xNYLlrxHr5tbMcxBDRaa2i+JXZ2dkXPe6SS1fuBXkMbQ8YBiAsq6AhVmxgTAXNlbUEvO+YAC5tvnsBhlLaRxUDAMhY7aEwjOVykMcJHEhXAABL1EJXKYwrhYoZVewjNBiF1qS0tnnbIIISmj83bBDhQ0zALPKprMKgCQ9xtQcbNIu8OCczMChL3Dk/j9vn54EGLLulFMp+CRq1ykY9LMJ7XAlgg87JJ9swX5D1phAC3SRIvlRPPLPNpD+HPjuPhVPTPbEqZrSIMWBbZLZKGIkjfEbKWMW8ejMoX0nPIAGXgBZxmtDroWetOiYVNmWODQQXcOKI9K+F0vqy8fHxx2mtPz27b58tfHoY2wMGA2ipAt2iBYhjmStjD2mw6ndaGSmi+jZWX/vzY+ynXBmDqqzoIE43b2zGmHgElv3nzGiiUPs9l+JiI7rSWggqsntuhnbk3/hR1n6TmH5iKri+gq2Zg/rTrD7vTy6TgGd4sOwjg1otjD7yEVBTU+F9EqBJNOGg+dYBwuiqyxYwelossYxPQCkNDRANBmT27k2eJuvqCwSkYS6FGuNeUO7ehcHyMgwcTjI96bQG5y3wTKQhmpGSXxqwAYcHcKa52cfRlNb6pSvLy+OtVmt/GaoH3Y4ZDUBbLq8ArCcb6KNdlp0hgJcGPR5o3SZg0t9jVVdy9TMgV8Lye2Ez+zuEXL3XjQAYgCqKsezC2g24npeZw0C8RLv0Et+/AEjs1+TlWVVzCn5n93cQPuIYsZTQOHmcs52hRRXewFi9scEgGwiFzkkno/OgB0UAMxr2aUkvwLo9g0YzZEJD3EDqKQhfr9+AfrsNtbwM1V+Buekmd1t+AIv8ESUvZa9SYpJ7114Hs7RMmpj1SAfFlq1uCtO5TzSLMIl56fl8XBD7k52XIuAdTESXttrtJ7bb7Y/+4IYbDnU7NrZjhgE422wCwB+zLQkGw8yOcVYA0GfWDN7s6UY5yW9Vf6u4OUkTFH5PDzIU369Fy2rlB90C/JVsNQ4bwVl4tQ0pHxBpgSLqL79H6orz5ybw0N4gEL/ECwLpM9vsQFlmSd6M+JvFMHI1NsUYVdHCyMUXQ42P2aCoFIqELyke8b8Gyd+gjkc0NAu8Aag45RRgw0ZUt90KXRn0vvIVjL/kJaBut8ZYwhw4hhRYszOvSMwNlpZRfenLXLBNwOWNx7E+7bTotgycOtWcAmokuDcLDMlrGamelhsBYADjWuufW15a+syJW7Ys1Q7CuhftWDMBNAOnMLCdgdMYON0wzmDgLAbOMsynM2OMreqEllJoaUpMPTelnKOxMe2eQ6ArUZ4Sf3CN3QTbQs5gYuYQfkzulKpgn6eVakOgEcW+RXYiNkrWPZL/y9XyJjXXo3uIYcuVCShVCinYS8mX9QYANoYNGw4HHzsG19q6FZ2zzwp9pNqbLQP0cEZiByUVdfzCZYSWgZ0wjNbJJ2HkvHPhh7X471/C4Kr/tAwrUZmSCYsaiuDXwWRSxP1vf4v7X/4SAGAAoDj3AipOOglwRVSbk5SymXNqvixQQeyB6wwUTBQwO69E9LiiaD2iOzKCr3/9awe/GYe0Y40BMFyIr//d/ctnkZiZjGHSALQ7HBZsK+vaf4ZtUT1j87bYw4gI1MLMbBpk6n6a9zQTEdAqtAskYpsj4BNRXEy6PewBQpVGYAqBAXke4fEv5jplNjIqb0lm1/pHOkK2SSPW749BuWoVWZsbYVwUo68fAm+r21+1Rvu8c0ETE6nNKiM4WfBgJ4WBiAIwJ9w5G172TM97xscx8pSnAFpb78Xdd2H+vX8KXlqSqkY2XwKYywAPEIEXFrDwJ3+MwY4ddne02pi4/HKoiYnsWannIhwHKfsbJLe73rtAOH1GOPSTHQpgv1hHin727rvvbp1++pmHDQs4ZkwAN6me6AEA3aLA+Rs3oq20jwijuB8YE7rA+IYp6LEJuyGqyp7aGgAsgOeXnUfANm+pMlvJfV53ApuKTqjFLlU7jqovHH/xZ0MCAE4bHcfocdPQpEBlCeZI5QqAGuukmnR4tqBURNCq4QjeiG6j/pxkC3oiYVsecufSEnq9AaAYutUiRcSmLLF3cREbRkfRM5UbczQsmEGbxsawY2nJHlfNDFOV9nAOB26ta3cxfdwmdM46K5WuXgInKrOU5q5/4dPoGbALIs0lb76lswUAoz9+Gebe+z7wf14FTcDy338Yi49+FMZ//hcE0BZUrPh+eG+Cfw8Bg5Ln3vVuLHzko44xMcYedjFGL3tq7AQjHVu2BjnfkWESIS8jsQnqSxycl0RPWLdu3elE9L3DFRx07DAAIM6mm5mNo6N4y2Mej82Tk2B/ZLM8443ZMgftlPBQatNttKrC4rduRDW3hJoFzYxJ3cJvH3+mjSkgJWzmDJJHUMvZuB2kidCeGMHkg7aBWgpcGfLqfED4PXIs6YAgQgEisQSmI1Nr033jOy6QDBbTFU/1uXt+Hq/47Gdw5/xC9JDAus2m2m381sMegW2TkyCtbC1+Y8CGSRcau1dW8Ftf/DfsWFoS9M3h5y+ecy5edfHDURx3nOBXUdoGzNX7W2R/GyCRGiLRwOziL4zWKdsw89KXYM+rXw3T74Fn57Hvta8FjYxi9KeeAegiuSkyERLgKoF7PV56//ux941vQrm8AgKgJqcw+cpXQW3eFMuWJZ1NrXmrXPjKx0gJnXPEhsW+QGK+eY6oiE4oiuLxWuvv8cFVhB7aji0GkJuyzNBKoV1ou4BK2sqZlIjc2R7+QxtXIQ8AAEAWSURBVBTKYvkAEfFwImcTd1zFdhU3SqPS7ZFwDycpBsgwTFlBFwQSBTyFNi+IP9qFQP0NnH9GTVelSmT+Pn/hSn+A22dncdfiYm2CB6Oj2NjtYuvEBNiDqPbBrLUta3bPwiLdOj+HpravMhi54DyoTjutXw2/saXKI82eOClCOW+0cBKz3X8QBDdh9LnPxfJXvoKlv/5rMIDyttux+xWvwOC672PihS+A2rIVpKXbLQnu4vKmG7H0J+/C4nveA5qdhQbBaI2pF78Uo5ddJlKK6y0BZ0l8QmnfxaYJcxFGLSYlKhcMKKUIeMryyvKfTa2bOixg4DHDADhG+UUwnGwtefJ55eFiNIBjHA8PDtyYRKw8BF6TSF4OaFWmqqYqrWfyHC1awxEo8tJGmCh+DMjeX2sN5mvQCBK9MZzgB2n75wZF1E3jqCL9URg7OJ5QS4rAxqAcDGwOg3xmiJ4A9NQU2qduS5KIgsotJWBC0N7T4Z7owrbJuxrdO5La6GH+4kd2OQzU9DSmf+d3YO66E8v/8gUAhGrnTuy94gosf+ITGHvWM9F57ONQnHSije4zDLO0hPLWW9D7l3/B4t9+GNX3vgsytjIxaUVTz3sepv/Hr6dFS8VYSHAu8mHSLM4TEJofhc+9FpTPR3xwwCa9+cJ4aKGLM4joOysrK7i3TOCYYQCuJSSiiKCKwkpXkxU/zqiaIjXYFXFgnKnYx6ZbQog7OtQQiiIn4PIcKS6cbRPVvqjdS3w/E8sZMaSGeyYZndssGVe8P/CziIelUyWlkbJRgw3QYNK1WnSrsVKs8TASkfCktm4hNTUZSqtL3uXBwmDThyFwUL/Nvn0Y3HADyh/8ANUtt6Ccm2ciUGvdNPQpp0CfcQb0ydtAExNhomv4oDFobd+OmXf+Mfb86q9h6TOfZq4MqCyxcuU3aOVb3wLWb0BnyyboySlUxmCwbx/4nruB3XuIjWGyh3KDuyM09QvPx7rX/Q7Uxg01rSYQv2NaPDeH8sYbUF1/Pcqbb0J/7yxgGMXUJIqTTkJx6qnQ27fbWoSKrHxADuqy2EyJgGAAG4noR4qi+E5RFG76D50JHFEG4GhpEsxbYTG1ZL8CifmbTIFl+L5kRpifdaUxE/IFQSVoCL6IAS5xTpPq6pU9bsqruPEREpENEx+wNo6HD0QvkLgkKBLWzAiExhQhuyAhh8UChJ6QeD1HykwGG63G/FsJMpGkuawFvuNxCvEE/z1x3S2a8jTC5rPPhup0YFzhCunOjGiEFHcOf7jpJix9/GNY+cQnMPjud7nasxfo9x3iS9wmJtXtoFq/Efq8CzD2E5dj9LKnQrkSX+Gpzq5iY9A68yysf897UPzR27HwZ3+B8p673aGSFcqdO7CycwcUoitJA9BO5WNitE4/E5OveAXGf/7noSbG02Kgov8goLrrTix/8p+w9JGPoLzqO6Ddu1H1+yhdgQ4FgIoCenoSxemno/WkJ2P0Gc9A60EPArSOTDTzRiRUYtdfE+hHFxbm3z8+PnFQMepN7YgyANftRzHwTtjovbiX6psoMf2YQcQmd1Nq2Eg/4+clELAnLUH0CfiSg2dOXTTueh3AKT/nQSGwBNBEOclaJfFkQutTQv8XSl9N2qen18bn57p/HkAT+FcOqYdnsXimBNbjQ7PFSFNtPd+02jmAYcJmYnwCD7nowvAcCbQ3sXpSCjw/j8UPfhCz73gnet/7HlRV+hAtm48BoAKjZIBWeqhuvx0rt9+O3j9/Dr0P/DnGXvkqdC67LAb7iBljNtBbNmPm9a+n0R//ccy+/8/R+8I/g+66ExiUcKcf+m1CJQi620Vx2naMXfZUjP/sz0KffbZ7lt8/kqEqcG8FKx//OObf9odYufJbMP1emFwDQIFdfQIwlwOUu3ZjsGs35r72dZr7wF9i+oUvxPhLXgy1cWMdWAxqJIk1ZxDw4Ha7fdzevbvvWLduPe5NO/IaANABcLz7KYe33zbEJA50zWyP4vbmlI+yUy5EUAJmnjnYCXVR/1pDwaphWlt/uHux1cxgj3bjpIpDtAB8JFhiTVsdhwkuqM6m/4mQ0dRmT7mOKKDZMJFJDr3Ar5pgQKnDC9Ak1VAa55ydWw/ZC+zLmc3Qhdl6wlZs3769/vRkrO5rpVDdcQfmXvc6LP3VX6FaXgZBudBtQHfa0OvWQU9P2T7v3Yty7z6U/b4NrBr0sfTlr2Dh6msw/rKXYd1rXgO1fj3IcCCYwHiKAiOPeQw6D3sYBj/4AQbf+AZ6V1+NwS23gpYWSSnFPD2F1mnb0b3wIrQufAj01hNsAEkwWSCxE5BSMLt3Y/7Nv4f5d78bmJsNqd4DAKbVhlq3DmpmGqqlQQsLGNyzG/2lJRt/4cDGva/7Hep9/euYfsMVaJ17bqZlRNtTxA8wiE5QSm+bnJy+A/eyHXEMQMI2yMXTIbbI4V3lHbc9lSJ8f/ce/sR116Fkpzym6mwCdLExWLlrN8zKAFrZSr4EciXAwZO6oMsnj8eEbnnBzUThpC4mRWhtmLILLBVwi3az6rYB7SPKowSuuw8dNJExrfpkNh/7zYnB7n/nROc/GAuRBcgmQSqCK/IxZAlPPfVUbFi/QZzsI1UVijtAKVS33YZdr3oVlv/hH1Aw2zRsMMyJJ2P8iU/C6CVPQHHG6VDT0yACmd17sHLtdVj6ly+g/PznoO683aruc3OY+4O3wuzaiZnffTP0ho2WSUlcBVZTpHYbnXPPRee88zBmDNDrgavKAsOtFqjVisk8WUGPJEiLCNWuXdj3mtdg+S//EqasXCEYQJ9wIkYeewnaj38cOueew2r9DEFp8OIiDW68iVe++lUsfupTMNdcAz3og8sBFj/+MVR334WZP/5jtC+6KOAMoSqSwEddRyYAnKG1/vLS0hJGR0cPmZbuCxBQQRze+yNbtuCcjRvtoESRDr9fooYev7Pn2HkAy35eVRVmRkcxMTZqj6OqrJy+btcuets3v8HlKq6aA22bW108dmwDJnRLQggc7E2tMXLqZhQT3cwM9+l/YViW53Bd9noAJwhyiZAkzUtzwUgSWdFgQoR3SVy5sdUcBTnKcCBse/v20zE6Ohq9HFl6r/+d9+3Dvt/8TSx+9KMwDBgwRqamMfb85/PoL74A+swzgU7b9sQ9R59yKooLL8LYM58J871rsPSud2H+Qx8CFhahygEvfuADpMbGMfOmN4HGxtxBL2GSQx+Mz9wDgE4nXOIByob85mizemaytMSzV1yBxQ/8JamqtFrL2BjGf+Y5GH/Zy6AfdK59NsW3MwPF2WfTyFOejKmXvRTLH/4wFt7xRxjcdDMYwNLXvw5+1auw8c/+HMX205xpK8VmQM8YQEFEZwLAYNADMBoLqRwkGHhfMACGMAefsv10vOzCC1GWJuGqnG47ThIoWHLEaOcrW+GD2bCfaoYxTZv8oARgKjyEhGYiJmbJnuDdbt61I4vgG9dpSdheBcjR/OTPA1WSpEIlQMsMDnQgBOC1ovr6iN9jBoQ7tkwE5ZL4lzalFE7Zto2UUjDB9dnQ38pg/l3vwdIHP4SC2R5avWkzJq64AmM/+zyiTseudyjiyUlwlOq0oS96KCb/8G3AOedh9oormHbvAlcVL7zvfdQ+51yMv/hF2Wsp6PDS4ko0BOHObWIcktEufvBvMPen7wVVJQMgtX4Gk7/1Wky+6IVQY2OMyqC67Tb0v3sN+rfdbmNBNm5A50Fno33aaShOPBETr3oVWhdfjF2/+qvof+MbKAhY/NKXoN/4Rmx829tA42MxfblZKJy6uLDQUkrfKyDwPjEB5A6rDKMyogiknd4cXI5BZBwJMZb882q/V9WclqpSDuh+K90/mTcQqrg7eMDuaoZmoM3x8JGouoh3+9+cgI/AnrRzo24e7quHb6eCNykMk46h4fosnx5NZNmsLYgFaeA0Lo5B8JVk/1EzN20VLZxwwgnSbK1fqAiDb38H8+/6E5SDPhSAzrp1mH7T72L0555nX2Iik+KMqflKyWwMMDqKyZe/HKrQmP/f/wvl/AKZpSXse+tb0X3Uo9E652yr9ocdJtUut24+LiMobsiYg9BDnekyuP56zP7hHwBLNoiqmJ7ExBX/B+3nvwDcasHcfReW//IDWPrgh7D0gx+iXFwGA6zbLepu2YSxJ16KkZe8FMWDL0TnRx+F9e/8Y+x60Ysw+M+rAADzf/u3GL3kEow/77mN2khEomizLorRPTt3zk5MTOJQ2xFPBmLxT26EDOF2xEhMpKIvyp42a3V/H6+aJIbYYxOtSK5ljIDt+Qj/2FLqGZroJxXR0xXR0zXR0wv782ma6LIC9LQCdHlB9DwCrhXzkpK9sKcFHiT8lnHE5Gc34wkZn4v3N35fE8/CKRe1wmR7eJZJtQ/zlwxVM3xUpA++smoNETv1pok5jY6NYtPmzfnQ0rcMBlj6q78CbrnZntWnCoy97GUYfd7PuNRIqQOKtyQ6pGuGgUJj/IUvpJFffAEZtz3K71+HxQ/+P1s/v0ELoWT+2Kma9mc8h90vblryDcZg/oMfQu+73wUAlKTQeeGLMfqLL4BqtVB++9vY/fO/gLnf/E30vv0dYGEBmg1abKB7K1zedDMvvOe9vOs5z8Hi//trcL+P7kUXYeb1rwfPrLdCZXGBF97zHph77km5rlw2u+DHaa0nN2zcmCxFqNNwgO2IMwBJlVZtV7G+nqfZpoWiWKjSF/OLn9VfIt8hGzP/oG/MZ7qt4vMV879VzF8smf+tZP5ixfylkvlLA+YvEvAFAj4PYKe831BtK6Z7MewQ3zGPU8S0XA5LFwG0MBZkRC+q7fiKO3GYlFgR8fM8gY8buK5U7vNZy6/KcZg4PlLh6+Txo6OjmJ6eqi+LZ5pKobzpZsx/8lPO/cbonncuxl/0YqDVCuOVh5WmFgcDDR4SGhnB+C/9MlrWXccKwOInP4nqjjvdW+pMND4z5ZLDNCjf/+quu7D0sX8I6lHrQedg/KUvA3U64FtuwZ5XvQqLn/scyn4ZAh8VfBqRfXcJoP/DG3j3r/86Vj79aZAidC+9FKPPeEbYXytXfoN7//4lwcDknASbZYKZp9zp1ocMrN+n6cAeaGGbkgfvuvOizNl+7JPOyQkjEkCAjDB13M7RlQ31lT4uN1W2WIipVu2bmIhwoXxVQom51QxkjKlBTxYPI8EsUm4W8YQ00L02i83QQXhGZDZh6zVLhdqeJwJI6Tgg6VIjSwhE9Q03PjaO0ZGRZLw5crjyH/+B/s03cwViQ8Rjz3oW9LaTg9fAat1DsAPpTxI9Z2NQbD8No8/4qYCu9L9/PXrf+nY6VWE6M4+EXxEpbWWqsmi9b30b/e9fzwpAQYSpZz6D9KmngAcDLPzJH6P3lS+zZ/hh9ybbQahfO3bw7BuuwOCGG4HREUw/73nc3rDBMomlJSx+7nPgwUDslXSvgahLoPHVjv06kHafmAByIquqsgwgLKbkkIIAEBeB3MYDIt3k1/ovo2fBvYG5tC9enUmWzDDMBoIBEICCWVTGpXBuB5EvisuQEiUejuFKUHLWRylVEt0o+zXh/om4t6/z+FRqA5BHVKVmIj0qIM847QfZRicCuXMQVJTIFNcjd4/5NjY+hk63K2L3AakqcVVh5corWQ16Nsh2wwZ0L7kEUErSYfZs2bPIhfLXk1IYufQSwvQ6AIBZXkTvm1cicq7mqRS7JL7XzVlSc8Fds3TllVwuLYIA6PXr0H3ipWCtMbj2Oix++G9ZJWHJTmZQnZUQbJDTyre/jeV//EcoIrQffAG1zz8vBD/1v/0tmD17RI5QIn8YgNaFbint6YKSfwfa7isvQMCGFBEKreB5vi8vxcZg0B/YEtlKeUmTplNWBhUBy2xQmcqigkTuZERCoQ2WXAVfIbRMVB3208k4uQAsCr5QlVg0JSrrB4hlxgBUFaMzGKCovFKLsBghs92azzVtuvHNYp6GXIxIuRESiZqPf4bnUuljfMiyJoUJVfAC6XCYCTteNUoKy/0BFgYDDAZ9Kw2VDZxSAOaWltCBwoTSvngoMTOm2h0UWotZ9BvRMfdejwc33GDP7APQOvlkFNtOTgiPZMQmpTMg5jMhMk+sxbZtKDZvQrlvLxTA1XXXEff6QLuV2nAMVwglnjScMFvPuLJcDS5LmBtvcJGJAG0+gfTJp0ABWPrqV1HedodH5yJqnzGV1JdIQFXxyhf+hSZe8mKoiUmo8y4g8y9fYA1g5c47Ue3YAXX88QkjE782KSkH3e6zZCDf72t278bfXv99VGUVjs8yhkHG4IIlheMHyuahUyQGXz23pTW+sTxLb7v7BlSmknItzMye5WWUQqVEM88f1gKSyAB2VwP81o7vo6t0LtBgmDGqC/wvzThtdCIUzPQaCFcMKhRGH3QCVLed5XhLLYCiyS4DT7L3yf2E5Amc/cxQR04vMQxs1G28ecvZWF7pw5ArgU72RKNFGLz1q1/FTh5AedMzVLVmrKMWfmXdqbRuvWaCzRYkNpiZOQkTSrvXiqq7noAWF2F22CIWFYDOxo2g8fEwqCTmmlJ2HM9hpGTsEkJW66bR2nQ8BtdeCwAo9+wG93ugditXcZJaJCkJpSo7i494MGC1dw80bKRf6/jNUFNTIGYMfvhDsKmcOu3u5DqKAr9PHfNRAJU33ACzaxfUiSehtW0bM2kYrsALi6jm5tDO+iH2T/rxIbb7IhcgwVc+fv21+Nj37SIp8lF3jLZS+P0TzsHmsQ0his/Plwc/lFa0c34vvnnHHSgPjK4JMQlpv311yq72+6LPBt/rLQy9Z0oXWJpbQjVQlpBIRUiDGapdgENUV24C1CtvJVJJDIGobk/HXmeT3fR1cKrasyxaSuHskXEYVcIlvNpEGK2wu+rhh7fvwQ97i/mTCABOao1g+4kn4sRO1/WLwKVBuxhFwUhNAP+TCDwooforKGCBMLTaEWvw6rbYMIkqxHBJXPaBCQl4mm21AReERABQlkPy9kVdPiHp4zNTjcAf1sBVRWalx/5Uo/ZIJxRLMbOzCc9oBGiCJ8ODu/Ztg6VlqpaXoQko1k3ZzceAtkcA18yQWB3qMIh/3AcaQL5tjaNoIoR4ADs2uwREABl2B1D6jyjYrnB1/hNwPLOY5Rd+jBMA9mD15ua05Z4zDB8JMlWDSFnvGJwyIwQuCXVVHpILJIfmhu/l/nFKr5OGiSYZxsW1/w7rrs9ZABBiJUp37Dmcsm4IMJXhqqxqYLucbiIbuWfiKG2Wo/HrStEkkZp1UVCr0+YKrkhqvwcftBWtFyGWE2bAQq2Wqy5G2e/BLCwSrCeAik4b0IVDYkztfEH5tpDP4YFP9uXTRSZmUcB0R0LWoFpeAg9KVK02qNPxSVJkWASKOZU/KDCe0VHEMYpOh1XH5snx/DzICT8DCrhXspoigoUjLzjkdl+YACWAlaBc+dwKu6Y+TBi+Ppphl58vsscirObst9RS3kPArXBBPtFSDLR4C7B/4netAnAdA9MAKvcsGROgCdjGNiPR1vgkD/1xUlzERigggFzOWoXf3DnhRqaA8ASh9sX6EQg0kZK9vNlfgEaGmGQGKpD8szHWPxXMBBURQfjioDQogUGZvSzeSeNjMMdtCghrec9OmPl56PExD07EHvo8Ys5GIPZEREzseKq9+2B27GCfeafWbyBqt8FhNwg72umkOZoAn1dfC6VmoNWCPv44xxaAwd13odq7FzQ+ge4F52PQLlANKoQBJ2vN4pEpRts57VSoDRssSHrDTSiZUQDEY+NQk1PpjggeGQYYA1OZFcC61g+1HflsQOb/IOBnCGhbTZPCJDLw3Ir5p/w0VVXlBQkEAbAH162kDZYWs40Q+CdF9GrPFwNixA6AAy8V2mqEqzW3zZYB/A8gMb1CbG+LaKRi/jMGLo23EBQxG0Lwl1mOFjm4NwM4iVWqS232Ug6O5D1x+jNMwhsFLCbuofxZyWJQHBGib0BKX6VSsZpp4QCs2eZLg0VGw8y9FTK9XgZ+xbgF6nSgTjstSNDy1lswuPEm6M2b6iuRcJxol4tJqm20wfXXM995JxSsxKHTtoParRhTkeF8cVAOWPQaEstpEu/SGu3TTw8hov3bbkf1gx+gc/JJaD/q0aCTTob54Q0ISnrgtqKIXBI5xqi0Qvtxjyc1PsZmdha4+iqfOozOpk3Qxx2XLKRQegmERcNmFveyHVE3oNsjOxj4tAE+bhgfNcwf2dSd+GjJ/FEA13gt2QAoXVVdGdQnpRMBHmST22CxYt5VALsN8x5jeA8z72ZgNzPvYcbK/ohf9JUZmAOwC4B9hv1917hSuztEOwH05H3BLcneuebC53zHK1N3KQXULzwlobQk3C5oxdLNg4ToI9lmdlE2OFmGJd7nUPpQN6AGsiWPIsAenuohTaf2VEvLMPML2QtFj7TGyMUXo9XuQBNgdu9G73Ofi1IXkuaaiD5OuCR/IgKXFRY//RmUc3MAiPToGHUeenFqMiRziYS25TqwWACS7yZC58ILgYlJMgwqZ2ex/LnPg4xBa/tpaP/kMzBwdwjFzUEN7rQJvzscnjFy/vk0dvnlqBg0uOa7KL97DRRZWmhdcD7UzAwStVJodgAWiTAcoDrAdr+cC7C1N+PnpxJYGGmloEgFU8xv9MA3ScaKiebAxCPZXCIBs4gTUCBbOhsR8VWwSUpEsJB75TIZPSbgNBlykbUkOF0k7kCIocwN5d8DtejnkNSQ+4LrWkfCksixPmbAgGm1mbR7kGFPDBfzs9JDuWtvfGEtvYPRedjF1Dr5JFfAh7H093/H1Q9vyLh8ZFKBJWegT6IDEGFwzTVY+od/sBYiGO0HnY3OxQ+VtYwiWcrKO/55lP7tX8LSHGBG64IL0DrnHABWi1n5xMdR3nADUBQYe+lL0f3RR8G6WRFcgk4/gqjUaIe0cSOm/9f/Rvv07aBeD3N//ddYuXunBVS6oxi99IlAu9VgwwUNcU/ZHywO+v17ta/vFwbwH+ZmP8tV1LiISzI8bwbYVw6wr3L/yj72Vn3Mln3sLXuYLwfIpIsC8REfSMn2H8S5BCBgthxgZ28FO1eWsavXw96yjz2DPu5xnw2We+DlPky/BPoluF+BeyVzvwT3S5h+ydwr2fRK2H8D5t7A/T0Q//rgXp+5N2Be6XP8bMDcG4BXBvb+fgUzKGH67v7lPnhlAO4NYFb6bFb6XPUGWUBdetD4Ot2mTUWHthZd2lJ0saXoYKv7uaFoMaqKOVNNzaBEec+uZM5i5RbYunjbtqH1lKdQCbvx+t+9BnN/9Hbm5eWaGRNTpIXpkkToWROL5+Yw+wdvhbnpRhAIRil0f/IZUJuOj8wjVZNq2ldC+g2BO4AVvMVxx2H8Gc8IuE51/bVYfMcfwSwtQW/bhvV/9HaMP/GJpFsFVGCoXqkhaDAUGO2TT8bM7/4uOk+/nAFw/1/+mVf+7sOhcyMXX4TRxz0unhrkuUbKme8qK7N8b30B90tRUF/ESI6ngsE777kRf6FuTdcH6drNViXKXNqPAzyHI9psZi8ioA9grhrgtXddh7ZDvm3agt2wFTNm2h2+QhNO7IxQ1GSE7PWZwgSw8da8R0CCSzAmqkqgDCyDxHLE1KuvwssePrSYxKASgjVIFUyoAq/fdCYMczhX0Z6gbLUPzYxJ1UIlcDtiAFWF/p07orfBS3USh3202xj/+Z/Hwsc+TnTrLQxmzL///VScehomfunlgCtyKcu6QQw5KWumCFhaxvxb3oKFv/lQQDTaFzwY48/5acscksxC8TDKcMdEU/BMo4mwCGPP/CnMfvCDKL/9LVDFmH3/+8EnbcPEy1+O9oMfjOLP/xzLf/FntPihv0H/hzdisLwMMKPbbqG1dQt3nvB4jLzoJWhddDEMKfSuvBKzv/kbULt3WiE2MoLxF73IMjCTp1Une+P6icmJ/u7duzE2PnbI+/p+YQArceL9GrBh0C39lYN+FgOM+dUdYYejiYM4w4qUzLhtsJxeSAg0vsAG5UoPxDrEO7g+W6wp1eBDpF5ygpzjAkY+P7KH0B2Hm6e7Jb2k3s1YZzt8XhDhxM4I/FsSTdkRZtXgJWBm9G65HdwbAO0iMET/PYHAhtF+8EMw/d/+G/a99rXgQZ9ocRGzr/8dYNDH+MteZqv9cux+QrweBVcEs2sX5t/yFsy//e1A38IyamIC069+NYpTTrXE34AXJtiS8CrUThoV7w1Lygy97RSse9WrsOeXfwk8P49yYRE7r7iClSKaeOlLoLdswdhr/ic6z3kuet/9Lvo33wTT66O7dQs6551PxfbtTJ0OYJgGX/4y7/qVV6P37e+gZRktjTzt6Rh5+tOFkeb7GPEMtjjn9WDG+vXr3d5ppoD9hQXfLwwgk+73Lp3JtQPA+e5dn2WWmm3B6rA06WryCG+gdv+axk7Zz/AsTgR5FFNJMADXblbhW+eSRNw6oqBKsq/Tc/skSM2SJiJwQOJdnNIXEfHgljuomp2DPm59UFlDYJRDFqhQmHjpS9G79lqa/8sPcAGG2bePZn/nt9H/1jcx/uKXovXQh4ImJmpYIADwwjwGX/kK9r39bVj+3OehBiUAQtVqYeqXfxkjz3xm5Hwp6J7iJU2uM894VsGTCMD4s58FvvZ72PeWt4AGA6Z9ezH72t8CX/tdjL7sv0GffQ70tm0YO+UUjLv7AgOvKqpuuw0rf/d3mHvnO2wyEBRKNug+9GKsf+1roaanRVk1sWSxYMk8mH9YViWKooV70+4/DcCO6RYAXwRCDoQ/wyvHZxO6IQevuam59oiL/9iJioD/ZGADxJoyoIhZg9AGsB3AOGBPFip8YAlzYpL68US2EUzbZMBA3aUX93LuDiN3pB7BJVNCWs11tpE+1RsVmdBwT41mQqNioQjlPbtQ3rkD+vgNqEUTedZkGGrdNGauuAK8vES9j3wEZCpUy8vY96G/wexn/xkjP/pIjD3hCSjOPBNqw3oQM6od96B37fdQ/vsXMfjqV9HbvQc+2RrtDiZf8hJM/fprQF1/cEeq+FuEVoGMgZmbQ7ljB6o9e8ALC/ZEqYkJFOs3QG/aBBodja7BWpQigzpdjL/mNejv3YN97/szUDkALy5h4X3vx/ynP8utxz4e3Sc8AZ1zH0TFhg2A1jAL8xjceBOWv/QlLH3mM+Dvfg+q7KNQQGUMiodciPXveAeKcx7ktBfBkaNrlUFQzHy7Yb5paXEBUy4BqqkdSFLQvUMQ7kVz27IDW4EnBAVJfud/FfJPapUeX+kB6B1pHuD5bAUaYaCVsmYbC6MIkyXjQww8AoDZ2uriz066ACe0R6g0UaUlqqnXgbBI6r6IZkHKCUN0WVAXKBXmQCNX9BuKs+4jqgvJ5fGsPPnIaA551cJ+R4po82+9ClPPuTwQT9InKchIwdx9N2bf8AbM/fmfoVxc9Ha8K76jwCMjoNERgEHV4jJ4ZRltNi6S0T6wMzOD8Ve+EuOvfCXU1JQlWCNZnQ3R5OVlDL79LSz/06ew8pUvo3fzLShn54F+34bfdtrQMzPonHE6uk94ArpPejKKM84EtYpIkH6oLsbD7NmDPW/+PSy8611Qc7PMRKh8mbNWB6110+ism4IqClQLCyh37ab+4hIY1oOkYFgXGqOXXIqpN72JWg95SAxfli4D6Q+1xw799dLy8i+Oj4+VQxbazfNRzAAeaK1lJ3u8ZP4EA48FYLYUHfzpSRfQSe0RQTSxEEiiCmQgL0M4SJGZTZTeHXII5IcczpSt9TU9OkyyFPu5jEqUx1kHJiXCkvx/CACMwfQzfow2v/7X3GEX6RhrbJwIvLSExQ//HWbf8Q6UV10FVQ4YiNxdhd8VKYeiGwCm1cHYwx+GqV/7dXSe8mSg1UrH7rACVAaDK7+BhXf9CZY+9SlUO3eKSkp21NrNivfvKq2hTz4Jo898FiZf/GIUp52WhDdLFx96PSx/4hNY+MO3YvHr3+ByMEABiNlMzDmC8wwMQGidcAKmn/8LmHz5y6E3b06PHHPLHxiw2xBExMz8Sq31OyGF5EGkAMu2xgAOU2vbBZgYMP+jZwCbiy7efeL5dHLHHloR6gsOm/XAIyiADj4yMnqzKPeYRdQ6yyYM3yFViOWhmBmyDEKGwAtrLBCBsm5beaWLe6D26afgpHe/GcWmjYDhWiyO60B8tsuerG6/Hcuf/CRWPv4x7n3nO6h27UblUrvtARtE7U4LtPE4tC54MEZ/4icw+tSngjZvSuoIJsxlcREL730f9r3lLShvu7Vhwu28aQKIDUoX5OHt0IoUOg9+MGZ++7X2XbqQPpxYrFYpVHfeiYWPfRxz//BR5muuRrF7F/r9gXcdAwC0UtSanEBx2na0L70U4898FloXnA8qCtSPLa/jRc6O2mWMeSqYv1G0ov2/xgDu59YhBQZPDKwG8BgAZnN7BO8942I6ySV7KEekJCRzQhzSRrB/8/zyClbKEqYsoV3uvtUWxBFnPvYYmcRx4JtyGW2GI5rtNZG4y2JikmcHxEKIe2hRRO457AK+dCMIhG4Xp/3+b2P9JY8KR3Y16aiuyrJ7dxyzmZ9HdcMNGFx7Lfq33opq1y4YY9DeuBGd7aehOOts6G3bQOMTboBCdfLJN/bEIZ5/0xsx97a302DJHv9egcFFC61TT8PYjzwM7XMeBJqatKc479mNlauuxvzXvwFz+23QIt38/7d35UF2FOf99/XMO/be1YXQgSUkwIBFJMCAkTDGBipgicuuVKpijB2TSkzZKTvxUZC4sF12QtkyLsfYQBycBKyYw0AAG2yc4hRCCAzYgLAB3UharbTa++07pvvLHz3d0z37VuyKxXpK5lf1pH1vZnqme/r7+uvvzB0xi6d//Wto/uSngDAkS6esEtuLGZOBQY62bkH06kZUNm2iWs9eQCkE7e3IzZ+HwvHHIzzu3RCzZoGCQJdQs4OS0lkYhXBSSpwY/EStVru4VCr1T5s2re5cbLSEIP9PEBvZkVjsRD6ktiUL0N7eZqMdAV8RmIjUflMkBPqqVXz94V9hR28fokjG5SodO2MdM5e73icSt+OB4EgU9ZCsOikdwZjvyTcT0aXNgcBHf3Ef/uHsM2zchseRPPWl9XCwhnnR2gqxbBlyy5ahxZhOmXXSUHuuij9O245oxeUyBr69GkPXfxdcrXBIRESEwpKT0PqXV6LpwgsQzJ8PyucdRz9GW7mMjjc2YeTee1G67VaoN97Q/gY9Pei75hqofAGtl1+hid/RMxAcaaC9nXJLlyK3dCma4+hVK9XFsRamOrDOWux0whUPPUWYq6vhXxWLxf7unt0YjwFMplhoxgCmCsRGgZckHyRt9goKoU564ljyKN6CekVB4oMMXfGoMlrDKwN92DrcP5EnOIDVf1JIL9iTaY8BkPrVQ7j8M5/GwgULU+t/ysThEa+jl/ATuji2RFe7nyhRrSARb4VG7r6H93/ve1AV7R8QFnLovPxjaPvyNQgWHa2vidvzFt1CAYX3nIjCicejbdVKDHz1Wow++CBYSlR6+7Dv2q8id/QiFN7//sTPYMyAKUA50p3nL83J2em8Cekv7lAZnsnolop/yVGEBUct9Ig8bbqcKBM4JK7A/xcxriqWld4Lx+4/SRERRUkJrljL7K54sXQdK8Vd8d4suPZD/v90oA+56oT6n3TbB2pHkHP/+Bi//vpr/Mgjj/B4EzCpj2hWdHOgHkUl42HFHsdez+71RIg2b8Hw6tUQgwMgEGSYo+ZP/RXav7UaweJFyRinLSAeYQrkly3DtB/eiKZLLoOM4xrk9u3Uf911UL29IBsOleqT1Q6m2033bzzlbOoaryV+rFItv1KtVjBVyCSAqYUxT+ovxiRVL0uOPd1oo42GPZk3wgnqiS+pAtiE2JXCvW9sCaxHcTzOl0S9P9bvwvzNdc4fry0Q0TQwz6/Varj77rvx0Y98FO0dHUhRhKN7YL9pSvQTXtOO2TIxj1vZ257PUmL4tttQeem3mnMxo3XVSky/9lqIzi6/UAjD14GkhowVQ8ydi67rroPq3k2ja9dCABh59BG03P9ztH7yitTgpKQbz5Ybv2XrHo0kwYn3COOu2ASgxOA721raKn1DfWihVv+Eg1QCZgxgChG/SC//uM1rrt3hPL27dx571Mhx5pQ4Db/JfUA7ckL8eVXJHTSO9DaRaeCYp8bkFRnn1Lpw+BmBSOZzuUurUfSvrFS4bt06fmrdOnz4wxc6WYgpEU1d1jMm0MXxU4jdf53Kh4mbscsxiRBt34Ghn/0MMs46nXvXUei6+hoEs2ZaW77rb2VTRpjRSLNCpRAuOhod11yD2sf+AtH+PqhyBUP/tQbNl1wE6uxMLBBJBqukP2MYffKy2Sj5HOcIuxNytoQxoyAGPycj+UTEEbrauyYxKw+MjAFMEeL3JaCTiZjfWJiFxghxdlX3FDtsM5/F5Q2sc41vSJdE6CsEwUBF1q9zcCBqTp830XMn0lZOZwTu4zhsYXBwEA/fdx8uOP88UBhaDufThKuRrKPCSCkxk3pl5J8ab0oqzzyD6PXXmUFQYLRdfBnlly1z8hQ6plIbnOXvuxPDevx4ipE/+2wUzz8fw7ffAQGg8pvfoPbSy8i//yzbpu8UYe6TmPXYPr8jeJHPcTzpxkwgfayqlLq1UCj0TtErs8h0AFOFJHmB4/5PdjWvc0Hyl1kgUiY5oxVwLuKpJNyphFIKUkrvcQc2bkRlx5u+2QPw9+CeJs/3ZfAikez3sb0nECAll9atY1kpgwEEnV3UsmolEAZ+m/7QO/oF5yX4Qw5qbkbxoovA+YLua38fys89m5yfPGHiQuWFFcf+EK72Bf5xfUkiiThKPWLm5yIpHyhXpm7vb5AxgKmEllNTqWjjqsEw9v+0EorGTvQ4AWAiErrNpXlCYyCu0qSgdeDaUjYygqGnnoIaLcesUC9xZgtg0/7Znk+gCrmbEYjZLqJcGkXt1Y0AdDmu4sJ3IX/C8YlS1dyC3P16ykLhiu4OXROA/JKTgFkztQGSGdWNr4KiCKYGQyy+wa2eaN+zq3io3ynY5Z45tijZXlaY+ZZiodBTLBTiIXi7hp4EGQOYYiTlwYHEFk+W+PWrZiveh0JwENc+FURscu4FgXDi+vwbYAonwNQPQEzrAEgpLr/4O4y++FvY5JxmZBgOkxvrfZCWdMhZqdmRHgwTUUNDpPbssV584ewj49gA9+HqOU4Y6cRwB/J4s9nTBzNnIj9rlv1J7twJrlS9lpOLklfltveWhGvsK4mJk5j5f6IouqdSTvS+pgDoZAuB1kOmA5gq6Plj1DsaREAYgnKhLmJkfyZAew5iS18fSpWyfvdCQMUbBkGEvaUSUnt9YxZsPOgZ6y0oLCUwNMLDjzxGhcWLEMSRfYwUMZiEKvHfVr9XL30X6hMSRzVQtUZkvAVaWhlhSN6S7jpE+a5YvgXCTUtmciUWiwg62iw5q5GSrt3XVPRej91KWL4Si/ecpLr37hz/npb2Yn3xHmZeXSgU+ru7u3HkkUfCpl13+z4Jx580MgYwRbDBPs4WgIhA+QIhV7CKIlPtmAKBoWoNVz/+GF7evRtBXDVZOR72ioG+iub8jouMOpjne+cHgAEiZc30BjmB2p7dGF67Fh0rV4KDAEa74SnC0zHIqUCoxBxaf8UjEhBCJFdJ6XjrsU/nplVXp5DWtKSzAkmpk50AOi16GJBODUZ+FsV0oIarJETCFCwjcInfHwKllPpxuTz6ZGtrG450Sq/XYwIHi4wBTBGcpKSJiicOGzXSKwl3dQGiWo33l0roLb9lJiTtnaKndGMyAMBECyYDQQJhLgcmoPTssyguXoymJe+BUuytsnVXL0pMhgSzytkbeecBADUVOYhTYxEA7t0HLo+CCnlLaMxJwY9kYMmRNJCYAByNPhFBDg+h1tdvdfxhZydTPkcpN13vmexvqZU/NWrwzSO6BWZ+TCr1A0DUNfdMlR4gYwCTgX5P7cyYBxvHBgDgSK9ordBFReCxAze1jZn3SiVVktO3iSXVVMKetPGroeCQkH2+vkoZG3v32UzIuTvuxPFdnZgxbx6UU/bKtY97oc3OJPds5G4MQfy7aGujYMECpg0bAADlbduhdu9G0NWltyL1XJjY2ad7GwPDoBITnty6DejerSUzgMKFC4F83nshpoZh2qBpH9NhdnUJWD8AAXiTmb+SC8Odhby1Kk+p8s8gYwCTQDwlzgXwLwyEKauV3tJpBqAAJHkABYFUuqV65izsDwPxbwB2KYZWOJtDevXaB2DgUI/DeGMDJ+IZAH69ZTPW73xTezTG43HRrjfx7euvR0dHp850WMcCwiYbT13JAI623CGxfB75k0+m4K67OGJGddculJ9ej9YTTohX/cT9ynz37mNpvo5orRTKjz4GGujXncvlkF+6NEk8Wk+3mEohZ+/rwvNPsG1UlVLf27p567rZc2ajtbU1PuWd4fsZA5g8WgDMgk6QO+atuDxBa2kVXKnTTAsBQh113t4A4kYGb69+8xugq6/2jzJDNqAJMAXb/XIUUTmKXIEat65ZQwsWLcIXv/BFhKGOr0+viuNO9ZTi0D9EKCxfAZ42nbh3H6NWxdAdd6D50ktAXV22XfaUdK6tz3j+wFFEan2N3LIFg/fci0jp9PPBUUehcNp7fSnPeUemr2YbmD7NKv3ca2KPT6XUf5QrlZvnzJvDzc3N7xjhG2RmwAlCwHrhBI7ayPuk9V8MJnflMWIsOfl70/SsjKkwTfwNjrgbNWe4AmhjhgAgOJ5r1WpVrV69mtesWQMVp/cy8Ka6q4m3dvxxvAXj0c8teQ9yp52mRXQC1dY+gZHbb0+0+0icbYz93t9KJDoae6dahOFbfozqyy+xAkECaDn/fIQLFyZRi/YRKVHqxVsL/Wi+c5GnIIy3DXFtzHuUUl8pFgtDzc3Nf5T3lkkAkwWRcCP0Tj9yDt6tEz+SKdKoWEEx0FksoL1YHPvy3ZleZ/43/BpfD1qk3gzgZgD5ePUTABETU0AUAFghlVrc39+Pr3/tqzjpmGNwylkrxhCIHQNXxKrrBeiY9pghOjrQ9olPoPLkExAjw8BoGX2rv4PckiUonnVW4mE3zqJqeQEl/gkj996DkR/dzCFLRADTnLnUcvnHQfk8WMnEjOFaM5wV3iog7Xe2NkIrZRBIsXpcKfklIuqJahFybzPb70SRMYBJIk27qxYfiytPPRWREMlq5ij+2Hr+JccSf4A6W8dD3cGDREywv29qavrc6Ogojpk+B/2jg1SFQiQlLVmwIHhhy5YbuVY7VjGr7p07efNdd9PSBQsg5s0dO86GmOwe3UhSZu/uWw91eD+j+YIL0H7pJTxy20+gQJBbNtP+z38O07//fRTOeJ9+R5zyOayznUAtwuh/38v7vvglqJ69OrowDKn9yiuRP/XUMXt/y1fG0fr7Pg1sdxsAEYNflFJ+PgiCLevXrsfys5f/0d5btgWYKMbbioUBOBDEYCil9IeTvPz1EBNLvaVoPDXUYYPRUV0o5bXeXegpDXN/qcTDlYoSAUmllM3eLIRA1NPNA3ffg8obm2B35J7WLEWkTtqyhB0khwGGaGtF25e/jGDpUjAYIRHL559H7xVXYPDGGyH37tVtCwFKfRBLcNG2bRj6p29y/2c+A7V9GxgExUDrBRei86pP6/gCYyKMn8NTA6QHpU4yVGMaYfB6KeWV+Xz+hd7eXqz4wIp3fN/vIpMAJgoS2sesXvJNG1PKjiOZZ1TSU9ULELG7Uv82h7qf7wCOmz0ba195VeWCIHJtmzKSqG7fwbU77kTHRy6jwnHH1XWqGTNAllMY8T8ZOFYK4QknUtd3rkff3/w1+PXXWRFx9fU3aO/f/T2Gfno72i69BMUVKyDmzIHIF8DMUKMlyK1bUXnsUZTuu5+jl18GyQiCQBEzCstXoOu66yCOOAJQ0tf8p6INPQuG4wacdupm5keVUp/N5/OvbNq0CYsXL/6jv5uMAUweYyzKmqzZbFv1gpC4elnff09PWF/jfSDB4bBFcz4PIh33YDvKjKhSAUsJ2dODgTvv4raVK6m49CRbtSdhFoa/phxpU+G0ljswUDznA5h+000Y+MIXUHrhBSgQU6WC8tonUXt6HYIZ0wmzjoAoNEEyozYyDNHdDRoYYIpTjykAHARoOfd8TF/9beROOD4W/RPXYU4Fc3mv0ih7/XjQ2CLKP5dSfi4Mw839/f2HhPiBjAG8bdg13gTpERBH9xuzQeIj4+iK9GVj6D0ngDZibsoRCRWfwwDrICOqAKwOA1Ogh76BATAzckFg55tiBisJZgUmQrS/F4N3/4xl335qXn4mRLEpGZvEpmbHnGFs+Y51hZLfAaBwzjnouu0nxN/6Fkr33ssYGtSx2kqS2tMDtacnqd4bvyEjfiswaNYR6PjEJ9Hxt5+FmDtHa/1dnjOOB6P3zJ6lkQjgEcV8i4yifw7DoHtwcBBdsZnyUCBjABPEeKK5UT6xjfZx3fhsLKCzs080zKzG1P6YU1PqFgaG4rQgRkejmHk/Ef4RwBuHeizqQacvQ5NUPBdJkmAQgO0Dg9QchgUC5rid1VkFYTVocmQEgw8+iNqeHrSdfx7CmTP0iktvscdOeeAlijlGeOIJmPmDG1C++GIauvVWVNavg9q3D1Iql/DNQBOHIQdz56L1nA+i9YorKP++M4BcTnsTmmf2eXr9uWGtAqZ/RAzeyYq/UatF/ykEjYogRGdn5yF9bxkDmDxSPhxa8afdPE0RbXPM4QlWS8D+xHDbAgqS+XT3Jo5OrA/Ad5kbkwHEXTkJwL9DO0s5PzOVpQwBdMCNZSACkQDYmNMAjiIuPb0e0c5daLvwT6nw7uNAQQgTBpz2FXA17/6gx1AKoqUFTZddiuJ556K6cSPKGzag+tLLqL25A1QuIwBBtLUiWLgQ+T9ZSoX3vhfh4sVAsRCv+o6/go0Y9N6bow7gNMMnEElmfkIp9bXSaPnJfC6nCkU3ivDQIWMAE4RZX9L+ezqpb7yeUVyHDokTr7Vnx3tBUOwHxHbj4N4EJpqwjsWbaWyx4YZBrOdoAjAPsEVx007P7C2g1iTmjpU+VtmyFdGan6Lt7LPQdMbpCDo6HfPIGCVsUqjM8+gzf+p7UGsriqefjuJpp4GlBJcrgIw0jYYhqFAAgiBuS8U5/dlmW9X5Hckz0yRVQvT9kxTvZIS9bmb+kZTyh7kg7O5ob9Nnvo0Q3qlExgAmCGUImlNJP0tVkn3DkABUGGgGEJO1CAISrUWQIPYXDv1vTggcm28BFdsgAvKEAgawozKKPllzrhhjhGgYxN1TSMr6mdgI/zx3W08AqcQm7gXqBQKqNILq0+uAnTtRPOUUhMcdp+Pv49bZ1RH46UNgG4VT61AhsTIIAdHclGK05NQk4MQmm/ZWTItnYw6AAJSY+SGl1HfLlcr6vv4+edS8+cnpDUD8QMYADgbea6/u2Ivh0U1x9k9KZj4RwuYCmk5ZDCrm7GU22RMBLUGIq49YjErTHISBji1XTkqRb+78PX4xtDc+248zaDzEzvXWJxaYGxawpNgGsxQaTzsFIBcGmD4sUe0egLTFlOIMSEQgxSiDee2e3VT9w2tQv/41eP58zD77/ThjxQp0dXbG5RR83UsicTircqwpNKu5Ocstnpr4F/hXj3np6S2A8VVKfqkAeEYpdZOU8oFABMNtra1oa03SeDcK8QMZA5g02PsPTKwgWCFSAKBLtxKIIMgqsNxlj4yvAAikFDVRwHkKk1gBUwILQJ6Ee19NO43KARL6s7P79KYuXDv7WJjKviQSu4cICNQziuGeHbZ3Kl7JSRCEENgnq7h264u8rTpKSkpIpdBy041YcdZZ+Pjll/MHP/QhzJwxEySIlKmsa0V0tszEe0hvT+KH7pp6i+ya8DwZJt1ezOr1T4PMvAHAGmb+eRiG+wYHB73yXY1E+AYZA3i7EHrfr8X3OEhAxNYoxYBUYHYJmexkYwUQ6x2CqRJntdFEYC+/oFZWj1/M4tAipnyTks/0AiLWecTqUV3iwy7OCm5ufFvZRGnfKmJASolKVLPS/tDwMB566CE88fjjOPmUk7Fq1UU477zz+Nhjj0VTU5MZaGbjM2wH3qkIkA7IYMezcIzW1nHvTtT+cVNUBbAZzA8zcH+tVnu2WCwObtm0BUcvPvpQv5IJIWMAk4Uj4gKAre0XTzCTYEIzBAUlFUScAccNX0+C0XSBQErImpyVwiV3IjS8m7Bwn1EySGlhyHbaBsuZymeJU7xDklockEpBquS4IIIQeqRKoyVeu/YpPLN+A91www0488wz+aqrrvr98uXLwczzCfBjackmXx/rO+TkIUz7HKS8fAFCBcAuMJ5j8C+Y+fFyubxDCCFNBN/CRQsbRsn3VsgYwOThvdWAdM1exSpZouNEIEoqrW1GzmirnWDTJD2226hdY4xLqX/Tho7doNTYmHVVuD1wnaaT/fiYjiqlEEXS3ZNTEAS7mwqFm5kwIJXiQAQUhiH19/erBx98UG7ftm39Y48+ulcxnyBEcBoJOpWIjiHQbBBaoJO4pDR6Ruwf83YZQASgBGAfM28G8FswNihWL0opdxSLxXJvby9mzJhxqIf+oJExgAnCWXmF8xPd39+N35UGELFCAEIQy+iKGa1NTfhseS6OKOaAQPgp7QhQSiZp/rUoYWcjuwFjMaghhX9vjFIlNYygUye9OZI9tyfoOOW72EkbBiJi5j2s1A8Y6C3FQUcu1j39NPLFIjasXbd91/adv/zABecWC8XCDCGC+UT0LiKaTURzAcwAMJ1ATdoRAQAQMfMgEfWCMcDgbgC7wbxDSrVLKtkzNDRUCsOQp02bhlwuRwAwffr0w2a1r4eMAUwQrken+9vzpX48X+qve82s0SL+7OVtaG1pBQJiCgI91aUCx5GDslxJclO4hkKztfAfoaEZQGqoHDGaE+7gbWrM6WRz51rid1mG0d0xczWSbxkwddqKM82fZQBvxp+nH3jgAaxcuRK7d+0S7e0duUJTMRBExCAoKdXIyEg0ODAY5fN5nn3k7KRDMVtramqq28/DlfiBjAFMCo4Qa8phe8ccCwED0Hv/wRKiCtv9PgDAhAyzrzNwbf116n+MV/23MWDSgnu/xb4A1knHdjLNJChxnE4I362ObHwrmA/eELJq1Srzp4I2100IhzOBvxUyBjB5dAPYAG/bromTgICBowG0A+CQBPJhgCAUOm04myhBwQSVeAd6DsTmu2dRA9DYy7/xeHShuSSxKZzl+TE4NnjLFchufRAIgWIY6i2Vb9w/ZNSYzsU/HmOol7O/UZlIxgAmj4cJWOt4hwLxChaSaIpY3cbABwGwgnYbZEP8VsJnclNJJWkuLPmzkspxkLFSRSPzgDF4rTqCm3q3mm6yw++sSS42iTp1VfSxnBCosMKQilyjXNDQUhDqE38jI2MAk0D8aqvxx/0NRSEARinSWmMAwH5Zw3W7X0MbCQiKhQSCrenmq6ONF0ziEvxCacAeTd+vEeFugQjAq5VhvFoZPuj2rFnV3TAcwqW0UVfxt4OMAUwRVDJJpZkmZSXx+NA+97S0FdrggO49XlxLY0NiCp9R7/k96me/+GqGt4uMAUwRFJS11Vu/lfjYODM2TfRU73gq9LChlyACSgzsj/tMSAqFpB1olbPdt74P7I+Zt9/XOyUeUErVJvQwh2oMDjMpIWMAUwsGYS8YO0ivhu7kV0iIwiTMONDeXugGLZH0QZu1GhKxou8PBL4cQBE6LjKIvZ8EWYmewMwRYKMqmbXUFAAUIC7uy6AgibylOB8o9YIw3PBy0GGEw4tdNTDiLO4kgdkMNGulF1lrHif6rwAgx5mITfy/G+1uVz/FVgiOBGg3AeUoo4AMGTJkyJAhQ4YMGTJkyJAhQ4YMGTJkyJAhQ4YMGTJkyFAf/wsrXbAywY7xUgAAAABJRU5ErkJggg=="
  }
});
})();
