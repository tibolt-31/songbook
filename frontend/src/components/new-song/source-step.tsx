"use client"

import { useRef, useState } from "react"
import { ArrowRight, Link2, Upload } from "lucide-react"

import { Spark } from "@/components/brand"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

export function SourceStep({
  busy,
  onUrl,
  onFile,
}: {
  busy: boolean
  onUrl: (url: string) => void
  onFile: (file: File) => void
}) {
  const [url, setUrl] = useState("")
  const [dragging, setDragging] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  return (
    <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
      <form
        className="flex flex-col gap-5 rounded-[1.75rem] border border-foreground bg-sand p-6"
        onSubmit={(e) => {
          e.preventDefault()
          if (url.trim()) onUrl(url.trim())
        }}
      >
        <div className="flex items-center gap-3 text-sm">
          <Link2 className="size-4" /> YouTube link
        </div>
        <p className="font-heading text-2xl leading-snug">
          Paste a tutorial that shows the sheet music or tabs on screen.
        </p>
        <div className="mt-auto flex flex-col gap-2 sm:flex-row">
          <Input
            type="url"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=…"
            aria-label="Video URL"
            className="h-12 flex-1 rounded-full bg-sheet px-5"
          />
          <Button type="submit" disabled={busy} className="h-12 gap-3 rounded-full px-6">
            Fetch video <ArrowRight />
          </Button>
        </div>
      </form>

      <button
        type="button"
        disabled={busy}
        onClick={() => fileRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          const f = e.dataTransfer.files[0]
          if (f) onFile(f)
        }}
        className={cn(
          "flex flex-col items-start gap-4 rounded-[1.75rem] border border-dashed border-foreground p-6 text-left transition-colors hover:bg-sand/60 disabled:opacity-50",
          dragging && "bg-sun",
        )}
      >
        <span className="grid size-11 place-items-center rounded-full border border-foreground bg-sun">
          <Upload className="size-5" />
        </span>
        <span className="font-heading text-xl">…or drop a video file</span>
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spark className="size-3" /> MP4, WebM, MOV — stays on your server
        </span>
        <input
          ref={fileRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) onFile(f)
            e.target.value = ""
          }}
        />
      </button>
    </div>
  )
}
