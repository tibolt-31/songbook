"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Maximize, ScanSearch } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { api, formatTime, type Job, type Roi } from "@/lib/api"

type Drag = { mode: "new"; ax: number; ay: number } | { mode: "move"; dx: number; dy: number }

/**
 * Preview frame with a draggable score-area rectangle (in video pixels).
 * Drag outside the box to draw a new one, inside to move it, on a corner to resize.
 */
export function RoiEditor({ job, roi, onChange }: { job: Job; roi: Roi | null; onChange: (roi: Roi | null) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const [time, setTime] = useState(() => job.duration * 0.1)
  const [shownTime, setShownTime] = useState(time)

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const img = imgRef.current
    if (!canvas || !img) return
    const ctx = canvas.getContext("2d")!
    ctx.drawImage(img, 0, 0)
    if (!roi) return
    const [x, y, w, h] = roi
    ctx.fillStyle = "rgba(18,18,18,0.5)"
    ctx.fillRect(0, 0, canvas.width, y)
    ctx.fillRect(0, y + h, canvas.width, canvas.height - y - h)
    ctx.fillRect(0, y, x, h)
    ctx.fillRect(x + w, y, canvas.width - x - w, h)
    const s = canvas.width / (canvas.clientWidth || canvas.width)
    ctx.strokeStyle = "#e8531f"
    ctx.lineWidth = 3 * s
    ctx.strokeRect(x, y, w, h)
    ctx.fillStyle = "#f3ef9a"
    ctx.strokeStyle = "#121212"
    ctx.lineWidth = 1.5 * s
    for (const [cx, cy] of corners(roi)) {
      ctx.beginPath()
      ctx.arc(cx, cy, 7 * s, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
  }, [roi])

  // load the preview frame (debounced while the slider moves)
  useEffect(() => {
    const id = setTimeout(() => {
      const img = new Image()
      img.onload = () => {
        const canvas = canvasRef.current
        if (!canvas) return
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        imgRef.current = img
        setShownTime(time)
        draw()
      }
      img.src = api.frameUrl(job.id, time)
    }, 150)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- redraw is handled below
  }, [job.id, time])

  useEffect(draw, [draw])

  const toImage = (e: React.PointerEvent) => {
    const canvas = canvasRef.current!
    const r = canvas.getBoundingClientRect()
    const px = ((e.clientX - r.left) * canvas.width) / r.width
    const py = ((e.clientY - r.top) * canvas.height) / r.height
    return [Math.max(0, Math.min(canvas.width, px)), Math.max(0, Math.min(canvas.height, py))] as const
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const canvas = e.currentTarget
    const [px, py] = toImage(e)
    const tol = (16 * canvas.width) / canvas.clientWidth
    const ci = roi ? corners(roi).findIndex(([cx, cy]) => Math.abs(cx - px) < tol && Math.abs(cy - py) < tol) : -1
    if (roi && ci >= 0) {
      const [ax, ay] = corners(roi)[3 - ci] // the opposite corner stays put
      dragRef.current = { mode: "new", ax, ay }
    } else if (roi && px > roi[0] && px < roi[0] + roi[2] && py > roi[1] && py < roi[1] + roi[3]) {
      dragRef.current = { mode: "move", dx: px - roi[0], dy: py - roi[1] }
    } else {
      dragRef.current = { mode: "new", ax: px, ay: py }
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current
    const canvas = canvasRef.current
    if (!drag || !canvas) return
    const [px, py] = toImage(e)
    if (drag.mode === "move" && roi) {
      onChange([
        Math.round(Math.max(0, Math.min(canvas.width - roi[2], px - drag.dx))),
        Math.round(Math.max(0, Math.min(canvas.height - roi[3], py - drag.dy))),
        roi[2],
        roi[3],
      ])
    } else if (drag.mode === "new") {
      onChange([
        Math.round(Math.min(drag.ax, px)),
        Math.round(Math.min(drag.ay, py)),
        Math.round(Math.abs(px - drag.ax)),
        Math.round(Math.abs(py - drag.ay)),
      ])
    }
  }

  const onPointerUp = () => {
    dragRef.current = null
    if (roi && (roi[2] < 20 || roi[3] < 20)) onChange(null)
  }

  return (
    <div className="grid gap-4">
      <div className="overflow-hidden rounded-[1.5rem] border border-foreground bg-foreground">
        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          className="block aspect-video h-auto w-full cursor-crosshair touch-none"
          aria-label="Video preview. Drag to select the score area."
        />
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex min-w-60 flex-1 items-center gap-4">
          <span className="w-24 shrink-0 text-sm">
            Preview <b className="font-heading tabular-nums">{formatTime(shownTime)}</b>
          </span>
          <Slider
            min={0}
            max={Math.max(1, job.duration)}
            step={0.5}
            value={time}
            onValueChange={(v) => setTime(Array.isArray(v) ? v[0] : v)}
            aria-label="Preview time"
          />
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            className="rounded-full border-foreground"
            disabled={!job.auto_roi}
            onClick={() => job.auto_roi && onChange([...job.auto_roi])}
          >
            <ScanSearch data-icon="inline-start" /> Auto-detect
          </Button>
          <Button
            variant="outline"
            className="rounded-full border-foreground"
            onClick={() => onChange([0, 0, job.width, job.height])}
          >
            <Maximize data-icon="inline-start" /> Whole frame
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">
        {roi ? `Score area: x ${roi[0]}, y ${roi[1]}, ${roi[2]} × ${roi[3]} px` : "No score area selected — drag on the preview."}
      </p>
    </div>
  )
}

function corners([x, y, w, h]: Roi): [number, number][] {
  return [
    [x, y],
    [x + w, y],
    [x, y + h],
    [x + w, y + h],
  ]
}
