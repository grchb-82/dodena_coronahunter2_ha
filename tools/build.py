"""Bündelt die ES-Module und lokalen Medien ohne externe Build-Abhängigkeiten."""
import base64
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
META = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
MODULES = ("geometry", "game", "records", "access", "leaderboard", "audio", "display", "view", "controls", "card")


def read_module(name):
    # Die lokalen Module verwenden ausschließlich einzeilige benannte Importe.
    text = (SRC / (name + ".mjs")).read_text(encoding="utf-8")
    text = re.sub(r'^import \{[^\n]+\} from "\./[\w-]+\.mjs";\n', "", text, flags=re.M)
    text = re.sub(r"^export (?=(class|function|const) )", "", text, flags=re.M)
    if re.search(r"^(import|export)\b", text, flags=re.M):
        raise ValueError(f"Unbekannter Import oder Export in {name}")
    return f"\n// ----- {name}.mjs -----\n{text.strip()}\n"


def assets(pattern):
    encoded = {}
    for file in sorted((ROOT / "assets").rglob(pattern)):
        if file.stem in encoded:
            raise ValueError(f"Doppelter Dateiname: {file.name}")
        encoded[file.stem] = base64.b64encode(file.read_bytes()).decode("ascii")
    return encoded


def build():
    version = META["version"]
    target = ROOT / "dist" / (META["name"] + ".js")
    target.parent.mkdir(exist_ok=True)
    component = ROOT / "custom_components" / "dodena_coronahunter"
    frontend = component / "frontend"
    frontend.mkdir(exist_ok=True)
    assert version == json.loads((component / "manifest.json").read_text(encoding="utf-8"))["version"]
    images = assets("*.png")
    sounds = assets("*.mp3")
    # Nur die kleinen Symbole der Kartenoberfläche gehören ins öffentliche Modul.
    icons = {name: data for name, data in images.items() if name.startswith("pup_ammo")}
    icons["brand"] = base64.b64encode((component / "brand/icon.png").read_bytes()).decode("ascii")
    data = {"css": (SRC / "card.css").read_text(encoding="utf-8"), "version": version, "images": icons}
    media = json.dumps({"images": images, "sounds": sounds}, separators=(",", ":"))
    (frontend / "media.json").write_bytes(media.encode("utf-8"))
    body = "".join(read_module(name) for name in MODULES)
    bundle = (f'/*! DODENA CoronaHunter 2 v{version} | Home Assistant */\n'
              '(() => {\n"use strict";\n' + body + '\nregisterCard(' +
              json.dumps(data, ensure_ascii=False, indent=2) + ');\n})();\n')
    target.write_bytes(bundle.encode("utf-8"))
    (frontend / target.name).write_bytes(bundle.encode("utf-8"))
    print(f"{target.name}  {len(images)} PNG  {len(sounds)} MP3")


if __name__ == "__main__":
    build()
