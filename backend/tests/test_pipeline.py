from pathlib import Path

import numpy as np
import pytest

from app import ink, pipeline, video
from app.config import load_settings
from tests import synth


@pytest.fixture(scope="session")
def videos(tmp_path_factory) -> Path:
    out = tmp_path_factory.mktemp("videos")
    for name, (lay, segs, _) in synth.SCENARIOS.items():
        synth.make_video(out / f"{name}.mp4", lay, segs)
    return out


def _identify(clean: np.ndarray, roi, lay, candidates) -> tuple[int, float, float]:
    """Best-matching ground-truth system id for an extracted clean image."""
    s = load_settings()
    sig = pipeline._signature(clean == 0)
    x, y, w, h = roi
    scores = {}
    for sid in candidates:
        ref = synth.reference_system(sid, lay)[y:y + h, x:x + w]
        mask = ink.ink_mask(ref, s, s.clean_gray_max)
        y0, y1 = ink.system_bands(mask, s)[0]
        scores[sid] = pipeline._overlap(sig.norm, pipeline._signature(mask[y0:y1]).norm)
    ranked = sorted(scores, key=scores.get, reverse=True)
    return ranked[0], scores[ranked[0]], scores[ranked[1]] if len(ranked) > 1 else 0.0


@pytest.mark.parametrize("name", list(synth.SCENARIOS))
def test_every_system_exactly_once(name, videos, tmp_path):
    lay, _, expected = synth.SCENARIOS[name]
    path = videos / f"{name}.mp4"
    s = load_settings().with_overrides({"debug": True})

    info = video.probe(path)
    frames = [video.frame_at(path, info.duration * f) for f in (0.15, 0.3, 0.45, 0.6, 0.75, 0.9)]
    roi = ink.guess_roi(frames, s)
    assert roi is not None
    x, y, w, h = roi
    assert y + h <= 520, f"auto ROI {roi} includes the keyboard"
    assert y >= synth.PANEL[1] - 2 and x >= synth.PANEL[0] - 2

    systems = pipeline.extract(path, roi, s, tmp_path / "debug")
    ids = []
    for sys_ in systems:
        sid, best, second = _identify(sys_.clean, roi, lay, sorted(set(expected)))
        assert best > 0.8 and best - second > 0.15, f"ambiguous match for output #{sys_.index}: {best:.2f}/{second:.2f}"
        ids.append(sid)
    assert ids == expected, f"debug output in {tmp_path / 'debug'}"


def test_roi_overlapping_dark_border(videos, tmp_path):
    """A user-drawn box that spills past the paper must not print a black bar or merge lines."""
    lay, _, expected = synth.SCENARIOS["piano_pages"]
    x0, y0, x1, y1 = synth.PANEL
    roi = (x0 - 9, y0 - 9, x1 - x0 + 18, y1 - y0 + 18)  # 9px of dark background on every side
    systems = pipeline.extract(videos / "piano_pages.mp4", roi, load_settings(), tmp_path)
    assert len(systems) == len(expected)
    for s in systems:
        edge = s.clean[:, :12] == 0
        assert edge.mean(axis=0).max() < 0.5, "dark border column leaked into the output"
