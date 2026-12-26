"""Comprueba los addons y crea en `dist` un .mcaddon de cada uno, otro con todos y las notas de la versión."""

import json
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "dist"


def packs_of(addon):
    return sorted(manifest.parent for manifest in addon.glob("*/manifest.json"))


def write_mcaddon(name, packs):
    with zipfile.ZipFile(DIST / f"{name}.mcaddon", "w", zipfile.ZIP_DEFLATED) as archive:
        for pack in packs:
            for file in sorted(pack.rglob("*")):
                if file.is_file():
                    archive.write(file, Path(pack.name) / file.relative_to(pack))


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()


def changes():
    tags = git("tag", "--list", "v*", "--sort=-creatordate").splitlines()
    commits = f"{tags[0]}..HEAD" if tags else "HEAD"
    return git("log", "--no-merges", "--format=- %s", commits)


def main():
    for file in ROOT.glob("*/*_[br]p/**/*.json"):
        try:
            json.loads(file.read_text(encoding="utf-8"))
        except ValueError as error:
            sys.exit(f"{file.relative_to(ROOT)}: {error}")

    DIST.mkdir(exist_ok=True)
    addons = sorted({manifest.parents[1] for manifest in ROOT.glob("*/*/manifest.json")})
    rows = []
    for addon in addons:
        packs = packs_of(addon)
        write_mcaddon(addon.name, packs)
        header = json.loads((packs[0] / "manifest.json").read_text(encoding="utf-8"))["header"]
        rows.append(f"| {header['name']} | {'.'.join(map(str, header['version']))} | `{addon.name}.mcaddon` |")
    write_mcaddon("todos-los-addons", [pack for addon in addons for pack in packs_of(addon)])

    notes = [
        "## Cambios",
        changes(),
        "",
        "## Addons",
        "| Addon | Versión | Archivo |",
        "| --- | --- | --- |",
        *rows,
        "| Todos juntos | | `todos-los-addons.mcaddon` |",
    ]
    (DIST / "notas.md").write_text("\n".join(notes) + "\n", encoding="utf-8")


main()
