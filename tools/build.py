"""Bündelt die ES-Module und lokalen Medien ohne externe Build-Abhängigkeiten."""
import argparse
import base64
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
META = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
MODULES = ("geometry", "game", "records", "leaderboard", "audio", "display", "view", "controls", "card")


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


def build(offline):
    version = META["version"]
    target = ROOT / "dist" / (META["name"] + ".js")
    target.parent.mkdir(exist_ok=True)
    data = {"css": (SRC / "card.css").read_text(encoding="utf-8"), "version": version,
            "images": assets("*.png"), "sounds": assets("*.mp3")}
    assert target.name == json.loads((ROOT / "hacs.json").read_text(encoding="utf-8"))["filename"]
    body = "".join(read_module(name) for name in MODULES)
    bundle = (f'/*! DODENA CoronaHunter v{version} | Port von CoronaHunter 2 */\n'
              '(() => {\n"use strict";\n' + body + '\nregisterCard(' +
              json.dumps(data, ensure_ascii=False, indent=2) + ');\n})();\n')
    target.write_bytes(bundle.encode("utf-8"))
    print(f"{target.name}  {len(data['images'])} PNG  {len(data['sounds'])} MP3")
    if offline:
        template = (ROOT / "tools" / "standalone.html").read_text(encoding="utf-8")
        if "</script" in bundle.lower():
            raise ValueError("Unerwartetes Skriptende")
        offline.write_bytes(template.replace("/* BUNDLE */", bundle).encode("utf-8"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--offline", type=Path, help="Zusätzliche, eigenständige HTML-Datei")
    build(parser.parse_args().offline)
