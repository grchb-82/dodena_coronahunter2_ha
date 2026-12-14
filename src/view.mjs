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

export function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
}

export function view(version, images) {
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
