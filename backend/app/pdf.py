"""A4 PDF rendering: systems stacked top-to-bottom, never split across pages."""
from __future__ import annotations

import datetime as dt
import math
from dataclasses import dataclass
from pathlib import Path

from PIL import Image
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

PAGE_W, PAGE_H = A4
MARGIN = 14 * mm
FOOTER_Y = 8 * mm
BOTTOM = 16 * mm          # lowest y a system may reach (keeps clear of the footer)
TITLE_BLOCK = 20 * mm     # space reserved for the title on a song's first page
GAP = 5 * mm
CONTENT_W = PAGE_W - 2 * MARGIN
TOC_LINES_PER_PAGE = 38


@dataclass
class Song:
    title: str
    images: list[Path]
    subtitle: str = ""


@dataclass
class _Placed:
    path: Path
    x: float
    y: float
    w: float
    h: float


def _layout(song: Song) -> list[list[_Placed]]:
    pages: list[list[_Placed]] = [[]]
    top = PAGE_H - MARGIN - TITLE_BLOCK
    y = top
    for path in song.images:
        with Image.open(path) as im:
            iw, ih = im.size
        w, h = CONTENT_W, CONTENT_W * ih / iw
        max_h = PAGE_H - MARGIN - BOTTOM
        if h > max_h:  # a single system taller than a page: shrink it to fit
            w, h = w * max_h / h, max_h
        if y - h < BOTTOM and pages[-1]:
            pages.append([])
            y = PAGE_H - MARGIN
        pages[-1].append(_Placed(path, MARGIN + (CONTENT_W - w) / 2, y - h, w, h))
        y -= h + GAP
    return pages


def _draw_song(c: canvas.Canvas, song: Song, pages: list[list[_Placed]], first_page_no: int,
               total: int, bookmark: str | None = None) -> None:
    for i, placed in enumerate(pages):
        if i == 0:
            if bookmark:
                c.bookmarkPage(bookmark)
                c.addOutlineEntry(song.title, bookmark, level=0)
            c.setFont("Helvetica-Bold", 18)
            c.drawCentredString(PAGE_W / 2, PAGE_H - MARGIN - 8 * mm, song.title)
            if song.subtitle:
                c.setFont("Helvetica", 8)
                c.setFillGray(0.4)
                c.drawCentredString(PAGE_W / 2, PAGE_H - MARGIN - 13 * mm, song.subtitle)
                c.setFillGray(0)
        for p in placed:
            c.drawImage(str(p.path), p.x, p.y, width=p.w, height=p.h)
        c.setFont("Helvetica", 9)
        label = f"{song.title}  ·  {first_page_no + i} / {total}"
        c.drawCentredString(PAGE_W / 2, FOOTER_Y, label)
        c.showPage()


def render_song(song: Song, out: Path) -> int:
    pages = _layout(song)
    c = canvas.Canvas(str(out), pagesize=A4)
    c.setTitle(song.title)
    _draw_song(c, song, pages, 1, len(pages))
    c.save()
    return len(pages)


def render_songbook(title: str, songs: list[Song], out: Path) -> int:
    layouts = [_layout(s) for s in songs]
    toc_pages = max(1, math.ceil(len(songs) / TOC_LINES_PER_PAGE))
    starts, page = [], 1 + toc_pages + 1  # cover, toc..., first song
    for lay in layouts:
        starts.append(page)
        page += len(lay)
    total = page - 1

    c = canvas.Canvas(str(out), pagesize=A4)
    c.setTitle(title)
    # cover
    c.setFont("Helvetica-Bold", 30)
    c.drawCentredString(PAGE_W / 2, PAGE_H * 0.6, title)
    c.setFont("Helvetica", 12)
    c.drawCentredString(PAGE_W / 2, PAGE_H * 0.6 - 14 * mm,
                        f"{len(songs)} song{'s' if len(songs) != 1 else ''}  ·  {dt.date.today():%d %B %Y}")
    c.showPage()
    # table of contents (with clickable entries)
    for tp in range(toc_pages):
        y = PAGE_H - MARGIN - 10 * mm
        if tp == 0:
            c.setFont("Helvetica-Bold", 18)
            c.drawString(MARGIN, y, "Contents")
            c.bookmarkPage("toc")
            c.addOutlineEntry("Contents", "toc", level=0)
        y -= 14 * mm
        c.setFont("Helvetica", 11)
        for idx in range(tp * TOC_LINES_PER_PAGE, min(len(songs), (tp + 1) * TOC_LINES_PER_PAGE)):
            name = f"{idx + 1}. {songs[idx].title}"
            num = str(starts[idx])
            c.drawString(MARGIN, y, name)
            c.drawRightString(PAGE_W - MARGIN, y, num)
            name_w = c.stringWidth(name, "Helvetica", 11)
            num_w = c.stringWidth(num, "Helvetica", 11)
            dots_x0, dots_x1 = MARGIN + name_w + 3 * mm, PAGE_W - MARGIN - num_w - 3 * mm
            if dots_x1 > dots_x0:
                c.setDash(1, 2)
                c.line(dots_x0, y + 1, dots_x1, y + 1)
                c.setDash()
            c.linkRect("", f"song{idx}", (MARGIN, y - 2, PAGE_W - MARGIN, y + 10), relative=0)
            y -= 6.5 * mm
        c.setFont("Helvetica", 9)
        c.drawCentredString(PAGE_W / 2, FOOTER_Y, f"{2 + tp} / {total}")
        c.showPage()
    for idx, (song, lay) in enumerate(zip(songs, layouts)):
        _draw_song(c, song, lay, starts[idx], total, bookmark=f"song{idx}")
    c.save()
    return total
