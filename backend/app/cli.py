"""Command-line runner, handy for tuning thresholds on real videos.

    python -m app.cli VIDEO_OR_URL [--roi x,y,w,h] [--title T] [--out song.pdf] [--debug DIR] [--set key=value ...]
"""
from __future__ import annotations

import argparse
import tempfile
from pathlib import Path

import cv2

from . import ink, pdf, pipeline, video
from .config import load_settings


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("source", help="local video file or URL")
    ap.add_argument("--roi", help="x,y,w,h in video pixels (default: auto-detect)")
    ap.add_argument("--title", default=None)
    ap.add_argument("--out", type=Path, default=Path("song.pdf"))
    ap.add_argument("--debug", type=Path, help="write debug candidates/decisions to this folder")
    ap.add_argument("--color", action="store_true", help="keep original colours instead of clean black-on-white")
    ap.add_argument("--set", action="append", default=[], metavar="KEY=VALUE", help="override a config.toml key")
    args = ap.parse_args()

    overrides = dict(kv.split("=", 1) for kv in args.set)
    if args.debug:
        overrides["debug"] = True
    s = load_settings().with_overrides(overrides)

    work = Path(tempfile.mkdtemp(prefix="scorecap-"))
    if args.source.startswith(("http://", "https://")):
        print("Downloading…")
        path, title = video.download(args.source, work, s.max_video_height)
    else:
        path, title = Path(args.source), Path(args.source).stem
    info = video.probe(path)
    print(f"{path.name}: {info.width}x{info.height}, {info.duration:.1f}s")

    if args.roi:
        roi = tuple(int(v) for v in args.roi.split(","))
    else:
        frames = [video.frame_at(path, info.duration * f) for f in (0.15, 0.3, 0.45, 0.6, 0.75, 0.9)]
        roi = ink.guess_roi(frames, s)
        if roi is None:
            raise SystemExit("Could not auto-detect the score area; pass --roi x,y,w,h")
    print("ROI:", roi)

    last = [-1]

    def progress(p: float) -> None:
        pct = int(p * 100)
        if pct >= last[0] + 5:
            last[0] = pct
            print(f"  {pct}%", end="\r", flush=True)

    systems = pipeline.extract(path, roi, s, args.debug, progress)
    print(f"\n{len(systems)} unique system(s)")
    images = []
    for sys_ in systems:
        p = work / f"{sys_.index:03d}.png"
        cv2.imwrite(str(p), sys_.color if args.color else sys_.clean)
        images.append(p)
    if not images:
        raise SystemExit("Nothing extracted; rerun with --debug DIR and inspect decisions.csv")
    n = pdf.render_song(pdf.Song(args.title or title, images, args.source), args.out)
    print(f"Wrote {args.out} ({n} page(s))")


if __name__ == "__main__":
    main()
