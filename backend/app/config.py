"""Settings loaded from config.toml (flat keys, sections are cosmetic)."""
from __future__ import annotations

import os
import tomllib
from dataclasses import asdict, dataclass, fields, replace
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = Path(os.environ.get("SCORECAP_CONFIG", ROOT / "config.toml"))
DATA_DIR = Path(os.environ.get("DATA_DIR", ROOT / "data")).resolve()


@dataclass(frozen=True)
class Settings:
    sample_fps: float = 3.0
    compare_width: int = 480
    ink_gray_max: int = 110
    ink_sat_max: int = 60
    ink_dark_chroma_max: int = 28
    clean_gray_max: int = 165
    min_ink_fraction: float = 0.003
    max_ink_fraction: float = 0.35
    change_threshold: float = 0.15
    stable_threshold: float = 0.03
    stable_duration: float = 1.0
    phash_max_distance: int = 8
    dup_overlap_min: float = 0.85
    require_staff: bool = True
    staff_line_min_width: float = 0.25
    clean_output: bool = True
    clean_vote: float = 0.3
    max_video_height: int = 1080
    omr_auto: bool = True
    preview_fraction: float = 0.10
    debug: bool = False
    debug_save_all_frames: bool = False

    def with_overrides(self, overrides: dict | None) -> "Settings":
        """Return a copy with known keys overridden, coerced to the field's type."""
        if not overrides:
            return self
        types = {f.name: type(getattr(self, f.name)) for f in fields(self)}
        clean = {}
        for key, value in overrides.items():
            if key not in types or value is None or value == "":
                continue
            typ = types[key]
            if typ is bool:
                clean[key] = value if isinstance(value, bool) else str(value).lower() in ("1", "true", "yes", "on")
            else:
                clean[key] = typ(value)
        return replace(self, **clean)

    def as_dict(self) -> dict:
        return asdict(self)


def load_settings(path: Path = CONFIG_PATH) -> Settings:
    if not path.exists():
        return Settings()
    with open(path, "rb") as fh:
        raw = tomllib.load(fh)
    flat: dict = {}
    for key, value in raw.items():
        if isinstance(value, dict):
            flat.update(value)
        else:
            flat[key] = value
    unknown = set(flat) - {f.name for f in fields(Settings)}
    if unknown:
        raise ValueError(f"Unknown keys in {path}: {sorted(unknown)}")
    return Settings().with_overrides(flat)
