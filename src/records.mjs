// Fallback für Browser mit gesperrtem Speicher. Keine HA-Zugangsdaten speichern.
const sessionBest = new Map();
export class Records {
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
