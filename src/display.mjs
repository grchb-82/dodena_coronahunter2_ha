import { WIDTH, HEIGHT, masksTouch } from "./geometry.mjs";
import { heartSprite } from "./game.mjs";

let graphics;
export function loadGraphics(encoded) {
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

export class Display {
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
