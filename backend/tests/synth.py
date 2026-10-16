"""Synthetic 'tutorial videos' with known ground truth.

Each frame: dark background, white score panel, piano keyboard with lit keys,
a running timer, a translucent blue cursor that turns the current notes blue,
cross-fades between pages. Systems are identified by an integer id; the same id
always renders identically (so repeats can be detected wherever they appear).
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

W, H, FPS = 1280, 720, 30
PANEL = (40, 30, 1240, 480)  # x0, y0, x1, y1
SYS_X0, SYS_X1 = 90, 1200
BLUE = (215, 110, 20)


@dataclass
class Layout:
    kind: str           # "piano" | "tab"
    slots: list[int]    # y of the first staff line of each slot (frame coords)
    sp: int             # staff spacing


PIANO2 = Layout("piano", [110, 300], 9)
PIANO3 = Layout("piano", [80, 225, 370], 7)
TAB3 = Layout("tab", [85, 220, 355], 11)


def _system(img: np.ndarray, sid: int, lay: Layout, y: int, color_notes) -> list[tuple[int, int, int]]:
    """Draw system `sid` with its first line at y. Returns note boxes (x, y0, y1) for the cursor."""
    rng = np.random.default_rng(1000 + sid)
    sp = lay.sp
    black = (0, 0, 0)
    staves = []
    if lay.kind == "piano":
        staves = [(y, 5), (y + 4 * sp + 5 * sp, 5)]
    else:
        staves = [(y, 6)]
    for top, n in staves:
        for i in range(n):
            cv2.line(img, (SYS_X0, top + i * sp), (SYS_X1, top + i * sp), black, 1)
    top, bottom = staves[0][0], staves[-1][0] + (staves[-1][1] - 1) * sp
    measures = 4
    mx = np.linspace(SYS_X0 + 70, SYS_X1, measures + 1).astype(int)
    for x in [SYS_X0, *mx[1:]]:
        cv2.line(img, (x, top), (x, bottom), black, 2)
    # clef-ish marks identical on every system
    for st, n in staves:
        cv2.putText(img, "TAB" if lay.kind == "tab" else "G", (SYS_X0 + 8, st + (n - 1) * sp - 2),
                    cv2.FONT_HERSHEY_SIMPLEX, sp / 14, black, 2, cv2.LINE_AA)
    boxes = []
    for m in range(measures):
        xs = np.linspace(mx[m] + 25, mx[m + 1] - 25, 4).astype(int)
        for x in xs:
            col = color_notes(x)
            if lay.kind == "piano":
                for st, _ in staves:
                    step = int(rng.integers(-3, 12))
                    ny = st + step * sp // 2
                    cv2.ellipse(img, (int(x), ny), (sp * 2 // 3, sp // 2), -20, 0, 360, col, -1, cv2.LINE_AA)
                    if step < 4:
                        cv2.line(img, (int(x) - sp * 2 // 3 + 1, ny), (int(x) - sp * 2 // 3 + 1, ny + 3 * sp), col, 2)
                    else:
                        cv2.line(img, (int(x) + sp * 2 // 3 - 1, ny), (int(x) + sp * 2 // 3 - 1, ny - 3 * sp), col, 2)
                    for ledger in range(-2, step - 1, -2) if step <= -2 else range(10, step + 1, 2):
                        ly = st + ledger * sp // 2
                        cv2.line(img, (int(x) - sp, ly), (int(x) + sp, ly), col, 1)
            else:
                string = int(rng.integers(0, 6))
                fret = str(int(rng.integers(0, 13)))
                ny = top + string * sp
                cv2.rectangle(img, (int(x) - 7, ny - 6), (int(x) + 7 + 8 * (len(fret) - 1), ny + 6), (255, 255, 255), -1)
                cv2.putText(img, fret, (int(x) - 5, ny + 5), cv2.FONT_HERSHEY_SIMPLEX, 0.45, col, 1, cv2.LINE_AA)
                if rng.random() < 0.3:
                    chord = ["Am", "G", "C", "D7", "Em", "F"][int(rng.integers(0, 6))]
                    cv2.putText(img, chord, (int(x) - 8, top - 14), cv2.FONT_HERSHEY_SIMPLEX, 0.5, col, 1, cv2.LINE_AA)
            boxes.append((int(x), top - 2 * sp, bottom + 2 * sp))
    return boxes


def render_page(sids: list[int], lay: Layout, cursor_x: int | None = None, cursor_slot: int = 0) -> np.ndarray:
    img = np.full((H, W, 3), 45, np.uint8)
    cv2.rectangle(img, PANEL[:2], (PANEL[2] - 1, PANEL[3] - 1), (255, 255, 255), -1)
    for slot, sid in enumerate(sids):
        if sid is None:
            continue
        active = slot == cursor_slot and cursor_x is not None
        _system(img, sid, lay, lay.slots[slot],
                lambda x: BLUE if active and abs(x - cursor_x) < 22 else (0, 0, 0))
    if cursor_x is not None and sids[cursor_slot] is not None:
        y = lay.slots[cursor_slot]
        y0, y1 = y - 3 * lay.sp, y + (13 if lay.kind == "piano" else 5) * lay.sp + 3 * lay.sp
        roi = img[y0:y1, cursor_x - 18:cursor_x + 18]
        overlay = np.empty_like(roi)
        overlay[:] = (255, 200, 120)
        img[y0:y1, cursor_x - 18:cursor_x + 18] = cv2.addWeighted(roi, 0.65, overlay, 0.35, 0)
    return img


def _keyboard(img: np.ndarray, t: float) -> None:
    y0, y1 = 520, 700
    n = 52
    kw = W / n
    lit = set(np.random.default_rng(int(t * 4)).integers(0, n, 4).tolist())
    for i in range(n):
        x0, x1 = int(i * kw), int((i + 1) * kw)
        cv2.rectangle(img, (x0, y0), (x1 - 1, y1), (0, 150, 255) if i in lit else (250, 250, 250), -1)
        cv2.rectangle(img, (x0, y0), (x1 - 1, y1), (30, 30, 30), 1)
    for i in range(n - 1):
        if i % 7 in (2, 6):
            continue
        xc = int((i + 1) * kw)
        cv2.rectangle(img, (xc - 7, y0), (xc + 7, y0 + 110), (20, 20, 20), -1)


def _decorate(img: np.ndarray, t: float) -> np.ndarray:
    _keyboard(img, t)
    cv2.putText(img, f"{int(t) // 60}:{int(t) % 60:02d}", (1140, 510), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (230, 230, 230), 2)
    return img


@dataclass
class Segment:
    sids: list            # system ids per slot (None = empty slot)
    duration: float       # seconds the page is shown (fade time included)


def make_video(path: Path, lay: Layout, segments: list[Segment], intro: float = 2.0, fade: float = 0.5) -> None:
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), FPS, (W, H))
    t, frame_no = 0.0, 0
    for i in range(int(intro * FPS)):
        img = np.full((H, W, 3), 20, np.uint8)
        cv2.putText(img, "Piano tutorial", (420, 330), cv2.FONT_HERSHEY_SIMPLEX, 1.6, (240, 240, 240), 3)
        writer.write(_decorate(img, frame_no / FPS))
        frame_no += 1
    prev = None
    for seg in segments:
        n = int(seg.duration * FPS)
        filled = [k for k, s in enumerate(seg.sids) if s is not None]
        for i in range(n):
            tt = i / n
            slot = filled[min(len(filled) - 1, int(tt * len(filled)))]
            local = (tt * len(filled)) % 1.0
            cx = int(SYS_X0 + 100 + local * (SYS_X1 - SYS_X0 - 130))
            page = render_page(seg.sids, lay, cx, slot)
            if prev is not None and i < fade * FPS:
                a = i / (fade * FPS)
                page = cv2.addWeighted(prev, 1 - a, page, a, 0)
            writer.write(_decorate(page, frame_no / FPS))
            frame_no += 1
        prev = render_page(seg.sids, lay, None)
    writer.release()


def reference_system(sid: int, lay: Layout) -> np.ndarray:
    """Clean BGR rendering of a single system (slot 0, no cursor) - for identifying outputs."""
    return render_page([sid] + [None] * (len(lay.slots) - 1), lay)


# ---------------------------------------------------------------- scenarios
SCENARIOS = {
    # piano, 2 systems per page: short page, full-page repeat, partial repeat
    "piano_pages": (PIANO2, [
        Segment([1, 2], 6), Segment([3, 4], 1.6), Segment([5, 6], 6),
        Segment([1, 2], 4), Segment([7, 1], 4),
    ], [1, 2, 3, 4, 5, 6, 7]),
    # piano, 3 slots, one line replaced at a time
    "piano_lines": (PIANO3, [
        Segment([1, 2, 3], 4), Segment([4, 2, 3], 3), Segment([4, 5, 3], 3), Segment([4, 5, 6], 3),
        Segment([7, None, None], 3),
    ], [1, 2, 3, 4, 5, 6, 7]),
    # guitar tab, 3 single-staff systems per page
    "guitar_tab": (TAB3, [
        Segment([1, 2, 3], 6), Segment([4, 5, 6], 1.5), Segment([7, 8, 9], 6), Segment([1, 2, 3], 3),
        Segment([10, 11, None], 4),
    ], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
}


if __name__ == "__main__":
    import sys
    out = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    out.mkdir(parents=True, exist_ok=True)
    for name, (lay, segs, _) in SCENARIOS.items():
        make_video(out / f"{name}.mp4", lay, segs)
        print("wrote", out / f"{name}.mp4")
