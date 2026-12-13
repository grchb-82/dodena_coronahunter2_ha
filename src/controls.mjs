import { WIDTH, HEIGHT, TOP, clamp } from "./geometry.mjs";

const PLAY_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowLeft", "ArrowRight",
  "ArrowUp", "ArrowDown", "Space", "ControlLeft", "AltLeft", "ShiftLeft", "ShiftRight"]);

function capturePointer(element, id) {
  try { element.setPointerCapture?.(id); }
  catch { /* Bei fehlender Unterstützung übernimmt das Fenster die Freigabe. */ }
}

function primaryButton(event) {
  return event.button === 0 || (event.pointerType === "touch" && event.button === -1);
}

export class Controls {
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
