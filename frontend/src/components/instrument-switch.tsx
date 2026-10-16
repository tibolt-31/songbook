"use client"

import { Guitar, Piano } from "lucide-react"

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { Instrument } from "@/lib/api"
import { useInstrument } from "@/lib/instrument"
import { cn } from "@/lib/utils"

const OPTIONS: { value: Instrument; label: string; Icon: typeof Piano }[] = [
  { value: "piano", label: "Piano", Icon: Piano },
  { value: "guitar", label: "Guitar", Icon: Guitar },
]

/** Pill switch between songbooks. Controlled by the global instrument unless value/onChange are given. */
export function InstrumentSwitch({
  value,
  onChange,
  className,
  size = "default",
}: {
  value?: Instrument
  onChange?: (i: Instrument) => void
  className?: string
  size?: "default" | "lg"
}) {
  const global = useInstrument()
  const current = value ?? global.instrument
  const set = onChange ?? global.setInstrument

  return (
    <ToggleGroup
      aria-label="Songbook"
      value={[current]}
      onValueChange={(v) => v[0] && set(v[0] as Instrument)}
      spacing={0}
      className={cn("rounded-full border border-foreground bg-sheet p-0.5", className)}
    >
      {OPTIONS.map(({ value: v, label, Icon }) => (
        <ToggleGroupItem
          key={v}
          value={v}
          aria-label={`${label} songbook`}
          className={cn(
            "gap-1.5 rounded-full! border-0! px-3.5 hover:bg-sand aria-pressed:bg-foreground aria-pressed:text-background",
            size === "lg" ? "h-10 px-5 text-base" : "h-8",
          )}
        >
          <Icon />
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
