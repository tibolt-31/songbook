"""Optical music recognition with homr: a song's line images -> one MusicXML score.

homr works on page images, so the song's systems are stacked into pages (with white
gaps, like a printed page), each page is recognised in a subprocess, and the pages'
measures are merged into a single part.
"""
from __future__ import annotations

import copy
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from fractions import Fraction
from pathlib import Path

import cv2
import numpy as np

SYSTEMS_PER_PAGE = 8
PAGE_TIMEOUT_S = 15 * 60
SCORE_FILE = "score.musicxml"

_HOMR = [sys.executable, "-c", "import sys; from homr.main import main; sys.exit(main())"]


class OmrError(RuntimeError):
    pass


def ensure_models() -> None:
    """Download homr's models if missing (no-op when already present)."""
    subprocess.run(_HOMR + ["--init"], check=True, capture_output=True, timeout=PAGE_TIMEOUT_S)


def build_pages(images: list[Path], per_page: int = SYSTEMS_PER_PAGE) -> list[np.ndarray]:
    lines = [cv2.imread(str(p), cv2.IMREAD_GRAYSCALE) for p in images]
    lines = [im for im in lines if im is not None]
    if not lines:
        raise OmrError("Song has no line images")
    width = max(im.shape[1] for im in lines)
    pages = []
    for start in range(0, len(lines), per_page):
        parts = []
        for im in lines[start:start + per_page]:
            parts.append(cv2.copyMakeBorder(im, 0, 0, 0, width - im.shape[1], cv2.BORDER_CONSTANT, value=255))
            parts.append(np.full((max(30, im.shape[0] // 8), width), 255, np.uint8))
        page = np.vstack(parts)
        pad = max(40, width // 30)
        pages.append(cv2.copyMakeBorder(page, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=255))
    return pages


def _run_homr(image: Path) -> Path:
    proc = subprocess.run(_HOMR + [str(image)], capture_output=True, text=True, timeout=PAGE_TIMEOUT_S)
    out = image.with_suffix(".musicxml")
    if proc.returncode != 0 or not out.exists():
        tail = [ln for ln in (proc.stderr or "").splitlines() if ln.strip() and "Warning" not in ln][-3:]
        raise OmrError("homr failed: " + (" | ".join(tail) or f"exit code {proc.returncode}"))
    return out


# ------------------------------------------------------------------ MusicXML clean-up

def _measure_length(measure: ET.Element, divisions: int, time: tuple[int, int]) -> int:
    beats, beat_type = time
    return int(Fraction(beats * 4, beat_type) * divisions)


def _force_time_signature(part: ET.Element, sig: tuple[int, int]) -> None:
    """Replace whatever time signatures homr read by one signature, written in the first bar."""
    measures = part.findall("measure")
    for measure in measures:
        for attrs in measure.findall("attributes"):
            for t in attrs.findall("time"):
                attrs.remove(t)
    if not measures:
        return
    attrs = measures[0].find("attributes")
    if attrs is None:
        attrs = ET.Element("attributes")
        measures[0].insert(0, attrs)
    time = ET.Element("time")
    ET.SubElement(time, "beats").text = str(sig[0])
    ET.SubElement(time, "beat-type").text = str(sig[1])
    # MusicXML order inside <attributes>: divisions, key, time, staves, clef...
    after = max((i for i, el in enumerate(attrs) if el.tag in ("divisions", "key")), default=-1)
    attrs.insert(after + 1, time)


def _fix_overfull_rests(part: ET.Element) -> None:
    """homr writes a whole-bar rest as a 'whole' rest even in 3/4 or in a pickup bar;
    such a rest is longer than the bar and breaks playback timing. Shrink it to the bar."""
    divisions, time = 1, (4, 4)
    for measure in part.findall("measure"):
        for attrs in measure.findall("attributes"):
            if attrs.find("divisions") is not None:
                divisions = int(attrs.findtext("divisions"))
            t = attrs.find("time")
            if t is not None and t.findtext("beats") and t.findtext("beat-type"):
                try:
                    time = (int(t.findtext("beats")), int(t.findtext("beat-type")))
                except ValueError:
                    pass
        bar = _measure_length(measure, divisions, time)
        # actual content length per staff (pickup bars are shorter than the time signature)
        per_staff: dict[str, int] = {}
        pos = 0
        children = list(measure)
        for el in children:
            if el.tag == "note":
                if el.find("chord") is None:
                    staff = el.findtext("staff", "1")
                    if el.find("rest") is None:
                        per_staff[staff] = max(per_staff.get(staff, 0), pos + int(el.findtext("duration", "0")))
                    pos += int(el.findtext("duration", "0"))
            elif el.tag == "backup":
                pos -= int(el.findtext("duration", "0"))
            elif el.tag == "forward":
                pos += int(el.findtext("duration", "0"))
        content = max(per_staff.values(), default=bar)
        target = min(bar, content) if content else bar
        for i, el in enumerate(children):
            if el.tag != "note" or el.find("rest") is None:
                continue
            dur = el.find("duration")
            if dur is None or int(dur.text) <= target:
                continue
            old = dur.text
            dur.text = str(target)
            el.find("rest").set("measure", "yes")
            nxt = children[i + 1] if i + 1 < len(children) else None
            if nxt is not None and nxt.tag == "backup" and nxt.findtext("duration") == old:
                nxt.find("duration").text = str(target)


def _canonical_voices(part: ET.Element) -> None:
    """Rewrite each measure as one complete voice after another, separated by <backup>.

    homr interleaves the hands slice by slice (note, backup, note, …). That is valid
    MusicXML, but some importers (Verovio included) mis-add the durations, which makes
    bars too long and playback drift. Onsets are preserved exactly; gaps become <forward>."""
    for measure in part.findall("measure"):
        children = list(measure)
        head, tail, voices = [], [], {}
        pos = last_start = 0
        for el in children:
            if el.tag == "note":
                dur = int(el.findtext("duration", "0"))
                if el.find("chord") is not None:
                    start = last_start
                else:
                    start, last_start = pos, pos
                    pos += dur
                key = (el.findtext("staff", "1"), el.findtext("voice", "1"))
                voices.setdefault(key, []).append((start, el.find("chord") is not None, dur, el))
            elif el.tag == "backup":
                pos -= int(el.findtext("duration", "0"))
            elif el.tag == "forward":
                pos += int(el.findtext("duration", "0"))
            elif el.tag == "barline" and el.get("location", "right") == "right":
                tail.append(el)
            else:  # attributes, directions, print, left barlines…
                head.append(el)
        if not voices:
            continue

        for el in children:
            measure.remove(el)
        for el in head:
            measure.append(el)
        keys = sorted(voices, key=lambda k: (int(k[0]) if k[0].isdigit() else 0, k[1]))
        for i, key in enumerate(keys):
            cursor = 0
            # stable sort keeps each chord's notes right after their main note
            for start, is_chord, dur, el in sorted(voices[key], key=lambda t: t[0]):
                if is_chord:
                    measure.append(el)
                    continue
                if start > cursor:
                    fwd = ET.SubElement(measure, "forward")
                    ET.SubElement(fwd, "duration").text = str(start - cursor)
                    cursor = start
                measure.append(el)
                cursor = max(cursor, start + dur)
            if i < len(keys) - 1 and cursor:
                back = ET.SubElement(measure, "backup")
                ET.SubElement(back, "duration").text = str(cursor)
        for el in tail:
            measure.append(el)


_SHARP_ORDER = "FCGDAEB"
_ACCIDENTAL_NAMES = {-2: "flat-flat", -1: "flat", 0: "natural", 1: "sharp", 2: "double-sharp"}
# MusicXML requires <accidental> after these note children
_BEFORE_ACCIDENTAL = ("grace", "chord", "pitch", "unpitched", "rest", "duration", "tie", "cue",
                      "instrument", "footnote", "level", "voice", "type", "dot")


def _key_alters(fifths: int) -> dict[str, int]:
    if fifths >= 0:
        return {step: 1 for step in _SHARP_ORDER[:fifths]}
    return {step: -1 for step in _SHARP_ORDER[::-1][:-fifths]}


def _add_accidentals(part: ET.Element) -> None:
    """homr encodes pitches (<alter>) but no visible accidental signs. Add them where a note
    differs from the key signature or from an earlier accidental in the same bar, so the
    engraved score reads like the original (and an A♮ in E♭ major isn't shown as A♭)."""
    key = _key_alters(0)
    for measure in part.findall("measure"):
        for attrs in measure.findall("attributes"):
            fifths = attrs.findtext("key/fifths")
            if fifths is not None:
                key = _key_alters(int(fifths))
        in_bar: dict[tuple[str, str, str], int] = {}  # (staff, step, octave) -> alter in effect
        for note in measure.findall("note"):
            pitch = note.find("pitch")
            if pitch is None or note.find("accidental") is not None:
                continue
            step, octave = pitch.findtext("step"), pitch.findtext("octave")
            alter = int(float(pitch.findtext("alter", "0")))
            slot = (note.findtext("staff", "1"), step, octave)
            expected = in_bar.get(slot, key.get(step, 0))
            if alter == expected or alter not in _ACCIDENTAL_NAMES:
                continue
            in_bar[slot] = alter
            acc = ET.Element("accidental")
            acc.text = _ACCIDENTAL_NAMES[alter]
            pos = max((i for i, child in enumerate(note) if child.tag in _BEFORE_ACCIDENTAL), default=-1)
            note.insert(pos + 1, acc)


def merge_scores(files: list[Path], title: str, time_signature: tuple[int, int] | None = None) -> ET.ElementTree:
    trees = [ET.parse(f) for f in files]
    root = trees[0].getroot()
    part = root.find("part")
    if part is None:
        raise OmrError("homr produced no notes")
    for tree in trees[1:]:
        other = tree.getroot().find("part")
        if other is not None:
            for m in other.findall("measure"):
                part.append(copy.deepcopy(m))
    for n, m in enumerate(part.findall("measure"), start=1):
        m.set("number", str(n))
    if time_signature:
        _force_time_signature(part, time_signature)
    _fix_overfull_rests(part)
    _canonical_voices(part)
    _add_accidentals(part)

    work = root.find("work")
    if work is None:
        work = ET.Element("work")
        root.insert(0, work)
    wt = work.find("work-title")
    if wt is None:
        wt = ET.SubElement(work, "work-title")
    wt.text = title
    return ET.ElementTree(root)


def recognize(images: list[Path], out_dir: Path, title: str, time_signature: tuple[int, int] | None = None) -> Path:
    """Run OMR on the song's lines and write out_dir/score.musicxml."""
    work = Path(tempfile.mkdtemp(prefix="omr-"))
    try:
        results = []
        for i, page in enumerate(build_pages(images)):
            img = work / f"page{i:02d}.png"
            cv2.imwrite(str(img), page)
            results.append(_run_homr(img))
        tree = merge_scores(results, title, time_signature)
        if not tree.getroot().findall(".//note/pitch"):
            raise OmrError("No notes were recognised")
        out = out_dir / SCORE_FILE
        ET.indent(tree)
        tree.write(out, encoding="UTF-8", xml_declaration=True)
        return out
    finally:
        shutil.rmtree(work, ignore_errors=True)
