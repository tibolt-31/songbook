"""SQLite songbook storage."""
from __future__ import annotations

import datetime as dt
import sqlite3
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS songs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    folder TEXT NOT NULL,
    n_systems INTEGER NOT NULL,
    n_pages INTEGER NOT NULL,
    instrument TEXT NOT NULL DEFAULT 'piano',
    omr_status TEXT NOT NULL DEFAULT 'none',
    omr_message TEXT NOT NULL DEFAULT ''
)
"""

# omr_status: none | queued | running | done | error

INSTRUMENTS = ("piano", "guitar")


class SongDB:
    def __init__(self, path: Path):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with self._conn() as con:
            con.execute(SCHEMA)
            cols = {r["name"] for r in con.execute("PRAGMA table_info(songs)")}
            if "instrument" not in cols:  # databases created before songbooks were split
                con.execute("ALTER TABLE songs ADD COLUMN instrument TEXT NOT NULL DEFAULT 'piano'")
            if "omr_status" not in cols:  # databases created before note recognition
                con.execute("ALTER TABLE songs ADD COLUMN omr_status TEXT NOT NULL DEFAULT 'none'")
                con.execute("ALTER TABLE songs ADD COLUMN omr_message TEXT NOT NULL DEFAULT ''")

    def _conn(self) -> sqlite3.Connection:
        con = sqlite3.connect(self.path)
        con.row_factory = sqlite3.Row
        return con

    def add(self, title: str, url: str, folder: Path, n_systems: int, n_pages: int, instrument: str) -> int:
        with self._conn() as con:
            cur = con.execute(
                "INSERT INTO songs (title, url, created_at, folder, n_systems, n_pages, instrument) "
                "VALUES (?,?,?,?,?,?,?)",
                (title, url, dt.datetime.now().isoformat(timespec="seconds"), str(folder), n_systems, n_pages,
                 instrument))
            return int(cur.lastrowid)

    def list(self, instrument: str | None = None) -> list[dict]:
        sql, args = "SELECT * FROM songs", ()
        if instrument:
            sql, args = sql + " WHERE instrument = ?", (instrument,)
        with self._conn() as con:
            return [dict(r) for r in con.execute(sql + " ORDER BY created_at DESC, id DESC", args)]

    def stats(self) -> dict:
        with self._conn() as con:
            rows = con.execute("SELECT instrument, COUNT(*) AS songs, COALESCE(SUM(n_systems), 0) AS lines, "
                               "COALESCE(SUM(n_pages), 0) AS pages FROM songs GROUP BY instrument").fetchall()
        out = {i: {"songs": 0, "lines": 0, "pages": 0} for i in INSTRUMENTS}
        for r in rows:
            out[r["instrument"]] = {"songs": r["songs"], "lines": r["lines"], "pages": r["pages"]}
        return out

    def set_omr(self, song_id: int, status: str, message: str = "") -> None:
        with self._conn() as con:
            con.execute("UPDATE songs SET omr_status = ?, omr_message = ? WHERE id = ?", (status, message, song_id))

    def with_omr_status(self, *statuses: str) -> list[dict]:
        marks = ",".join("?" * len(statuses))
        with self._conn() as con:
            return [dict(r) for r in con.execute(f"SELECT * FROM songs WHERE omr_status IN ({marks}) ORDER BY id",
                                                statuses)]

    def rename(self, song_id: int, title: str) -> None:
        with self._conn() as con:
            con.execute("UPDATE songs SET title = ? WHERE id = ?", (title, song_id))

    def get(self, song_id: int) -> dict | None:
        with self._conn() as con:
            row = con.execute("SELECT * FROM songs WHERE id = ?", (song_id,)).fetchone()
            return dict(row) if row else None

    def delete(self, song_id: int) -> None:
        with self._conn() as con:
            con.execute("DELETE FROM songs WHERE id = ?", (song_id,))
