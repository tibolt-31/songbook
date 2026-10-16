"use client"

import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, Check, Download, Loader2 } from "lucide-react"
import { toast } from "sonner"

import { Rule, Spark } from "@/components/brand"
import { AdvancedSettings } from "@/components/new-song/advanced-settings"
import { ReviewStep, type SaveRequest } from "@/components/new-song/review-step"
import { RoiEditor } from "@/components/new-song/roi-editor"
import { SourceStep } from "@/components/new-song/source-step"
import { Button, buttonVariants } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { api, type Job, type Roi, type Settings } from "@/lib/api"
import { useInstrument } from "@/lib/instrument"
import { cn } from "@/lib/utils"

const ACTIVE = new Set(["queued", "downloading", "preparing", "processing"])
const STEPS = ["Video", "Score area", "Review & save"] as const

type Saved = { songId: number; pdf: string; title: string; instrument: string }

export function NewSongWizard() {
  const { instrument, setInstrument } = useInstrument()
  const [job, setJob] = useState<Job | null>(null)
  const [roi, setRoi] = useState<Roi | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [starting, setStarting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<Saved | null>(null)
  const [reviewing, setReviewing] = useState(true) // false = go back to the score area after processing

  // defaults for the advanced panel
  useEffect(() => {
    api.config().then(setSettings).catch(() => setSettings({}))
  }, [])

  const jobIdRef = useRef<string | null>(null)

  const adopt = useCallback((j: Job) => {
    // a different job starts from its own score area and result
    const fresh = jobIdRef.current !== j.id
    jobIdRef.current = j.id
    setJob(j)
    setRoi((current) => (fresh ? null : current) ?? j.roi ?? j.auto_roi ?? (j.width ? [0, 0, j.width, j.height] : null))
    if (fresh) {
      setSaved(null)
      setReviewing(true)
    }
    if (!window.location.hash.includes(j.id)) window.history.replaceState(null, "", `#job=${j.id}`)
  }, [])

  // resume a job from the URL (page refresh, pasted or shared link)
  useEffect(() => {
    const fromHash = () => {
      const id = window.location.hash.match(/job=([a-f0-9]+)/)?.[1]
      if (id) api.job(id).then(adopt).catch(() => window.history.replaceState(null, "", window.location.pathname))
    }
    fromHash()
    window.addEventListener("hashchange", fromHash)
    return () => window.removeEventListener("hashchange", fromHash)
  }, [adopt])

  // poll while the backend is working
  const jobId = job?.id
  const active = !!job && ACTIVE.has(job.status)
  useEffect(() => {
    if (!jobId || !active) return
    const timer = setInterval(async () => {
      try {
        const j = await api.job(jobId)
        setJob(j)
        setRoi((current) => current ?? j.auto_roi ?? (j.width ? [0, 0, j.width, j.height] : null))
        if (j.status === "done") setReviewing(true)
        if (j.status === "error") toast.error(j.message)
      } catch (e) {
        toast.error((e as Error).message)
      }
    }, 700)
    return () => clearInterval(timer)
  }, [jobId, active])

  const start = async (create: () => Promise<Job>) => {
    setStarting(true)
    setRoi(null)
    setSaved(null)
    try {
      adopt(await create())
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setStarting(false)
    }
  }

  const process = async () => {
    if (!job || !roi) return
    try {
      setJob(await api.process(job.id, roi, settings ?? {}))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const save = async (req: SaveRequest) => {
    if (!job) return
    setSaving(true)
    try {
      const r = await api.finalize(job.id, req)
      setSaved({ songId: r.song_id, pdf: r.pdf, title: req.title, instrument: req.instrument })
      setInstrument(req.instrument)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const reset = () => {
    jobIdRef.current = null
    setJob(null)
    setRoi(null)
    setSaved(null)
    window.history.replaceState(null, "", window.location.pathname)
  }

  const hasVideo = !!job && job.width > 0 && !["queued", "downloading", "preparing"].includes(job.status)
  const step = !hasVideo ? 0 : job.status === "done" && reviewing ? 2 : 1

  if (saved) return <SavedCard saved={saved} onAnother={reset} />

  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-5xl font-medium sm:text-6xl">New song</h1>
        <ol className="flex flex-wrap gap-2">
          {STEPS.map((label, i) => (
            <li
              key={label}
              aria-current={i === step ? "step" : undefined}
              className={cn(
                "flex h-10 items-center gap-2 rounded-full border border-foreground px-4 text-sm",
                i === step && "bg-foreground text-background",
                i < step && "bg-sun",
              )}
            >
              {i < step ? <Check className="size-3.5" /> : <Spark className="size-3" />}
              {label}
            </li>
          ))}
        </ol>
      </div>

      {job && ACTIVE.has(job.status) && (
        <StatusBar job={job} />
      )}
      {job?.status === "error" && (
        <p className="rounded-[1.25rem] border border-destructive bg-destructive/5 px-5 py-4 text-destructive">{job.message}</p>
      )}

      {step === 0 && (
        <SourceStep
          busy={starting || (!!job && ACTIVE.has(job.status))}
          onUrl={(url) => start(() => api.createJob(url))}
          onFile={(file) => start(() => api.uploadJob(file))}
        />
      )}

      {step === 1 && job && (
        <div className="grid gap-5">
          <div className="flex flex-wrap items-center gap-4">
            <p className="font-heading text-2xl">{job.title || "Your video"}</p>
            <Rule className="min-w-8" />
            <p className="text-sm text-muted-foreground">
              Frame the {instrument === "guitar" ? "tabs" : "sheet music"} only — leave out the keyboard, player controls and timer.
            </p>
          </div>
          <RoiEditor job={job} roi={roi} onChange={setRoi} />
          {settings && <AdvancedSettings value={settings} onChange={setSettings} />}
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" className="h-12 rounded-full border-foreground px-5" onClick={reset}>
              <ArrowLeft data-icon="inline-start" /> Different video
            </Button>
            {job.status === "done" && (
              <Button variant="outline" className="h-12 rounded-full border-foreground px-5" onClick={() => setReviewing(true)}>
                Back to results
              </Button>
            )}
            <Button
              className="ml-auto h-12 gap-3 rounded-full px-7 text-base"
              disabled={!roi || job.status === "processing"}
              onClick={process}
            >
              {job.status === "processing" ? <Loader2 className="animate-spin" /> : null}
              {job.status === "done" ? "Extract again" : "Extract score"}
              <ArrowRight />
            </Button>
          </div>
        </div>
      )}

      {step === 2 && job && (
        <div className="grid gap-5">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" className="rounded-full border-foreground" onClick={() => setReviewing(false)}>
              <ArrowLeft data-icon="inline-start" /> Adjust score area
            </Button>
            <p className="text-sm text-muted-foreground">{job.message}</p>
          </div>
          <ReviewStep
            key={job.id + job.systems.length}
            job={job}
            defaultInstrument={instrument}
            defaultClean={settings?.clean_output !== false}
            saving={saving}
            onSave={save}
          />
        </div>
      )}
    </div>
  )
}

function StatusBar({ job }: { job: Job }) {
  const determinate = job.status === "downloading" || job.status === "processing"
  return (
    <div className="grid gap-3 rounded-[1.5rem] border border-foreground bg-sand px-5 py-4">
      <div className="flex items-center gap-3 text-sm">
        <Loader2 className="size-4 animate-spin" />
        <span className="font-medium">{job.message || "Working…"}</span>
        {determinate && <span className="ml-auto font-heading tabular-nums">{Math.round(job.progress * 100)}%</span>}
      </div>
      <Progress value={determinate ? job.progress * 100 : null} className="[&_[data-slot=progress-indicator]]:bg-flame" />
    </div>
  )
}

function SavedCard({ saved, onAnother }: { saved: Saved; onAnother: () => void }) {
  return (
    <div className="grid place-items-center gap-6 rounded-[2rem] border border-foreground bg-sand px-6 py-16 text-center">
      <span className="grid size-16 place-items-center rounded-full border border-foreground bg-sun">
        <Check className="size-7" />
      </span>
      <div className="grid gap-2">
        <h1 className="text-4xl font-medium sm:text-5xl">“{saved.title}” is in your {saved.instrument} songbook</h1>
        <p className="text-muted-foreground">
          Your PDF is ready to print.
          {saved.instrument === "piano" && " The notes are being read in the background so you can play the song back."}
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <a href={saved.pdf} className={cn(buttonVariants(), "h-12 gap-3 rounded-full px-7 text-base")}>
          Download PDF <Download />
        </a>
        {saved.instrument === "piano" && (
          <Link href={`/song/${saved.songId}`} className={cn(buttonVariants({ variant: "outline" }), "h-12 rounded-full border-foreground bg-sun px-6 text-base")}>
            Open player
          </Link>
        )}
        <Link href="/" className={cn(buttonVariants({ variant: "outline" }), "h-12 rounded-full border-foreground px-6 text-base")}>
          Open songbook
        </Link>
        <Button variant="ghost" className="h-12 rounded-full px-6 text-base" onClick={onAnother}>
          Add another song
        </Button>
      </div>
    </div>
  )
}
