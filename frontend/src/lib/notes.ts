// Note naming for the score player: written letter + octave (from the notation) and the
// sounding MIDI pitch together give the exact spelling, e.g. E♭5 rather than D♯5.

export const LETTERS = ["C", "D", "E", "F", "G", "A", "B"] as const
export type Letter = (typeof LETTERS)[number]

const NATURAL_SEMITONE: Record<Letter, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const SOLFEGE: Record<Letter, string> = { C: "Do", D: "Ré", E: "Mi", F: "Fa", G: "Sol", A: "La", B: "Si" }
const ACCIDENTAL_SIGN: Record<number, string> = { [-2]: "𝄫", [-1]: "♭", 0: "", 1: "♯", 2: "𝄪" }
const ACCIDENTAL_NAME: Record<number, string> = {
  [-2]: "double flat",
  [-1]: "flat",
  0: "natural",
  1: "sharp",
  2: "double sharp",
}
const SHARP_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"]

export const DURATION_NAMES: Record<string, string> = {
  long: "long",
  breve: "breve (double whole)",
  "1": "whole note",
  "2": "half note",
  "4": "quarter note",
  "8": "eighth note",
  "16": "sixteenth note",
  "32": "thirty-second note",
  "64": "sixty-fourth note",
}

export interface SpelledNote {
  midi: number
  letter: Letter
  /** -2 … 2 semitones relative to the natural letter */
  alter: number
  octave: number
  /** "E♭5" */
  name: string
  /** "Mi♭" */
  solfege: string
  /** "E flat" */
  spoken: string
  frequency: number
}

export function naturalMidi(letter: Letter, octave: number) {
  return (octave + 1) * 12 + NATURAL_SEMITONE[letter]
}

/** Spell a sounding pitch using the written letter/octave from the score. */
export function spell(midi: number, pname?: string, oct?: number): SpelledNote {
  const letter = (pname?.toUpperCase() ?? "") as Letter
  if (LETTERS.includes(letter) && oct !== undefined && Number.isFinite(oct)) {
    // the written octave can differ from the sounding one (e.g. under an 8va line)
    let alter = midi - naturalMidi(letter, oct)
    let octave = oct
    while (alter > 6) {
      alter -= 12
      octave += 1
    }
    while (alter < -6) {
      alter += 12
      octave -= 1
    }
    if (Math.abs(alter) <= 2) return build(midi, letter, alter, octave)
  }
  // no usable spelling from the score: fall back to sharps
  const pc = ((midi % 12) + 12) % 12
  const base = SHARP_NAMES[pc]
  return build(midi, base[0] as Letter, base.length > 1 ? 1 : 0, Math.floor(midi / 12) - 1)
}

function build(midi: number, letter: Letter, alter: number, octave: number): SpelledNote {
  const sign = ACCIDENTAL_SIGN[alter] ?? ""
  return {
    midi,
    letter,
    alter,
    octave,
    name: `${letter}${sign}${octave}`,
    solfege: `${SOLFEGE[letter]}${sign}`,
    spoken: alter ? `${letter} ${ACCIDENTAL_NAME[alter]}` : letter,
    frequency: 440 * 2 ** ((midi - 69) / 12),
  }
}

export function accidentalName(alter: number) {
  return ACCIDENTAL_NAME[alter] ?? ""
}

export function isBlackKey(midi: number) {
  return [1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12)
}

/** Name of a piano key without score context (for the keyboard), e.g. "C♯4 / D♭4". */
export function keyLabel(midi: number) {
  const pc = ((midi % 12) + 12) % 12
  const octave = Math.floor(midi / 12) - 1
  if (!isBlackKey(midi)) return `${SHARP_NAMES[pc]}${octave}`
  const flat = `${SHARP_NAMES[(pc + 1) % 12]}♭`
  return `${SHARP_NAMES[pc]}${octave} / ${flat}${octave}`
}

export const PIANO_LOW = 21 // A0
export const PIANO_HIGH = 108 // C8
