"""Build an offline Codex marketplace containing only the plugin's runtime files."""
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "plugins/tech-design-skills"
OUTPUT = ROOT / "dist/tech-design-skills.zip"


def build():
    files = [ROOT / ".agents/plugins/marketplace.json", PLUGIN / ".codex-plugin/plugin.json"]
    for subdir in ("skills", "shared"):
        for path in sorted((PLUGIN / subdir).rglob("*")):
            if path.is_symlink():
                raise ValueError(f"External dependency in plugin: {path}")
            if path.is_file() and path.suffix in {".md", ".yaml", ".mjs"}:
                files.append(path)
    OUTPUT.parent.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=OUTPUT.parent) as tmp:
        archive = Path(tmp) / OUTPUT.name
        with ZipFile(archive, "w") as package:
            for path in files:
                info = ZipInfo("tech-design-skills/" + path.relative_to(ROOT).as_posix())
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                package.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
        archive.replace(OUTPUT)
    print(f"{OUTPUT.name} ({len(files)} files)")


if __name__ == "__main__":
    build()
