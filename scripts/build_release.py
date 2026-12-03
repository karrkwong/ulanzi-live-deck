#!/usr/bin/env python3
"""Validate manifest + assets and build distributable release archives in dist/."""
from __future__ import annotations

import json
import os
import shutil
import zipfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
PLUGIN_NAME = "io.github.karrkwong.livedeck.ulanziPlugin"
PLUGIN_DIR = ROOT_DIR / "plugin" / PLUGIN_NAME
DIST_DIR = ROOT_DIR / "dist"


def validate_manifest() -> dict:
    manifest_path = PLUGIN_DIR / "manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Missing manifest.json at {manifest_path}")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    uuid = manifest.get("UUID", "")
    if len(uuid.split(".")) != 4:
        raise ValueError(f"Plugin UUID must have 4 dot-segments for Ulanzi SDK, got: {uuid!r}")

    required_paths = [
        manifest.get("Icon"),
        manifest.get("CategoryIcon"),
        manifest.get("CodePath"),
    ]

    for action in manifest.get("Actions", []):
        au = action.get("UUID", "")
        if len(au.split(".")) != 5:
            raise ValueError(f"Action UUID must have 5 dot-segments, got: {au!r}")
        required_paths.append(action.get("Icon"))
        required_paths.append(action.get("PropertyInspectorPath"))
        for st in action.get("States", []):
            required_paths.append(st.get("Image"))

    for rel in required_paths:
        if not rel:
            raise ValueError("Empty asset/code path in manifest.json")
        full = PLUGIN_DIR / rel
        if not full.is_file():
            raise FileNotFoundError(f"Manifest references missing file: {full}")
        if full.suffix.lower() == ".gif" and full.stat().st_size >= 250 * 1024:
            raise ValueError(f"GIF exceeds 250KB limit: {full} ({full.stat().st_size} bytes)")

    return manifest


def write_zip_dir(zip_path: Path, src_dir: Path, arc_root: str) -> None:
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(src_dir.rglob("*")):
            if path.is_dir():
                continue
            if path.name == ".DS_Store" or "__pycache__" in path.parts:
                continue
            arcname = f"{arc_root}/{path.relative_to(src_dir).as_posix()}"
            info = zipfile.ZipInfo.from_file(path, arcname)
            # Preserve executable permissions
            mode = os.stat(path).st_mode
            info.external_attr = (mode & 0xFFFF) << 16
            zf.writestr(info, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)


def build() -> None:
    manifest = validate_manifest()
    version = manifest.get("Version", "1.0.0")
    DIST_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Standard standalone .ulanziPlugin archive
    plugin_zip = DIST_DIR / f"{PLUGIN_NAME}.zip"
    write_zip_dir(plugin_zip, PLUGIN_DIR, PLUGIN_NAME)

    # 2. Full end-user release bundle (plugin + installers + docs)
    stage_dir = DIST_DIR / "_stage_release"
    if stage_dir.exists():
        shutil.rmtree(stage_dir)
    stage_dir.mkdir(parents=True)

    shutil.copytree(PLUGIN_DIR, stage_dir / PLUGIN_NAME, ignore=shutil.ignore_patterns(".DS_Store", "__pycache__"))
    mac_installer = stage_dir / "install_macos.command"
    shutil.copy2(ROOT_DIR / "scripts" / "install_macos.command", mac_installer)
    os.chmod(mac_installer, 0o755)
    shutil.copy2(ROOT_DIR / "scripts" / "install_windows.bat", stage_dir / "install_windows.bat")
    shutil.copy2(ROOT_DIR / "README.md", stage_dir / "README.md")
    shutil.copy2(ROOT_DIR / "LICENSE", stage_dir / "LICENSE")
    shutil.copytree(ROOT_DIR / "docs", stage_dir / "docs")

    bundle_name = f"ulanzi-live-deck-v{version}"
    bundle_zip = DIST_DIR / f"{bundle_name}.zip"
    write_zip_dir(bundle_zip, stage_dir, bundle_name)
    shutil.rmtree(stage_dir)

    print(f"Validated manifest v{version} ({len(manifest['Actions'])} actions)")
    print(f"Built {plugin_zip} ({plugin_zip.stat().st_size / 1024:.1f} KB)")
    print(f"Built {bundle_zip} ({bundle_zip.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    build()
