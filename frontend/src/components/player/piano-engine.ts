"use client"

// Piano sound + playback scheduling with Tone.js (loaded lazily, client-only).
// Notes are scheduled ~250 ms ahead from a timer, so pause/stop/tempo changes are instant.

import type * as ToneNS from "tone"

type Tone = typeof ToneNS

export interface ScheduledNote {
  id: string
  midi: number
  /** onset and length in score milliseconds (at the score's own tempo) */
  time: number
  duration: number
}

// Salamander Grand Piano samples hosted by the Tone.js project; the sampler
// repitches between them. Falls back to a synth if they can't be loaded.
const SAMPLE_BASE = "https://tonejs.github.io/audio/salamander/"
const SAMPLES: Record<string, string> = {
  A0: "A0.mp3", C1: "C1.mp3", "D#1": "Ds1.mp3", "F#1": "Fs1.mp3", A1: "A1.mp3",
  C2: "C2.mp3", "D#2": "Ds2.mp3", "F#2": "Fs2.mp3", A2: "A2.mp3", C3: "C3.mp3",
  "D#3": "Ds3.mp3", "F#3": "Fs3.mp3", A3: "A3.mp3", C4: "C4.mp3", "D#4": "Ds4.mp3",
  "F#4": "Fs4.mp3", A4: "A4.mp3", C5: "C5.mp3", "D#5": "Ds5.mp3", "F#5": "Fs5.mp3",
  A5: "A5.mp3", C6: "C6.mp3", "D#6": "Ds6.mp3", "F#6": "Fs6.mp3", A6: "A6.mp3",
  C7: "C7.mp3", "D#7": "Ds7.mp3", "F#7": "Fs7.mp3", A7: "A7.mp3", C8: "C8.mp3",
}

const LOOKAHEAD_S = 0.25
const TICK_MS = 60

type Voice = {
  triggerAttackRelease: (note: number | string, duration: number, time?: number, velocity?: number) => unknown
  releaseAll: (time?: number) => unknown
}

export class PianoEngine {
  private tone: Tone | null = null
  private voice: Voice | null = null
  private loading: Promise<void> | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private notes: ScheduledNote[] = []
  private cursor = 0
  private startAudio = 0 // audio-clock time when `startScore` was playing
  private startScore = 0 // score ms at startAudio
  private scale = 1 // real seconds per score second
  /** "sampled" once the piano samples are in, "synth" if they couldn't be loaded */
  sound: "none" | "sampled" | "synth" = "none"

  /** Must be called from a user gesture the first time (browser autoplay rules). */
  async ensure(): Promise<void> {
    if (!this.loading) this.loading = this.load()
    await this.loading
    await this.tone!.start()
  }

  private async load() {
    const Tone = await import("tone")
    this.tone = Tone
    try {
      const sampler = new Tone.Sampler({ urls: SAMPLES, baseUrl: SAMPLE_BASE, release: 1.2 }).toDestination()
      await Promise.race([
        Tone.loaded(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 15000)),
      ])
      this.voice = sampler as unknown as Voice
      this.sound = "sampled"
    } catch {
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "triangle" },
        envelope: { attack: 0.005, decay: 0.3, sustain: 0.2, release: 0.8 },
      }).toDestination()
      synth.maxPolyphony = 64
      this.voice = synth as unknown as Voice
      this.sound = "synth"
    }
  }

  private freq(midi: number) {
    return 440 * 2 ** ((midi - 69) / 12)
  }

  /** Play single notes right now (clicked note / key). */
  async preview(midis: number[], seconds = 0.9) {
    await this.ensure()
    const now = this.tone!.now()
    midis.forEach((m) => this.voice!.triggerAttackRelease(this.freq(m), seconds, now, 0.8))
  }

  get playing() {
    return this.timer !== null
  }

  /** Current position in score milliseconds. */
  position(): number {
    if (!this.tone || this.timer === null) return this.startScore
    return this.startScore + ((this.tone.now() - this.startAudio) / this.scale) * 1000
  }

  /** Start (or restart) playback of `notes` from score time `fromMs`. */
  async play(notes: ScheduledNote[], fromMs: number, scale: number) {
    await this.ensure()
    this.stopTimer()
    this.notes = notes
    this.scale = scale
    this.startScore = fromMs
    this.startAudio = this.tone!.now() + 0.08
    this.cursor = notes.findIndex((n) => n.time >= fromMs - 1)
    if (this.cursor < 0) this.cursor = notes.length
    this.tick()
    this.timer = setInterval(() => this.tick(), TICK_MS)
  }

  private tick() {
    const Tone = this.tone!
    const horizon = Tone.now() + LOOKAHEAD_S
    while (this.cursor < this.notes.length) {
      const n = this.notes[this.cursor]
      const at = this.startAudio + ((n.time - this.startScore) / 1000) * this.scale
      if (at > horizon) break
      if (at >= Tone.now() - 0.05) {
        this.voice!.triggerAttackRelease(this.freq(n.midi), Math.max(0.08, (n.duration / 1000) * this.scale), at, 0.75)
      }
      this.cursor++
    }
  }

  /** Pause and remember the position. */
  pause() {
    this.startScore = this.position()
    this.stopTimer()
    this.voice?.releaseAll()
  }

  stop() {
    this.pause()
    this.startScore = 0
  }

  private stopTimer() {
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
  }

  dispose() {
    this.stop()
  }
}
