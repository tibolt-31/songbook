import numpy as np
from PIL import Image

from app import pdf


def _images(tmp_path, n, height=180):
    paths = []
    for i in range(n):
        arr = np.full((height + 7 * i, 1100), 255, np.uint8)
        arr[20:24, :] = 0
        p = tmp_path / f"{i:03d}.png"
        Image.fromarray(arr).save(p)
        paths.append(p)
    return paths


def test_layout_never_splits_or_overflows(tmp_path):
    song = pdf.Song("Test", _images(tmp_path, 25))
    pages = pdf._layout(song)
    placed = [p for page in pages for p in page]
    assert len(placed) == 25
    assert [p.path for p in placed] == song.images  # order preserved
    for p in placed:
        assert p.y >= pdf.BOTTOM - 0.01
        assert p.y + p.h <= pdf.PAGE_H - pdf.MARGIN + 0.01
    n = pdf.render_song(song, tmp_path / "song.pdf")
    assert n == len(pages) > 1
    assert (tmp_path / "song.pdf").read_bytes().startswith(b"%PDF")


def test_songbook(tmp_path):
    (tmp_path / "a").mkdir()
    (tmp_path / "b").mkdir()
    songs = [pdf.Song("Alpha", _images(tmp_path / "a", 3)), pdf.Song("Beta", _images(tmp_path / "b", 12))]
    total = pdf.render_songbook("Book", songs, tmp_path / "book.pdf")
    assert total == 2 + sum(len(pdf._layout(s)) for s in songs)
    assert (tmp_path / "book.pdf").stat().st_size > 1000
