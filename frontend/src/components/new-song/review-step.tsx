"use client"

import { useState } from "react"
import { Bug, Download, RotateCcw, X } from "lucide-react"

import { Spark } from "@/components/brand"
import { InstrumentSwitch } from "@/components/instrument-switch"
import { Button, buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { api, formatTime, type Instrument, type Job } from "@/lib/api"
import { cn } from "@/lib/utils"

export interface SaveRequest {
  title: string
  keep: number[]
  clean: boolean
  instrument: Instrument
}

export function ReviewStep({
  job,
  defaultInstrument,
  defaultClean,
  saving,
  onSave,
}: {
  job: Job
  defaultInstrument: Instrument
  defaultClean: boolean
  saving: boolean
  onSave: (req: SaveRequest) => void
}) {
  const [removed, setRemoved] = useState<Set<number>>(new Set())
  const [clean, setClean] = useState(defaultClean)
  const [title, setTitle] = useState(job.title)
  const [instrument, setInstrument] = useState<Instrument>(defaultInstrument)
  const keep = job.systems.map((s) => s.index).filter((i) => !removed.has(i))

  const toggle = (i: number) =>
    setRemoved((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })

  if (!job.systems.length) {
    return (
      <div className="grid gap-3 rounded-[1.75rem] border border-dashed border-foreground p-8 text-center">
        <p className="font-heading text-2xl">No lines of music were found</p>
        <p className="text-muted-foreground">
          Check the score area in step 2, or enable <b>Debug mode</b> under Advanced settings and look at the debug files.
        </p>
      </div>
    )
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {job.systems.length} lines, in the order they first appeared. Remove any you don&apos;t want.
          </p>
          <Label className="flex items-center gap-2 text-sm">
            <Switch checked={clean} onCheckedChange={setClean} /> Clean black &amp; white
          </Label>
        </div>
        <ol className="grid gap-2.5 select-none">
          {job.systems.map((s) => {
            const off = removed.has(s.index)
            return (
              <li
                key={s.index}
                className={cn(
                  "relative overflow-hidden rounded-[1.25rem] border border-foreground bg-white transition-opacity",
                  off && "border-dashed",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- dynamic API image */}
                <img
                  src={api.systemUrl(job.id, s.index, clean)}
                  alt={`Line ${s.index + 1}`}
                  loading="lazy"
                  className={cn("block h-auto w-full", off && "opacity-15")}
                />
                <span className="absolute top-2 left-2 flex items-center gap-1.5 rounded-full border border-foreground bg-sheet px-2.5 py-0.5 text-xs">
                  <Spark className="size-3" /> #{s.index + 1} · page {s.page} · {formatTime(s.t)}
                </span>
                <Button
                  size="sm"
                  variant={off ? "default" : "outline"}
                  onClick={() => toggle(s.index)}
                  className="absolute top-2 right-2 rounded-full border-foreground bg-sheet"
                  aria-label={off ? `Restore line ${s.index + 1}` : `Remove line ${s.index + 1}`}
                >
                  {off ? <RotateCcw data-icon="inline-start" /> : <X data-icon="inline-start" />}
                  {off ? "Restore" : "Remove"}
                </Button>
              </li>
            )
          })}
        </ol>
      </div>

      <form
        className="sticky top-6 grid gap-5 rounded-[1.75rem] border border-foreground bg-sand p-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (title.trim() && keep.length) onSave({ title: title.trim(), keep, clean, instrument })
        }}
      >
        <div className="grid gap-2">
          <Label htmlFor="song-title">Song title</Label>
          <Input
            id="song-title"
            required
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="h-11 rounded-full bg-sheet px-4"
          />
        </div>
        <div className="grid gap-2">
          <span className="text-sm font-medium">Add to songbook</span>
          <InstrumentSwitch value={instrument} onChange={setInstrument} />
        </div>
        <p className="text-sm">
          <b className="font-heading text-2xl">{keep.length}</b> of {job.systems.length} lines will be printed
        </p>
        <Button type="submit" disabled={saving || !keep.length || !title.trim()} className="h-12 rounded-full text-base">
          {saving ? "Creating PDF…" : "Create PDF"}
          {!saving && <Download data-icon="inline-end" />}
        </Button>
        {job.debug && (
          <a href={api.debugUrl(job.id)} className={cn(buttonVariants({ variant: "ghost" }), "rounded-full")}>
            <Bug data-icon="inline-start" /> Download debug files
          </a>
        )}
      </form>
    </div>
  )
}
