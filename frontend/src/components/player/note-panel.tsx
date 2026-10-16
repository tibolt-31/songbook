"use client"

import { MousePointerClick, Play, X } from "lucide-react"

import { Spark } from "@/components/brand"
import { Button } from "@/components/ui/button"
import { keySignatureName, type NoteInfo } from "@/components/player/score-model"
import { accidentalName } from "@/lib/notes"

function hand(staff: number) {
  return staff === 2 ? "Left hand · lower staff" : "Right hand · upper staff"
}

function accidentalText(n: NoteInfo, fifths: number) {
  if (n.alter === 0) return n.accidentalSource === "written" ? "Natural sign written in the score" : null
  const what = accidentalName(n.alter)
  if (n.accidentalSource === "written") return `${what[0].toUpperCase()}${what.slice(1)} written next to the note`
  return `${what[0].toUpperCase()}${what.slice(1)} from the key signature — ${keySignatureName(fifths)}`
}

function octaveHint(n: NoteInfo) {
  if (n.midi === 60) return "Middle C"
  const diff = n.octave - 4
  if (n.letter === "C" && diff !== 0) return `${Math.abs(diff)} octave${Math.abs(diff) > 1 ? "s" : ""} ${diff > 0 ? "above" : "below"} middle C`
  return n.midi > 60 ? "Above middle C" : "Below middle C"
}

/** Name, solfège, hand, duration and accidental source of the clicked note(s). */
export function NotePanel({
  notes,
  fifths,
  onPlayFrom,
  onClear,
}: {
  notes: NoteInfo[]
  fifths: number
  onPlayFrom: (scoreMs: number) => void
  onClear: () => void
}) {
  if (!notes.length) {
    return (
      <div className="flex items-center gap-3 px-2 py-1 text-sm text-muted-foreground">
        <MousePointerClick className="size-4 shrink-0" />
        Click any note in the score to see its name, which hand plays it and where it is on the keyboard.
      </div>
    )
  }

  const main = notes[0]
  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-3 px-1">
      <div className="flex items-baseline gap-3">
        <span className="font-heading text-5xl leading-none font-medium">{main.name}</span>
        <span className="font-heading text-2xl text-muted-foreground">{main.solfege}</span>
      </div>

      <dl className="grid min-w-60 flex-1 grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Note</dt>
        <dd>
          {main.spoken}, octave {main.octave} · {octaveHint(main)}
        </dd>
        {accidentalText(main, fifths) && (
          <>
            <dt className="text-muted-foreground">Accidental</dt>
            <dd>{accidentalText(main, fifths)}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Played by</dt>
        <dd>{hand(main.staff)}</dd>
        {main.duration && (
          <>
            <dt className="text-muted-foreground">Length</dt>
            <dd>{main.duration}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Where</dt>
        <dd>
          {main.bar && `Bar ${main.bar} · `}MIDI {main.midi} · {main.frequency.toFixed(1)} Hz
        </dd>
      </dl>

      {notes.length > 1 && (
        <div className="grid gap-1 text-sm">
          <span className="text-muted-foreground">Chord, top to bottom</span>
          <ul className="flex flex-wrap gap-1.5">
            {notes.map((n) => (
              <li key={n.id} className="flex items-center gap-1 rounded-full border border-foreground px-2.5 py-0.5">
                <Spark className="size-2.5" /> {n.name} <span className="text-muted-foreground">{n.solfege}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="ml-auto flex gap-2">
        <Button variant="outline" className="rounded-full border-foreground" onClick={() => onPlayFrom(main.time)}>
          <Play data-icon="inline-start" /> Play from here
        </Button>
        <Button variant="ghost" size="icon" className="rounded-full" onClick={onClear} aria-label="Clear selection">
          <X />
        </Button>
      </div>
    </div>
  )
}
