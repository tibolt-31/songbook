"""Turn a score video into an ordered list of unique systems (lines of music).

Overview (see README for the reasoning):
  frame -> crop to ROI -> ink mask (dark + colourless) -> small mask
  * a "window" is a run of consecutive frames whose small masks stay within
    stable_threshold of the window's first frame;
  * once a window has lasted stable_duration it is evaluated once: if it differs
    from the current page by > change_threshold (globally or inside any system
    band) it becomes the new page, otherwise it is "same" and its frames are
    merged into the current page;
  * when a page is closed, ink votes over all its frames give a cursor-free
    clean image, which is split into systems; each system is checked against ALL
    previously kept systems (tiled pHash + shift-tolerant ink overlap).
"""
from __future__ import annotations

import csv
import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import cv2
import imagehash
import numpy as np
from PIL import Image

from . import ink
from .config import Settings
from .video import iter_frames

Roi = tuple[int, int, int, int]  # x, y, w, h in full-frame pixels

HASH_TILES = 6


@dataclass
class ExtractedSystem:
    index: int
    t: float
    page: int
    clean: np.ndarray  # uint8 gray, 0 = ink, 255 = paper
    color: np.ndarray  # BGR crop of the sharpest frame


@dataclass
class _Window:
    anchor: np.ndarray
    anchor_colour: np.ndarray
    t0: float
    t1: float
    shape: tuple[int, int]
    best_sharp: float = -1.0
    best_frame: np.ndarray | None = None
    best_t: float = 0.0
    votes: np.ndarray | None = None
    count: int = 0
    eval_sym: np.ndarray | None = None  # cursor-free symbols (no staff lines) at evaluation time
    status: str = "open"  # open | page | same | rejected
    reason: str = ""

    def add(self, t: float, crop: np.ndarray, clean_ink: np.ndarray) -> None:
        self.t1 = t
        if self.votes is None:
            self.votes = np.zeros(self.shape, np.uint16)
        self.votes += clean_ink
        self.count += 1
        sharp = ink.sharpness(crop)
        if sharp > self.best_sharp:
            self.best_sharp, self.best_frame, self.best_t = sharp, crop.copy(), t

    def clean_mask(self, vote: float) -> np.ndarray:
        return self.votes >= max(1, math.ceil(vote * self.count))


@dataclass
class _Signature:
    hashes: list
    norm: np.ndarray


def _signature(mask: np.ndarray) -> _Signature:
    # Staff lines removed; kept at native resolution: every system comes from the same ROI,
    # and a one-step pitch difference is only ~half a staff space, so no downscaling.
    mask = ink.symbols_only(mask)
    w = mask.shape[1]
    img = np.where(mask, 0, 255).astype(np.uint8)
    edges = np.linspace(0, w, HASH_TILES + 1).astype(int)
    hashes = [imagehash.phash(Image.fromarray(img[:, a:b])) for a, b in zip(edges, edges[1:])]
    return _Signature(hashes, mask)


def _overlap(a: np.ndarray, b: np.ndarray) -> float:
    """Fraction of ink present in the other image (after vertical alignment, 1px tolerance)."""
    if a.shape[1] != b.shape[1]:
        b = cv2.resize(b.astype(np.uint8), (a.shape[1], max(1, round(b.shape[0] * a.shape[1] / b.shape[1]))),
                       interpolation=cv2.INTER_NEAREST).astype(bool)
    ha, hb = a.shape[0], b.shape[0]
    if abs(ha - hb) > 0.35 * max(ha, hb):
        return 0.0
    pa, pb = a.sum(1).astype(float), b.sum(1).astype(float)
    lag = int(np.argmax(np.correlate(pa - pa.mean(), pb - pb.mean(), "full"))) - (hb - 1)
    oa = max(0, -lag)
    ob = oa + lag
    height = max(oa + ha, ob + hb)
    A = np.zeros((height, a.shape[1]), np.uint8)
    B = np.zeros_like(A)
    A[oa:oa + ha] = a
    B[ob:ob + hb] = b
    k = np.ones((3, 3), np.uint8)
    dA, dB = cv2.dilate(A, k), cv2.dilate(B, k)
    na, nb = np.count_nonzero(A), np.count_nonzero(B)
    if na == 0 or nb == 0:
        return 1.0 if na == nb else 0.0
    return min(np.count_nonzero(A & dB) / na, np.count_nonzero(B & dA) / nb)


class _Debug:
    def __init__(self, folder: Path, save_all: bool):
        self.dir = folder
        self.dir.mkdir(parents=True, exist_ok=True)
        self.save_all = save_all
        self._fh = open(folder / "frames.csv", "w", newline="", encoding="utf-8")
        self.csv = csv.writer(self._fh)
        self.csv.writerow(["t", "ink_fraction", "diff_vs_prev", "event"])
        self._dec = open(folder / "decisions.csv", "w", newline="", encoding="utf-8")
        self.dec = csv.writer(self._dec)
        self.dec.writerow(["kind", "t", "file", "decision", "reason"])

    def frame(self, t: float, frac: float, diff: float | None, event: str, crop: np.ndarray) -> None:
        self.csv.writerow([f"{t:.2f}", f"{frac:.4f}", "" if diff is None else f"{diff:.4f}", event])
        if self.save_all:
            cv2.imwrite(str(self.dir / f"frame_t{t:08.2f}.jpg"), crop)

    def candidate(self, win: _Window, decision: str, reason: str, bands: list[tuple[int, int]]) -> None:
        img = win.best_frame.copy()
        for y0, y1 in bands:
            cv2.rectangle(img, (1, y0), (img.shape[1] - 2, y1 - 1), (0, 0, 255), 2)
        name = f"cand_t{win.t0:08.2f}_{decision}.jpg"
        cv2.imwrite(str(self.dir / name), img)
        self.dec.writerow(["candidate", f"{win.t0:.2f}", name, decision, reason])

    def system(self, t: float, n: int, clean: np.ndarray, decision: str, reason: str) -> None:
        name = f"sys_t{t:08.2f}_{n:02d}_{decision}.png"
        cv2.imwrite(str(self.dir / name), clean)
        self.dec.writerow(["system", f"{t:.2f}", name, decision, reason])

    def close(self) -> None:
        self._fh.close()
        self._dec.close()


class Extractor:
    def __init__(self, settings: Settings, roi: Roi, debug_dir: Path | None = None):
        self.s = settings
        self.roi = roi
        self.debug = _Debug(debug_dir, settings.debug_save_all_frames) if (settings.debug and debug_dir) else None
        self.win: _Window | None = None
        self.page: _Window | None = None
        self.page_no = 0
        self.systems: list[ExtractedSystem] = []
        self._sigs: list[_Signature] = []
        self._page_bands: list[tuple[int, int]] = []
        self._prev: tuple[np.ndarray, np.ndarray] | None = None

    # ------------------------------------------------------------------ feeding
    def feed(self, t: float, frame: np.ndarray) -> None:
        x, y, w, h = self.roi
        crop = frame[y:y + h, x:x + w]
        mask = ink.ink_mask(crop, self.s)
        frac = float(mask.mean())
        if not (self.s.min_ink_fraction <= frac <= self.s.max_ink_fraction):
            self._close_window()
            self._prev = None
            self._log(t, frac, None, "no-score", crop)
            return
        # Staff lines are identical on every page and dominate the ink, which would hide a
        # single replaced line; compare the symbols (notes, digits, text) only.
        colour_full = ink.colour_mask(crop, self.s)
        small = ink.downscale_mask(ink.symbols_only(mask, colour_full), self.s.compare_width)
        colour = cv2.dilate(ink.downscale_mask(colour_full, self.s.compare_width, 1).astype(np.uint8),
                            np.ones((3, 3), np.uint8)).astype(bool)
        clean_ink = ink.ink_mask(crop, self.s, self.s.clean_gray_max)
        diff = None
        if self.win is not None and self._prev is not None:
            # Ignore pixels coloured in either frame: a moving cursor must not count as change.
            # Strict check against the previous frame; looser bound on drift from the window
            # start, so encoder quality ramping up after a cut doesn't keep resetting it.
            prev_small, prev_colour = self._prev
            diff = ink.change_ratio(small, prev_small, colour | prev_colour)
            drift = ink.change_ratio(small, self.win.anchor, colour | self.win.anchor_colour)
            if diff >= self.s.stable_threshold or drift >= max(self.s.stable_threshold, self.s.change_threshold / 2):
                self._close_window()
        self._prev = (small, colour)
        event = "add"
        if self.win is None:
            self.win = _Window(anchor=small, anchor_colour=colour, t0=t, t1=t, shape=mask.shape)
            event = "new-window"
        self.win.add(t, crop, clean_ink)
        # n stable samples cover n / sample_fps seconds of video
        covered = self.win.t1 - self.win.t0 + 1.0 / self.s.sample_fps
        if self.win.status == "open" and covered >= self.s.stable_duration - 1e-3:
            self._evaluate(self.win)
            event += f"+{self.win.status}"
        self._log(t, frac, diff, event, crop)

    def finish(self) -> list[ExtractedSystem]:
        self._close_window()
        self._finalize_page()
        if self.debug:
            self.debug.close()
        return self.systems

    # ------------------------------------------------------------------ internals
    def _log(self, t, frac, diff, event, crop) -> None:
        if self.debug:
            self.debug.frame(t, frac, diff, event, crop)

    def _close_window(self) -> None:
        win, self.win = self.win, None
        if win is not None and win.status == "same" and self.page is not None:
            self.page.votes += win.votes
            self.page.count += win.count

    def _evaluate(self, win: _Window) -> None:
        clean = win.clean_mask(self.s.clean_vote)
        win.eval_sym = ink.downscale_mask(ink.symbols_only(clean), self.s.compare_width)
        full_bands = ink.system_bands(clean, self.s)
        if not full_bands and self.s.require_staff:
            win.status, win.reason = "rejected", "no staff detected"
        elif self.page is None:
            win.status, win.reason = "page", "first page"
        else:
            scale = win.anchor.shape[0] / win.shape[0]
            bands = {(int(a * scale), max(int(a * scale) + 1, int(math.ceil(b * scale))))
                     for a, b in full_bands + self._page_bands}
            ratios = [ink.change_ratio(win.eval_sym, self.page.eval_sym)]
            ratios += [ink.change_ratio(win.eval_sym[a:b], self.page.eval_sym[a:b]) for a, b in sorted(bands)]
            worst = max(ratios)
            if worst > self.s.change_threshold:
                win.status, win.reason = "page", f"changed {worst:.3f} > {self.s.change_threshold}"
            else:
                win.status, win.reason = "same", f"max change {worst:.3f} <= {self.s.change_threshold}"
        if self.debug:
            self.debug.candidate(win, win.status, win.reason, full_bands)
        if win.status == "page":
            self._finalize_page()
            self.page = win
            self._page_bands = full_bands

    def _finalize_page(self) -> None:
        page, self.page = self.page, None
        if page is None:
            return
        self.page_no += 1
        clean = ink.strip_borders(page.clean_mask(self.s.clean_vote))
        for n, (y0, y1) in enumerate(ink.system_bands(clean, self.s)):
            band = clean[y0:y1]
            if np.count_nonzero(band) == 0:
                continue
            img = np.where(band, 0, 255).astype(np.uint8)
            sig = _signature(band)
            dup, reason = self._find_duplicate(sig)
            if self.debug:
                self.debug.system(page.t0, n, img, "duplicate" if dup is not None else "kept", reason)
            if dup is not None:
                continue
            self._sigs.append(sig)
            self.systems.append(ExtractedSystem(len(self.systems), page.t0, self.page_no,
                                                img, page.best_frame[y0:y1].copy()))

    def _find_duplicate(self, sig: _Signature) -> tuple[int | None, str]:
        if not self._sigs:
            return None, "no earlier systems"
        closest = (10**9, -1)
        best = ""
        for i, other in enumerate(self._sigs):
            dist = max(a - b for a, b in zip(sig.hashes, other.hashes))
            closest = min(closest, (dist, i))
            if dist > self.s.phash_max_distance:
                continue
            ov = _overlap(sig.norm, other.norm)
            if ov >= self.s.dup_overlap_min:
                return i, f"duplicate of #{i}: phash {dist}, overlap {ov:.3f}"
            best = f"; #{i} has phash {dist} but overlap {ov:.3f} < {self.s.dup_overlap_min}"
        return None, f"new: closest pHash distance {closest[0]} (#{closest[1]}) > {self.s.phash_max_distance}{best}"


def extract(video: Path, roi: Roi, settings: Settings, debug_dir: Path | None = None,
            progress: Callable[[float], None] | None = None) -> list[ExtractedSystem]:
    ex = Extractor(settings, roi, debug_dir)
    for t, frac, frame in iter_frames(video, settings.sample_fps):
        ex.feed(t, frame)
        if progress:
            progress(frac)
    return ex.finish()
