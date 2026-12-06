"""In-memory job tracking; heavy work runs in a small thread pool."""
from __future__ import annotations

import shutil
import threading
import time
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

import cv2

from . import ink, omr, pdf, pipeline, video
from .config import Settings, parse_time_signature
from .db import SongDB

TIME_SIGNATURE_FILE = "time_signature.txt"


@dataclass
class Job:
    id: str
    dir: Path
    source_url: str = ""
    status: str = "queued"  # queued | downloading | preparing | ready | processing | done | error
    progress: float = 0.0
    message: str = ""
    title: str = ""
    video_path: Path | None = None
    duration: float = 0.0
    width: int = 0
    height: int = 0
    auto_roi: tuple[int, int, int, int] | None = None
    roi: tuple[int, int, int, int] | None = None
    systems: list[dict] = field(default_factory=list)
    debug: bool = False
    time_signature: str = ""

    def public(self) -> dict:
        return {
            "id": self.id, "status": self.status, "progress": round(self.progress, 3),
            "message": self.message, "title": self.title, "source_url": self.source_url,
            "duration": self.duration, "width": self.width, "height": self.height,
            "auto_roi": self.auto_roi, "roi": self.roi, "systems": self.systems, "debug": self.debug,
        }


class JobManager:
    def __init__(self, data_dir: Path, settings: Settings, db: SongDB):
        self.data_dir = data_dir
        self.jobs_dir = data_dir / "jobs"
        self.songs_dir = data_dir / "songs"
        self.jobs_dir.mkdir(parents=True, exist_ok=True)
        self.songs_dir.mkdir(parents=True, exist_ok=True)
        self.settings = settings
        self.db = db
        self.jobs: dict[str, Job] = {}
        self.lock = threading.Lock()
        self.pool = ThreadPoolExecutor(max_workers=2)
        self.omr_pool = ThreadPoolExecutor(max_workers=1)  # OMR is CPU-heavy: one song at a time
        self._purge_old_jobs()
        # resume recognition interrupted by a restart
        for row in db.with_omr_status("queued", "running"):
            self.queue_omr(row["id"])

    def _purge_old_jobs(self, max_age_s: float = 24 * 3600) -> None:
        now = time.time()
        for d in self.jobs_dir.iterdir():
            if d.is_dir() and now - d.stat().st_mtime > max_age_s:
                shutil.rmtree(d, ignore_errors=True)

    def get(self, job_id: str) -> Job | None:
        return self.jobs.get(job_id)

    def _new(self, url: str = "") -> Job:
        jid = uuid.uuid4().hex[:12]
        job = Job(jid, self.jobs_dir / jid, source_url=url)
        job.dir.mkdir(parents=True)
        with self.lock:
            self.jobs[jid] = job
        return job

    def _run(self, job: Job, fn, *args) -> None:
        def wrapper():
            try:
                fn(job, *args)
            except Exception as exc:  # surfaced to the UI
                traceback.print_exc()
                job.status, job.message = "error", f"{type(exc).__name__}: {exc}"
        self.pool.submit(wrapper)

    # ------------------------------------------------------------------ step 1: get the video
    def from_url(self, url: str) -> Job:
        job = self._new(url)
        self._run(job, self._download)
        return job

    def from_file(self, filename: str, data_stream) -> Job:
        job = self._new()
        ext = Path(filename).suffix.lower() or ".mp4"
        path = job.dir / f"video{ext}"
        with open(path, "wb") as fh:
            shutil.copyfileobj(data_stream, fh)
        job.video_path, job.title = path, Path(filename).stem
        self._run(job, self._prepare)
        return job

    def _download(self, job: Job) -> None:
        job.status, job.message = "downloading", "Downloading video…"

        def prog(p: float) -> None:
            job.progress = p

        job.video_path, job.title = video.download(job.source_url, job.dir, self.settings.max_video_height, prog)
        self._prepare(job)

    def _prepare(self, job: Job) -> None:
        job.status, job.message, job.progress = "preparing", "Detecting the score area…", 0.0
        info = video.probe(job.video_path)
        job.duration, job.width, job.height = info.duration, info.width, info.height
        samples = [video.frame_at(job.video_path, info.duration * f) for f in (0.15, 0.3, 0.45, 0.6, 0.75, 0.9)]
        job.auto_roi = ink.guess_roi(samples, self.settings)
        job.status, job.message = "ready", ("Score area detected – adjust if needed." if job.auto_roi
                                            else "Could not detect the score – draw the area manually.")

    # ------------------------------------------------------------------ step 2: extract systems
    def process(self, job: Job, roi: tuple[int, int, int, int], overrides: dict) -> None:
        x, y, w, h = (int(v) for v in roi)
        x, y = max(0, min(x, job.width - 2)), max(0, min(y, job.height - 2))
        w, h = max(2, min(w, job.width - x)), max(2, min(h, job.height - y))
        job.roi = (x, y, w, h)
        settings = self.settings.with_overrides(overrides)
        job.debug = settings.debug
        job.time_signature = settings.time_signature
        job.status, job.message, job.progress, job.systems = "processing", "Analysing frames…", 0.0, []
        self._run(job, self._process, settings)

    def _process(self, job: Job, settings: Settings) -> None:
        out = job.dir / "systems"
        shutil.rmtree(out, ignore_errors=True)
        out.mkdir()
        debug_dir = job.dir / "debug"
        shutil.rmtree(debug_dir, ignore_errors=True)

        def prog(p: float) -> None:
            job.progress = p

        systems = pipeline.extract(job.video_path, job.roi, settings, debug_dir, prog)
        result = []
        for s in systems:
            cv2.imwrite(str(out / f"{s.index:03d}_clean.png"), s.clean)
            cv2.imwrite(str(out / f"{s.index:03d}_color.png"), s.color)
            result.append({"index": s.index, "t": round(s.t, 2), "page": s.page,
                           "width": int(s.clean.shape[1]), "height": int(s.clean.shape[0])})
        job.systems = result
        job.progress = 1.0
        job.status = "done"
        job.message = f"Found {len(result)} unique system(s)." + (" Debug files saved." if settings.debug else "")

    def system_image(self, job: Job, index: int, variant: str) -> Path:
        return job.dir / "systems" / f"{index:03d}_{'color' if variant == 'color' else 'clean'}.png"

    # ------------------------------------------------------------------ step 3: PDF + songbook
    def finalize(self, job: Job, title: str, keep: list[int], clean: bool, instrument: str) -> int:
        valid = {s["index"] for s in job.systems}
        keep = [i for i in keep if i in valid]
        if not keep:
            raise ValueError("No systems selected")
        folder = self.songs_dir / f"{time.strftime('%Y%m%d-%H%M%S')}-{job.id}"
        folder.mkdir(parents=True)
        images = []
        for n, i in enumerate(keep):
            dst = folder / f"{n:03d}.png"
            shutil.copy(self.system_image(job, i, "clean" if clean else "color"), dst)
            images.append(dst)
        if job.time_signature:  # read back by the note recognition, including later retries
            (folder / TIME_SIGNATURE_FILE).write_text(job.time_signature, encoding="utf-8")
        song = pdf.Song(title=title, images=images, subtitle=job.source_url)
        n_pages = pdf.render_song(song, folder / "song.pdf")
        # stored relative to DATA_DIR (POSIX separators) so the data folder can move,
        # e.g. from Windows into a Linux Docker volume
        song_id = self.db.add(title, job.source_url, folder.relative_to(self.data_dir).as_posix(), len(images),
                              n_pages, instrument)
        if instrument == "piano" and self.settings.omr_auto:
            self.queue_omr(song_id)
        return song_id

    # ------------------------------------------------------------------ note recognition (piano)
    def queue_omr(self, song_id: int) -> None:
        self.db.set_omr(song_id, "queued", "Waiting to read the notes…")
        self.omr_pool.submit(self._omr, song_id)

    def _omr(self, song_id: int) -> None:
        row = self.db.get(song_id)
        if row is None:
            return
        self.db.set_omr(song_id, "running", "Reading the notes… this takes about a minute per page.")
        try:
            folder = self.song_folder(row)
            forced = folder / TIME_SIGNATURE_FILE
            sig = parse_time_signature(forced.read_text(encoding="utf-8")) if forced.exists() else None
            omr.recognize(self.song_obj(row).images, folder, row["title"], sig)
            self.db.set_omr(song_id, "done", "")
        except Exception as exc:  # surfaced in the UI, with a retry button
            traceback.print_exc()
            self.db.set_omr(song_id, "error", str(exc)[:300])

    def song_folder(self, row: dict) -> Path:
        folder = Path(row["folder"].replace("\\", "/"))
        return folder if folder.is_absolute() else self.data_dir / folder

    def song_obj(self, row: dict) -> pdf.Song:
        folder = self.song_folder(row)
        return pdf.Song(row["title"], sorted(p for p in folder.glob("[0-9]*.png")), row["url"])
