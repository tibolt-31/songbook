import os
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

from app import omr

PICKUP = """<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
<part id="P1">
  <measure number="1">
    <attributes><divisions>4</divisions><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
    <note><rest/><duration>16</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
    <backup><duration>16</duration></backup>
    <note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><staff>1</staff></note>
  </measure>
  <measure number="2">
    <note><rest/><duration>16</duration><voice>5</voice><type>whole</type><staff>2</staff></note>
    <backup><duration>16</duration></backup>
    <note><pitch><step>E</step><alter>-1</alter><octave>5</octave></pitch><duration>12</duration><voice>1</voice><staff>1</staff></note>
  </measure>
</part></score-partwise>"""


def test_whole_rests_are_shrunk_to_the_bar(tmp_path):
    src = tmp_path / "a.musicxml"
    src.write_text(PICKUP, encoding="utf-8")
    tree = omr.merge_scores([src, src], "Title")
    measures = tree.getroot().findall("part/measure")
    assert [m.get("number") for m in measures] == ["1", "2", "3", "4"]  # pages merged + renumbered
    pickup, full = measures[0], measures[1]
    assert pickup.find("note/duration").text == "4"  # pickup bar: as long as its content
    assert pickup.find("backup/duration").text == "4"
    assert full.find("note/duration").text == "12"  # 3/4 bar
    assert full.find("note/rest").get("measure") == "yes"
    assert tree.getroot().findtext("work/work-title") == "Title"
    assert full.find("note/pitch/alter").text == "-1"  # accidentals untouched


@pytest.mark.skipif(not os.environ.get("RUN_OMR"), reason="slow: set RUN_OMR=1 to run homr end to end")
def test_homr_reads_a_synthetic_piano_line(tmp_path):
    import cv2

    from tests import synth

    img = synth.reference_system(1, synth.PIANO2)[60:260, 60:1230]
    p = tmp_path / "000.png"
    cv2.imwrite(str(p), cv2.cvtColor(img, cv2.COLOR_BGR2GRAY))
    out = omr.recognize([p], tmp_path, "Synthetic")
    notes = ET.parse(out).getroot().findall(".//note/pitch")
    assert len(notes) >= 16


INTERLEAVED = """<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
<part id="P1"><measure number="1">
  <attributes><divisions>4</divisions><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
  <note><pitch><step>E</step><alter>-1</alter><octave>5</octave></pitch><duration>2</duration><voice>1</voice><staff>1</staff></note>
  <backup><duration>2</duration></backup>
  <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><voice>5</voice><staff>2</staff></note>
  <note><pitch><step>C</step><octave>6</octave></pitch><duration>2</duration><voice>1</voice><staff>1</staff></note>
  <backup><duration>2</duration></backup>
  <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>5</voice><staff>2</staff></note>
  <note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><staff>1</staff></note>
  <backup><duration>4</duration></backup>
  <note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><voice>5</voice><staff>2</staff></note>
  <note><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><voice>5</voice><staff>2</staff><chord/></note>
  <backup><duration>4</duration></backup>
  <note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><staff>1</staff></note>
</measure></part></score-partwise>"""


def _onsets(measure):
    pos = last = 0
    out = []
    for el in measure:
        if el.tag == "note":
            d = int(el.findtext("duration"))
            if el.find("chord") is not None:
                start = last
            else:
                start, last = pos, pos
                pos += d
            out.append((el.findtext("pitch/step") + el.findtext("pitch/octave"), start, d))
        elif el.tag == "backup":
            pos -= int(el.findtext("duration"))
        elif el.tag == "forward":
            pos += int(el.findtext("duration"))
    return sorted(out)


def test_interleaved_hands_become_sequential_voices(tmp_path):
    src = tmp_path / "i.musicxml"
    src.write_text(INTERLEAVED, encoding="utf-8")
    before = _onsets(ET.fromstring(INTERLEAVED).find("part/measure"))
    measure = omr.merge_scores([src], "T").getroot().find("part/measure")
    assert _onsets(measure) == before  # every note keeps its onset and length
    assert len(measure.findall("backup")) == 1  # right hand, one backup, left hand
    staves = [n.findtext("staff") for n in measure.findall("note")]
    assert staves == sorted(staves)


def test_accidentals_follow_key_signature_and_bar(tmp_path):
    xml = """<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>P</part-name></score-part></part-list>
<part id="P1"><measure number="1">
  <attributes><divisions>1</divisions><key><fifths>-3</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
  <note><pitch><step>E</step><alter>-1</alter><octave>5</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
  <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
  <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
  <note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>
</measure></part></score-partwise>"""
    src = tmp_path / "k.musicxml"
    src.write_text(xml, encoding="utf-8")
    notes = omr.merge_scores([src], "T").getroot().findall("part/measure/note")
    signs = [n.findtext("accidental") for n in notes]
    # E♭ is in the key; first A♮ needs a natural, the repeated one doesn't; F♯ needs a sharp
    assert signs == [None, "natural", None, "sharp"]
    children = [c.tag for c in notes[1]]
    assert children.index("accidental") == children.index("type") + 1  # schema order


def test_time_signature_can_be_forced(tmp_path):
    src = tmp_path / "a.musicxml"
    src.write_text(PICKUP, encoding="utf-8")
    tree = omr.merge_scores([src, src], "Title", (4, 4))
    times = tree.getroot().findall("part/measure/attributes/time")
    assert len(times) == 1  # one signature, in the first bar
    assert (times[0].findtext("beats"), times[0].findtext("beat-type")) == ("4", "4")
    attrs = tree.getroot().find("part/measure/attributes")
    assert [el.tag for el in attrs][:2] == ["divisions", "time"]
