"""FastAPI app: YouTube score video -> PDF songbook."""
from __future__ import annotations

import io
import os
import shutil
import tempfile
import zipfile
from pathlib import Path
from typing import Literal

import cv2
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response, StreamingResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask

from . import omr, pdf, video
from .config import DATA_DIR, load_settings
from .db import SongDB
from .jobs import Job, JobManager

settings = load_settings()
db = SongDB(DATA_DIR / "songs.db")
jobs = JobManager(DATA_DIR, settings, db)

app = FastAPI(title="Score video → PDF")


class NewJob(BaseModel):
    url: str


class ProcessReq(BaseModel):
    roi: tuple[int, int, int, int]
    settings: dict = Field(default_factory=dict)


Instrument = Literal["piano", "guitar"]


class FinalizeReq(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    keep: list[int]
    clean: bool = True
    instrument: Instrument = "piano"


class RenameReq(BaseModel):
    title: str = Field(min_length=1, max_length=200)


class SongbookReq(BaseModel):
    title: str = Field(default="Songbook", min_length=1, max_length=200)
    song_ids: list[int]


def _job(job_id: str) -> Job:
    job = jobs.get(job_id)
    if job is None:
        raise HTTPException(404, "Unknown job (the server may have restarted)")
    return job


def _jpeg(img) -> Response:
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 88])
    return Response(buf.tobytes(), media_type="image/jpeg")


@app.get("/api/config")
def get_config():
    return settings.as_dict()


@app.post("/api/jobs")
def create_job(req: NewJob):
    url = req.url.strip()
    if not url.startswith(("http://", "https://")):
        raise HTTPException(400, "Please paste a full http(s) video URL")
    return jobs.from_url(url).public()


@app.post("/api/jobs/upload")
def upload_job(file: UploadFile = File(...)):
    return jobs.from_file(file.filename or "video.mp4", file.file).public()


@app.get("/api/jobs/{job_id}")
def job_status(job_id: str):
    return _job(job_id).public()


@app.get("/api/jobs/{job_id}/frame")
def job_frame(job_id: str, t: float | None = None):
    job = _job(job_id)
    if job.video_path is None or job.status in ("queued", "downloading"):
        raise HTTPException(409, "Video not ready yet")
    if t is None:
        t = job.duration * settings.preview_fraction
    return _jpeg(video.frame_at(job.video_path, t))


@app.post("/api/jobs/{job_id}/process")
def job_process(job_id: str, req: ProcessReq):
    job = _job(job_id)
    if job.status not in ("ready", "done", "error") or job.video_path is None:
        raise HTTPException(409, f"Job is {job.status}")
    try:
        jobs.process(job, req.roi, req.settings)
    except (TypeError, ValueError) as exc:
        raise HTTPException(400, f"Bad settings: {exc}")
    return job.public()


@app.get("/api/jobs/{job_id}/systems/{index}.png")
def job_system(job_id: str, index: int, variant: str = "clean"):
    path = jobs.system_image(_job(job_id), index, variant)
    if not path.exists():
        raise HTTPException(404)
    return FileResponse(path, media_type="image/png")


@app.get("/api/jobs/{job_id}/debug.zip")
def job_debug(job_id: str):
    folder = _job(job_id).dir / "debug"
    if not folder.exists():
        raise HTTPException(404, "No debug output – enable debug mode and process again")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for p in sorted(folder.iterdir()):
            zf.write(p, p.name)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/zip",
                             headers={"Content-Disposition": f'attachment; filename="debug-{job_id}.zip"'})


@app.post("/api/jobs/{job_id}/finalize")
def job_finalize(job_id: str, req: FinalizeReq):
    job = _job(job_id)
    if job.status != "done":
        raise HTTPException(409, "Processing has not finished")
    try:
        song_id = jobs.finalize(job, req.title.strip(), req.keep, req.clean, req.instrument)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"song_id": song_id, "pdf": f"/api/songs/{song_id}/pdf"}


@app.get("/api/songs")
def list_songs(instrument: Instrument | None = None):
    return [{k: v for k, v in row.items() if k != "folder"} for row in db.list(instrument)]


@app.get("/api/stats")
def stats():
    return db.stats()


@app.get("/api/health")
def health():
    return {"ok": True}


def _song(song_id: int) -> dict:
    row = db.get(song_id)
    if row is None:
        raise HTTPException(404, "Unknown song")
    return row


def _safe_name(title: str) -> str:
    return "".join(ch if ch.isalnum() or ch in " -_" else "_" for ch in title).strip() or "song"


@app.get("/api/songs/{song_id}/pdf")
def song_pdf(song_id: int):
    row = _song(song_id)
    return FileResponse(jobs.song_folder(row) / "song.pdf", media_type="application/pdf",
                        filename=f"{_safe_name(row['title'])}.pdf")


@app.patch("/api/songs/{song_id}")
def rename_song(song_id: int, req: RenameReq):
    _song(song_id)
    db.rename(song_id, req.title.strip())
    return {"ok": True}


@app.get("/api/songs/{song_id}/lines/{n}.png")
def song_line(song_id: int, n: int):
    path = jobs.song_folder(_song(song_id)) / f"{n:03d}.png"
    if not path.exists():
        raise HTTPException(404)
    return FileResponse(path, media_type="image/png")


@app.post("/api/songs/{song_id}/omr")
def song_omr(song_id: int):
    row = _song(song_id)
    if row["instrument"] != "piano":
        raise HTTPException(400, "Note recognition is only available for piano songs")
    if row["omr_status"] in ("queued", "running"):
        raise HTTPException(409, "Already reading the notes")
    jobs.queue_omr(song_id)
    return {k: v for k, v in db.get(song_id).items() if k != "folder"}


@app.get("/api/songs/{song_id}/score.musicxml")
def song_score(song_id: int):
    path = jobs.song_folder(_song(song_id)) / omr.SCORE_FILE
    if not path.exists():
        raise HTTPException(404, "The notes of this song have not been read yet")
    return FileResponse(path, media_type="application/vnd.recordare.musicxml+xml")


@app.get("/api/songs/{song_id}")
def get_song(song_id: int):
    return {k: v for k, v in _song(song_id).items() if k != "folder"}


@app.delete("/api/songs/{song_id}")
def delete_song(song_id: int):
    row = _song(song_id)
    db.delete(song_id)
    shutil.rmtree(jobs.song_folder(row), ignore_errors=True)
    return {"ok": True}


@app.post("/api/songbook")
def export_songbook(req: SongbookReq):
    rows = [_song(i) for i in req.song_ids]
    if not rows:
        raise HTTPException(400, "Select at least one song")
    fd, name = tempfile.mkstemp(suffix=".pdf")
    os.close(fd)
    tmp = Path(name)
    pdf.render_songbook(req.title.strip(), [jobs.song_obj(r) for r in rows], tmp)
    return FileResponse(tmp, media_type="application/pdf", filename=f"{_safe_name(req.title)}.pdf",
                        background=BackgroundTask(tmp.unlink, missing_ok=True))

