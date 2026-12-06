"use client"

import { useState } from "react"
import { ChevronDown, SlidersHorizontal } from "lucide-react"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import type { Settings } from "@/lib/api"
import { cn } from "@/lib/utils"

const FIELDS: { key: string; label: string; hint: string }[] = [
  { key: "sample_fps", label: "Sampling rate (fps)", hint: "Frames analysed per second" },
  { key: "change_threshold", label: "New page threshold", hint: "Change ratio that starts a new page" },
  { key: "stable_threshold", label: "Stable threshold", hint: "Max frame-to-frame change while stable" },
  { key: "stable_duration", label: "Stable duration (s)", hint: "How long a page must stay still" },
  { key: "phash_max_distance", label: "Duplicate pHash distance", hint: "Higher = more lines treated as repeats" },
  { key: "dup_overlap_min", label: "Duplicate ink overlap", hint: "Lower = more lines treated as repeats" },
  { key: "ink_gray_max", label: "Ink darkness", hint: "Gray level below which a pixel is ink" },
  { key: "clean_gray_max", label: "Clean output darkness", hint: "Raise if notes are missing in clean output" },
  { key: "clean_vote", label: "Clean vote fraction", hint: "Lower if highlighted notes disappear" },
  { key: "require_staff", label: "Require staff lines", hint: "Ignore frames without a staff (intros)" },
  { key: "time_signature", label: "Bar duration (time signature)", hint: "e.g. 4/4 or 3/4 for the playback. Empty = detected automatically" },
  { key: "debug", label: "Debug mode", hint: "Save every candidate with the reason" },
]

export function AdvancedSettings({ value, onChange }: { value: Settings; onChange: (s: Settings) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-[1.5rem] border border-foreground">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm font-medium"
      >
        <SlidersHorizontal className="size-4" />
        Advanced settings
        <span className="text-xs font-normal text-muted-foreground">for tricky videos</span>
        <ChevronDown className={cn("ml-auto size-4 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="grid gap-x-6 gap-y-4 border-t border-foreground px-5 py-5 sm:grid-cols-2 lg:grid-cols-3">
          {FIELDS.filter((f) => f.key in value).map(({ key, label, hint }) => {
            const v = value[key]
            const id = `setting-${key}`
            return typeof v === "boolean" ? (
              <div key={key} className="flex items-center justify-between gap-3">
                <Label htmlFor={id} className="grid gap-0.5">
                  {label}
                  <span className="text-xs font-normal text-muted-foreground">{hint}</span>
                </Label>
                <Switch id={id} checked={v} onCheckedChange={(c) => onChange({ ...value, [key]: c })} />
              </div>
            ) : typeof v === "string" ? (
              <div key={key} className="grid gap-1.5">
                <Label htmlFor={id}>{label}</Label>
                <Input
                  id={id}
                  type="text"
                  inputMode="text"
                  placeholder="auto"
                  value={v}
                  onChange={(e) => onChange({ ...value, [key]: e.target.value })}
                  className="h-9 rounded-full bg-sheet px-4"
                />
                <span className="text-xs text-muted-foreground">{hint}</span>
              </div>
            ) : (
              <div key={key} className="grid gap-1.5">
                <Label htmlFor={id}>{label}</Label>
                <Input
                  id={id}
                  type="number"
                  step="any"
                  value={String(v)}
                  onChange={(e) => onChange({ ...value, [key]: Number(e.target.value) })}
                  className="h-9 rounded-full bg-sheet px-4"
                />
                <span className="text-xs text-muted-foreground">{hint}</span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
