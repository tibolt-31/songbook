"use client"

import { useEffect, useMemo, useRef } from "react"

import { isBlackKey, keyLabel, PIANO_HIGH, PIANO_LOW } from "@/lib/notes"
import { cn } from "@/lib/utils"

const WHITE_W = 22 // px per white key
const BLACK_W = 14

/**
 * Full 88-key keyboard (A0–C8). `selected` keys are outlined in orange (the clicked note),
 * `sounding` keys light up yellow during playback. Clicking a key plays it.
 */
export function PianoKeyboard({
  selected,
  sounding,
  onKey,
}: {
  selected: number[]
  sounding: Set<number>
  onKey: (midi: number) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)

  const { whites, blacks } = useMemo(() => {
    const whites: { midi: number; x: number }[] = []
    const blacks: { midi: number; x: number }[] = []
    let x = 0
    for (let m = PIANO_LOW; m <= PIANO_HIGH; m++) {
      if (isBlackKey(m)) blacks.push({ midi: m, x: x - BLACK_W / 2 })
      else {
        whites.push({ midi: m, x })
        x += WHITE_W
      }
    }
    return { whites, blacks }
  }, [])
  const width = whites.length * WHITE_W

  // keep the selected key in view
  const target = selected[0]
  useEffect(() => {
    const el = scroller.current
    if (!el || target === undefined) return
    const key = [...whites, ...blacks].find((k) => k.midi === target)
    if (!key) return
    const left = key.x - el.clientWidth / 2
    el.scrollTo({ left, behavior: "smooth" })
  }, [target, whites, blacks])

  const state = (m: number) => (selected.includes(m) ? "selected" : sounding.has(m) ? "sounding" : undefined)

  return (
    <div ref={scroller} className="overflow-x-auto rounded-[1.25rem] border border-foreground bg-foreground p-2">
      <div className="relative h-32 select-none" style={{ width }} role="group" aria-label="Piano keyboard">
        {whites.map(({ midi, x }) => (
          <button
            key={midi}
            type="button"
            aria-label={keyLabel(midi)}
            title={keyLabel(midi)}
            data-state={state(midi)}
            onClick={() => onKey(midi)}
            className={cn(
              "absolute top-0 h-full rounded-b-md border border-foreground bg-white transition-colors",
              "hover:bg-sand data-[state=selected]:bg-flame data-[state=sounding]:bg-sun",
            )}
            style={{ left: x, width: WHITE_W }}
          >
            {midi % 12 === 0 && (
              <span
                className={cn(
                  "absolute inset-x-0 bottom-1 text-center text-[9px] text-muted-foreground",
                  midi === 60 && "font-bold text-foreground",
                )}
              >
                C{midi / 12 - 1}
              </span>
            )}
          </button>
        ))}
        {blacks.map(({ midi, x }) => (
          <button
            key={midi}
            type="button"
            aria-label={keyLabel(midi)}
            title={keyLabel(midi)}
            data-state={state(midi)}
            onClick={() => onKey(midi)}
            className={cn(
              "absolute top-0 z-10 h-[62%] rounded-b-sm border border-foreground bg-foreground transition-colors",
              "hover:bg-neutral-700 data-[state=selected]:bg-flame data-[state=sounding]:bg-sun",
            )}
            style={{ left: x, width: BLACK_W }}
          />
        ))}
      </div>
    </div>
  )
}
