"""Image analysis: ink masks, change ratios, staff detection, system splitting, ROI guess."""
from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np

from .config import Settings

_DILATE = np.ones((3, 3), np.uint8)
_SOLID = np.ones((21, 21), np.uint8)


# --------------------------------------------------------------------------- masks

def ink_mask(bgr: np.ndarray, s: Settings, gray_max: int | None = None) -> np.ndarray:
    """Dark, colourless pixels = printed notation. Coloured cursor/highlights are dropped."""
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    sat = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)[..., 1]
    chroma = bgr.max(axis=2).astype(np.int16) - bgr.min(axis=2)
    colourless = (sat < s.ink_sat_max) | (chroma < s.ink_dark_chroma_max)
    mask = (gray < (gray_max if gray_max is not None else s.ink_gray_max)) & colourless
    # Notation is thin strokes; solid dark blocks are backgrounds/borders (a dark frame
    # around the paper, a video of hands...). Drop them so they don't count as ink.
    m8 = mask.astype(np.uint8)
    solid = cv2.morphologyEx(m8, cv2.MORPH_OPEN, _SOLID)
    return (m8 & ~solid).astype(bool) if solid.any() else mask


def colour_mask(bgr: np.ndarray, s: Settings) -> np.ndarray:
    """Clearly coloured pixels: cursor, highlighted notes, and anything they tint."""
    sat = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)[..., 1]
    chroma = bgr.max(axis=2).astype(np.int16) - bgr.min(axis=2)
    return (sat >= s.ink_sat_max) & (chroma >= s.ink_dark_chroma_max)


def downscale_mask(mask: np.ndarray, width: int, threshold: int = 48) -> np.ndarray:
    h, w = mask.shape
    if w <= width:
        return mask.copy()
    size = (width, max(1, round(h * width / w)))
    small = cv2.resize(mask.astype(np.uint8) * 255, size, interpolation=cv2.INTER_AREA)
    return small >= threshold  # 48: keep thin lines that INTER_AREA greys out


def change_ratio(a: np.ndarray, b: np.ndarray, ignore: np.ndarray | None = None) -> float:
    """Changed ink / union ink, tolerant to 1px jitter from compression.

    `ignore` masks out regions (e.g. under the coloured cursor) from the comparison."""
    if ignore is not None:
        a, b = a & ~ignore, b & ~ignore
    union = np.count_nonzero(a | b)
    if union == 0:
        return 0.0
    da = cv2.dilate(a.astype(np.uint8), _DILATE).astype(bool)
    db = cv2.dilate(b.astype(np.uint8), _DILATE).astype(bool)
    changed = np.count_nonzero(a & ~db) + np.count_nonzero(b & ~da)
    return min(1.0, changed / union)


def symbols_only(mask: np.ndarray, bridge: np.ndarray | None = None) -> np.ndarray:
    """Remove long horizontal lines (staff lines), which are identical in every system and
    would otherwise make different systems look alike to hashing/overlap.

    `bridge` (e.g. the coloured cursor) is treated as ink while finding lines, so a staff
    line interrupted by the cursor is still recognised as one long line."""
    w = mask.shape[1]
    m = mask.astype(np.uint8)
    src = (mask | bridge).astype(np.uint8) if bridge is not None else m
    lines = cv2.morphologyEx(src, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (max(15, w // 30), 1)))
    return (m & ~lines.astype(bool)).astype(bool)


def strip_borders(mask: np.ndarray) -> np.ndarray:
    """Clear columns inked over (almost) the full height, plus their neighbours.

    Those are frame/panel borders caught inside the ROI, never notation (barlines stop
    between systems): left in, they glue every system together and print as black bars."""
    border = mask.mean(axis=0) > 0.8
    if not border.any():
        return mask
    border = np.convolve(border, np.ones(3), mode="same") > 0
    return mask & ~border[None, :]


def sharpness(bgr: np.ndarray) -> float:
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    return float(cv2.Laplacian(gray, cv2.CV_64F).var())


# --------------------------------------------------------------------------- staves

@dataclass
class Staff:
    top: float
    bottom: float
    n_lines: int
    spacing: float


def _staff_line_rows(mask: np.ndarray, min_width: float) -> list[float]:
    h, w = mask.shape
    k = max(8, w // 25)
    horiz = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_OPEN,
                             cv2.getStructuringElement(cv2.MORPH_RECT, (k, 1)))
    sums = horiz.sum(axis=1)
    rows = sums >= min_width * w
    max_thick = max(4, int(h * 0.015))
    centres, y = [], 0
    while y < h:
        if rows[y]:
            start = y
            while y < h and rows[y]:
                y += 1
            # A beam lying on a staff line makes the run thicker. The staff line spans the whole
            # staff, a beam only a few notes: keep the rows nearly as long as the longest one.
            run = sums[start:y]
            keep = np.nonzero(run >= 0.8 * run.max())[0]
            top, bottom = start + int(keep[0]), start + int(keep[-1])
            if bottom - top + 1 <= max_thick:
                centres.append((top + bottom) / 2)
        else:
            y += 1
    return centres


def detect_staves(mask: np.ndarray, min_width: float = 0.25) -> list[Staff]:
    """Groups of 4-7 evenly spaced long horizontal lines (5 = staff, 6 = guitar tab)."""
    h = mask.shape[0]
    lines = _staff_line_rows(mask, min_width)
    max_sp = max(6.0, 0.12 * h)
    staves: list[Staff] = []

    def flush(run: list[float]) -> None:
        if len(run) >= 4:
            sp = (run[-1] - run[0]) / (len(run) - 1)
            staves.append(Staff(run[0], run[-1], len(run), sp))

    run: list[float] = []
    for c in lines:
        if not run:
            run = [c]
            continue
        gap = c - run[-1]
        if len(run) == 1:
            run = [run[0], c] if 3 <= gap <= max_sp else [c]
            continue
        sp = (run[-1] - run[0]) / (len(run) - 1)
        if abs(gap - sp) <= 0.3 * sp and len(run) < 7:
            run.append(c)
        else:
            flush(run)
            run = [run[-1], c] if (3 <= gap <= max_sp and len(run) < 4) else [c]
    flush(run)
    return staves


def group_systems(mask: np.ndarray, staves: list[Staff]) -> list[tuple[float, float, float]]:
    """Staves joined by a vertical line (system barline / barlines) form one system.

    Returns (top, bottom, spacing) per system."""
    if not staves:
        return []
    closed = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_CLOSE,
                              cv2.getStructuringElement(cv2.MORPH_RECT, (1, 5))).astype(bool)
    systems = [[staves[0]]]
    for prev, cur in zip(staves, staves[1:]):
        y0, y1 = int(round(prev.bottom)), int(round(cur.top))
        connected = y1 > y0 and bool(np.all(closed[y0:y1 + 1, :], axis=0).any())
        if connected:
            systems[-1].append(cur)
        else:
            systems.append([cur])
    return [(g[0].top, g[-1].bottom, float(np.median([s.spacing for s in g]))) for g in systems]


def _quiet_row(proj: np.ndarray, lo: int, hi: int, tol: float) -> int:
    """Centre of the longest run of near-minimum rows in proj[lo:hi]."""
    if hi <= lo:
        return lo
    seg = proj[lo:hi]
    ok = seg <= seg.min() + tol
    best_len, best_mid, start = 0, (lo + hi) // 2, None
    for i, flag in enumerate(np.append(ok, False)):
        if flag and start is None:
            start = i
        elif not flag and start is not None:
            if i - start > best_len:
                best_len, best_mid = i - start, lo + (start + i - 1) // 2
            start = None
    return best_mid


def system_bands(mask: np.ndarray, s: Settings) -> list[tuple[int, int]]:
    """Vertical (y0, y1) crop bands, one per system, covering notes above/below the staves."""
    h, w = mask.shape
    mask = strip_borders(mask)
    systems = group_systems(mask, detect_staves(mask, s.staff_line_min_width))
    if not systems:
        return [] if s.require_staff else _projection_bands(mask)
    proj = mask.sum(axis=1).astype(np.float64)
    tol = max(1.0, 0.002 * w)
    cuts = [_quiet_row(proj, int(a[1]) + 1, int(b[0]), tol) for a, b in zip(systems, systems[1:])]
    bands = []
    for i, (top, bottom, sp) in enumerate(systems):
        margin = 6 * sp
        y0 = cuts[i - 1] if i > 0 else max(0, int(top - margin))
        y1 = cuts[i] if i < len(cuts) else min(h, int(bottom + margin) + 1)
        if i > 0:
            y0 = max(y0, int(top - margin))
        if i < len(cuts):
            y1 = min(y1, int(bottom + margin) + 1)
        bands.append(_trim_band(proj, y0, y1, tol, int(top), int(bottom)))
    return bands


def _trim_band(proj: np.ndarray, y0: int, y1: int, tol: float, keep0: int, keep1: int) -> tuple[int, int]:
    """Shrink band to rows with ink (never past the staves), plus a small pad."""
    ink_rows = np.nonzero(proj[y0:y1] > tol)[0]
    if len(ink_rows):
        a, b = y0 + int(ink_rows[0]), y0 + int(ink_rows[-1]) + 1
        y0, y1 = max(y0, min(a, keep0) - 4), min(y1, max(b, keep1 + 1) + 4)
    return y0, y1


def _projection_bands(mask: np.ndarray) -> list[tuple[int, int]]:
    """Fallback without staff detection: split on empty horizontal gaps."""
    h, w = mask.shape
    empty = mask.sum(axis=1) <= max(1, 0.002 * w)
    min_gap, min_seg = max(4, int(0.02 * h)), max(10, int(0.05 * h))
    bands, y = [], 0
    while y < h:
        if empty[y]:
            y += 1
            continue
        start = y
        gap = 0
        while y < h and gap < min_gap:
            gap = gap + 1 if empty[y] else 0
            y += 1
        end = y - gap
        if bands and (end - start < min_seg or bands[-1][1] - bands[-1][0] < min_seg):
            bands[-1] = (bands[-1][0], end)
        else:
            bands.append((start, end))
    return bands


# --------------------------------------------------------------------------- ROI guess

def guess_roi(frames: list[np.ndarray], s: Settings) -> tuple[int, int, int, int] | None:
    """Box around the white 'paper' area holding staves, combined over several frames."""
    boxes = []
    for frame in frames:
        h, w = frame.shape[:2]
        mask = ink_mask(frame, s)
        staves = detect_staves(mask, 0.15)
        if not staves:
            continue
        sp = float(np.median([st.spacing for st in staves]))
        top, bottom = min(st.top for st in staves), max(st.bottom for st in staves)
        cols = np.nonzero(cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_OPEN,
                                           cv2.getStructuringElement(cv2.MORPH_RECT, (max(8, w // 25), 1)))
                          [int(top):int(bottom) + 1].any(axis=0))[0]
        x0, x1 = int(cols[0]), int(cols[-1])
        # generous staff-based box
        sx0, sx1 = max(0, x0 - int(4 * sp)), min(w, x1 + int(2 * sp))
        sy0, sy1 = max(0, int(top - 7 * sp)), min(h, int(bottom + 7 * sp))
        # paper = connected bright region around the staves
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        sat = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)[..., 1]
        bright = ((gray > 170) & (sat < 60)).astype(np.uint8)
        k = max(3, int(3 * sp)) | 1
        bright = cv2.morphologyEx(bright, cv2.MORPH_CLOSE, np.ones((k, k), np.uint8))
        n, labels, stats, _ = cv2.connectedComponentsWithStats(bright, 8)
        cy, cx = int((top + bottom) / 2), int((x0 + x1) / 2)
        lab = labels[cy, cx]
        if lab > 0:
            px, py, pw, ph = stats[lab, :4]
            bx0, by0 = max(sx0, px), max(sy0, py)
            bx1, by1 = min(sx1, px + pw), min(sy1, py + ph)
        else:
            bx0, by0, bx1, by1 = sx0, sy0, sx1, sy1
        boxes.append((bx0, by0, bx1, by1))
    if not boxes:
        return None
    arr = np.array(boxes)
    x0, y0 = int(arr[:, 0].min()), int(arr[:, 1].min())
    x1, y1 = int(arr[:, 2].max()), int(arr[:, 3].max())
    return x0, y0, x1 - x0, y1 - y0
