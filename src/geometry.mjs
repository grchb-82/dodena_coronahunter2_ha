// Weltkoordinaten bezeichnen wie in pygame.Rect die linke obere Ecke.
export const WIDTH = 256, HEIGHT = 224, TOP = 20, STEP = 1 / 60;
export const clamp = (n, min, max) => Math.max(min, Math.min(n, max));

export function sprite(key, x, y, w, h) {
  return { key, x, y, w, h, vx: 0, vy: 0 };
}

export function intersects(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w &&
         a.y < b.y + b.h && b.y < a.y + a.h;
}

// Nur im überlappenden Rechteck nach zwei deckenden Pixeln suchen.
// Beide Masken verwenden die gleiche Alphagrenze wie pygame.mask.from_surface.
export function masksTouch(a, b, masks) {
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

export function drift(obj) {
  obj.x += obj.vx * STEP;
  obj.y += obj.vy * STEP;
  if (obj.y < TOP || obj.y > HEIGHT - obj.h) {
    obj.y = clamp(obj.y, TOP, HEIGHT - obj.h);
    obj.vy *= -1;
  }
}

export function steer(player, input, boosted) {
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
