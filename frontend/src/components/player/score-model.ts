"use client"

import type { VerovioToolkit } from "verovio/esm"

import type { ScheduledNote } from "@/components/player/piano-engine"
import { DURATION_NAMES, spell, type SpelledNote } from "@/lib/notes"

export interface NoteInfo extends SpelledNote {
  id: string
  /** 1 = upper staff (right hand), 2 = lower staff (left hand) */
  staff: number
  bar: string
  duration: string
  /** where the flat/sharp comes from */
  accidentalSource: "written" | "key" | "none"
  time: number
}

export interface Score {
  pages: string[]
  notes: ScheduledNote[]
  /** score ms at the score's own tempo */
  length: number
  baseTempo: number
  fifths: number
  info: (id: string, svgNote: Element | null) => NoteInfo | null
  midiFile: (bpm: number) => Blob
}

const KEY_NAMES: Record<number, string> = {
  [-7]: "C♭ major / A♭ minor", [-6]: "G♭ major / E♭ minor", [-5]: "D♭ major / B♭ minor",
  [-4]: "A♭ major / F minor", [-3]: "E♭ major / C minor", [-2]: "B♭ major / G minor",
  [-1]: "F major / D minor", 0: "C major / A minor", 1: "G major / E minor", 2: "D major / B minor",
  3: "A major / F♯ minor", 4: "E major / C♯ minor", 5: "B major / G♯ minor", 6: "F♯ major / D♯ minor",
  7: "C♯ major / A♯ minor",
}

export function keySignatureName(fifths: number) {
  const n = Math.abs(fifths)
  const count = n === 0 ? "no sharps or flats" : `${n} ${fifths < 0 ? "flat" : "sharp"}${n > 1 ? "s" : ""}`
  return `${KEY_NAMES[fifths] ?? "?"} (${count})`
}

let modulePromise: Promise<unknown> | null = null

/** Load Verovio (≈7 MB WASM, fetched only on the player page) and engrave the MusicXML. */
export async function loadScore(musicxml: string): Promise<Score> {
  const [{ VerovioToolkit }, wasm] = await Promise.all([import("verovio/esm"), import("verovio/wasm")])
  modulePromise ??= wasm.default()
  const tk: VerovioToolkit = new VerovioToolkit(await modulePromise)
  tk.setOptions({
    pageWidth: 2100,
    pageHeight: 2970,
    scale: 42,
    adjustPageHeight: true,
    svgViewBox: true,
    breaks: "auto",
    footer: "none",
    header: "encoded",
    pageMarginTop: 60,
    pageMarginBottom: 60,
  })
  if (!tk.loadData(musicxml)) throw new Error("The recognised score could not be read.")

  // computing the timemap first also fills Verovio's MIDI values for every note
  const timemap = tk.renderToTimemap()
  const baseTempo = timemap.find((e) => e.tempo)?.tempo ?? 120
  const pages = Array.from({ length: tk.getPageCount() }, (_, i) => tk.renderToSVG(i + 1))

  const notes: ScheduledNote[] = []
  for (const entry of timemap) {
    for (const id of entry.on ?? []) {
      const v = tk.getMIDIValuesForElement(id)
      if (v.pitch === undefined) continue
      notes.push({ id, midi: v.pitch, time: v.time ?? entry.tstamp, duration: v.duration ?? 250 })
    }
  }
  notes.sort((a, b) => a.time - b.time)
  const length = notes.reduce((m, n) => Math.max(m, n.time + n.duration), 0)
  const byId = new Map(notes.map((n) => [n.id, n]))
  const fifths = Number(/<fifths>\s*(-?\d+)\s*<\/fifths>/.exec(musicxml)?.[1] ?? 0)

  return {
    pages,
    notes,
    length,
    baseTempo,
    fifths,
    info(id, svgNote) {
      const n = byId.get(id)
      if (!n) return null
      const attr = tk.getElementAttr(id)
      const spelled = spell(n.midi, attr.pname, attr.oct ? Number(attr.oct) : undefined)
      const staffEl = svgNote?.closest("g.staff")
      const staves = staffEl?.parentElement ? Array.from(staffEl.parentElement.querySelectorAll(":scope > g.staff")) : []
      const measureId = svgNote?.closest("g.measure")?.id
      const dots = Number(attr.dots ?? 0)
      const dur = DURATION_NAMES[attr.dur ?? ""] ?? ""
      // Verovio also emits an empty g.accid for key-signature alterations: only a drawn glyph counts
      const written = !!svgNote?.querySelector("g.accid use, g.accid text, g.accid path")
      return {
        ...spelled,
        id,
        staff: staffEl ? staves.indexOf(staffEl) + 1 : Number(attr.staff ?? 1),
        bar: measureId ? (tk.getElementAttr(measureId).n ?? "") : "",
        duration: dur ? `${dots ? "dotted " : ""}${dur}` : "",
        accidentalSource: written ? "written" : spelled.alter !== 0 ? "key" : "none",
        time: n.time,
      }
    },
    midiFile(bpm) {
      tk.setOptions({ midiTempoAdjustment: bpm / baseTempo })
      const b64 = tk.renderToMIDI()
      tk.setOptions({ midiTempoAdjustment: 1 })
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      return new Blob([bytes], { type: "audio/midi" })
    },
  }
}
