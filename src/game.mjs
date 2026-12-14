import { WIDTH, HEIGHT, TOP, STEP, clamp, sprite, intersects, drift, steer } from "./geometry.mjs";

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

export function heartSprite(life) {
  const whole = Math.floor(life / 10), fraction = life % 10;
  if (fraction > 5) return (whole + 1) + "hearts";
  const suffix = fraction > 2 ? "6" : fraction > 0 ? "3" : "";
  return whole + suffix + "hearts";
}

// Spielzeit in festen 60-Hz-Schritten. Keine Abhängigkeit von DOM, Uhr oder HA.
export class Game {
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
