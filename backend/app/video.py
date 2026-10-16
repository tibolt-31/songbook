"""Video download (yt-dlp) and frame access (OpenCV)."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Iterator

import cv2
import numpy as np


@dataclass
class VideoInfo:
    fps: float
    frames: int
    width: int
    height: int

    @property
    def duration(self) -> float:
        return self.frames / self.fps if self.fps else 0.0


def download(url: str, out_dir: Path, max_height: int,
             progress: Callable[[float], None] | None = None) -> tuple[Path, str]:
    """Download the video stream only (no audio needed). Returns (path, title)."""
    import yt_dlp

    def hook(d: dict) -> None:
        if progress and d.get("status") == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate")
            if total:
                progress(min(1.0, d.get("downloaded_bytes", 0) / total))

    h = int(max_height)
    opts = {
        # Prefer H.264: every OpenCV/FFmpeg build decodes it; AV1 support varies.
        "format": (f"bv*[height<={h}][vcodec^=avc1]/bv*[height<={h}][ext=mp4]/"
                   f"b[height<={h}]/bv*/b"),
        "outtmpl": str(out_dir / "video.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "progress_hooks": [hook],
    }
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=True)
        path = Path(ydl.prepare_filename(info))
    if not path.exists():  # extension can change after post-processing
        candidates = sorted(out_dir.glob("video.*"))
        if not candidates:
            raise RuntimeError("yt-dlp finished but no video file was written")
        path = candidates[0]
    return path, info.get("title") or ""


def probe(path: Path) -> VideoInfo:
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise RuntimeError(f"Cannot open video {path.name}")
    try:
        return VideoInfo(
            fps=cap.get(cv2.CAP_PROP_FPS) or 30.0,
            frames=int(cap.get(cv2.CAP_PROP_FRAME_COUNT)),
            width=int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),
            height=int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)),
        )
    finally:
        cap.release()


def frame_at(path: Path, t: float) -> np.ndarray:
    cap = cv2.VideoCapture(str(path))
    try:
        cap.set(cv2.CAP_PROP_POS_MSEC, max(0.0, t) * 1000)
        ok, frame = cap.read()
        if not ok:  # seeking past the end on some containers: fall back to first frame
            cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
            ok, frame = cap.read()
        if not ok:
            raise RuntimeError("Could not read a frame")
        return frame
    finally:
        cap.release()


def iter_frames(path: Path, sample_fps: float) -> Iterator[tuple[float, float, np.ndarray]]:
    """Yield (time_s, progress_0_1, frame) at roughly sample_fps.

    Uses grab() for skipped frames so decoding stays sequential (no slow seeks)."""
    info = probe(path)
    cap = cv2.VideoCapture(str(path))
    step = max(1.0, info.fps / sample_fps)
    next_idx, idx = 0.0, 0
    try:
        while cap.grab():
            if idx >= next_idx - 1e-6:
                ok, frame = cap.retrieve()
                if ok:
                    yield idx / info.fps, (idx / info.frames if info.frames else 0.0), frame
                next_idx += step
            idx += 1
    finally:
        cap.release()
