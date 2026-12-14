import { Game } from "./game.mjs";
import { STEP } from "./geometry.mjs";
import { Records } from "./records.mjs";
import { Leaderboard } from "./leaderboard.mjs";
import { PlayPermission } from "./access.mjs";
import { Controls } from "./controls.mjs";
import { Display, loadGraphics } from "./display.mjs";
import { AudioBank } from "./audio.mjs";
import { view, icon } from "./view.mjs";

const TAG = "dodena-coronahunter-card";
const DEFAULTS = { sound: true, highscore: true, fullscreen: true, autofire: true, gamepad: true };
const LABELS = {
  sound: "Ton beim Start", highscore: "Bestwert und gemeinsame Top 10 aktivieren",
  fullscreen: "Vollbildtaste anzeigen", autofire: "Maus-Autofeuer auf Geräten ohne Touchscreen",
  gamepad: "Gamepad unterstützen"
};

export function settings(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("Ungültige Kartenkonfiguration.");
  const result = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) {
    if (config[key] === undefined) continue;
    if (typeof config[key] !== "boolean") throw new Error(key + " muss true oder false sein.");
    result[key] = config[key];
  }
  return result;
}

export function registerCard(config) {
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
