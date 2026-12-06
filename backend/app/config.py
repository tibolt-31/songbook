"""Settings loaded from config.toml (flat keys, sections are cosmetic)."""
from __future__ import annotations

import os
import tomllib
from dataclasses import asdict, dataclass, fields, replace
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = Path(os.environ.get("SCORECAP_CONFIG", ROOT / "config.toml"))
DATA_DIR = Path(os.environ.get("DATA_DIR", ROOT / "data")).resolve()


def parse_time_signature(text: str) -> tuple[int, int] | None:
    """"4/4" -> (4, 4); an empty text means "keep what was recognised"."""
    text = text.strip()
    if not text:
        return None
    try:
        beats, beat_type = (int(part) for part in text.split("/"))
    except ValueError:
        raise ValueError(f"time signature must look like 4/4, got {text!r}") from None
    if not 1 <= beats <= 32 or beat_type not in (1, 2, 4, 8, 16, 32):
        raise ValueError(f"unsupported time signature {text!r}")
    return beats, beat_type


def format_time_signature(sig: tuple[int, int] | None) -> str:
    return f"{sig[0]}/{sig[1]}" if sig else ""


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
    time_signature: str = ""  # "" = as recognised; "4/4", "3/4"... forces it in the recognised score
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
            elif key == "time_signature":
                clean[key] = format_time_signature(parse_time_signature(str(value)))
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
