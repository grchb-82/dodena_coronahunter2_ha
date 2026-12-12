// Erst eine Nutzereingabe aktiviert Web Audio. Kurze Signale und Schleifen
// werden bei Bedarf dekodiert und nur für die Lebenszeit dieser Karte gehalten.
const LEVELS = { shot: 0.30, start: 0.4, hit: 0.7, swoosh: 0.7, music: 0.55, sparks: 0.5 };

export class AudioBank {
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
