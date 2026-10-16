"use client"

import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, Download, FileMusic, Loader2, Pause, Play, RotateCcw, Square, Volume2 } from "lucide-react"
import { toast } from "sonner"

import { Rule, Spark } from "@/components/brand"
import { NotePanel } from "@/components/player/note-panel"
import { PianoEngine } from "@/components/player/piano-engine"
import { PianoKeyboard } from "@/components/player/piano-keyboard"
import { keySignatureName, loadScore, type NoteInfo, type Score } from "@/components/player/score-model"
import { Button, buttonVariants } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { api, downloadBlob, formatTime, type Song } from "@/lib/api"
import { cn } from "@/lib/utils"

export function SongPlayer({ id }: { id: number }) {
  const [song, setSong] = useState<Song | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  // load the song, and keep polling while its notes are being read
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = () =>
      api.song(id).then(
        (s) => {
          if (cancelled) return
          setSong(s)
          if (s.omr_status === "queued" || s.omr_status === "running") timer = setTimeout(load, 3000)
        },
        (e: Error) => !cancelled && setError(e.message),
      )
    load()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [id, version])

  if (error)
    return (
      <StatusCard
        title="This song couldn't be loaded"
        text={error}
        action={
          <Button
            className="h-11 rounded-full px-5"
            onClick={() => {
              setError(null)
              setVersion((v) => v + 1)
            }}
          >
            <RotateCcw data-icon="inline-start" /> Retry
          </Button>
        }
      />
    )
  if (!song) return <Loading label="Loading song…" />

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-2">
          <Link href="/" className="flex items-center gap-1.5 text-sm hover:underline">
            <ArrowLeft className="size-4" /> {song.instrument === "piano" ? "Piano" : "Guitar"} songbook
          </Link>
          <h1 className="max-w-3xl text-4xl leading-tight font-medium sm:text-5xl">{song.title}</h1>
        </div>
        <a href={api.songPdfUrl(song.id)} className={cn(buttonVariants({ variant: "outline" }), "h-10 rounded-full border-foreground px-4")}>
          <Download data-icon="inline-start" /> PDF
        </a>
      </div>

      {song.instrument !== "piano" ? (
        <StatusCard title="Playback is available for piano songs" text="Guitar tabs aren't read note by note yet." />
      ) : song.omr_status === "done" ? (
        <Tabs defaultValue="score" className="gap-4">
          <TabsList className="h-11 rounded-full border border-foreground bg-sand p-1">
            <TabsTrigger value="score" className="rounded-full px-4 data-active:bg-foreground data-active:text-background">
              Recognised score
            </TabsTrigger>
            <TabsTrigger value="original" className="rounded-full px-4 data-active:bg-foreground data-active:text-background">
              Original lines
            </TabsTrigger>
          </TabsList>
          <TabsContent value="score" keepMounted>
            <ScorePlayer song={song} onRetry={() => api.runOmr(song.id).then(() => setVersion((v) => v + 1))} />
          </TabsContent>
          <TabsContent value="original">
            <OriginalLines song={song} />
          </TabsContent>
        </Tabs>
      ) : song.omr_status === "queued" || song.omr_status === "running" ? (
        <StatusCard
          busy
          title="Reading the notes…"
          text={`${song.omr_message || "Recognising every note of the score."} This page updates by itself.`}
        />
      ) : (
        <StatusCard
          title={song.omr_status === "error" ? "The notes couldn't be read" : "Notes not read yet"}
          text={
            song.omr_status === "error"
              ? song.omr_message
              : "Scorecap can read the notes of this score so you can play it back and look up every note."
          }
          action={
            <Button
              className="h-11 rounded-full px-5"
              onClick={() =>
                api.runOmr(song.id).then(
                  () => setVersion((v) => v + 1),
                  (e: Error) => toast.error(e.message),
                )
              }
            >
              <FileMusic data-icon="inline-start" /> {song.omr_status === "error" ? "Try again" : "Read the notes"}
            </Button>
          }
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------- player

function ScorePlayer({ song, onRetry }: { song: Song; onRetry: () => void }) {
  const [score, setScore] = useState<Score | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selected, setSelected] = useState<NoteInfo[]>([])
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(0)
  const [bpm, setBpm] = useState<number | null>(null)
  const [sounding, setSounding] = useState<Set<number>>(new Set())
  const [follow, setFollow] = useState(true)
  const engine = useMemo(() => new PianoEngine(), [])
  const container = useRef<HTMLDivElement>(null)
  const activeIds = useRef<string[]>([])

  useEffect(() => {
    let cancelled = false
    fetch(api.scoreUrl(song.id), { cache: "no-store" })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error("Couldn't download the recognised score."))))
      .then(loadScore)
      .then(
        (s) => !cancelled && setScore(s),
        (e: Error) => !cancelled && setLoadError(e.message),
      )
    return () => {
      cancelled = true
      engine.dispose()
    }
  }, [song.id, engine])

  const tempo = bpm ?? score?.baseTempo ?? 120
  const scale = (score?.baseTempo ?? 120) / tempo

  // ---- highlighting
  const markNotes = useCallback((cls: string, ids: string[]) => {
    const root = container.current
    if (!root) return
    root.querySelectorAll(`g.note.${cls}`).forEach((el) => el.classList.remove(cls))
    ids.forEach((id) => root.querySelector(`[id="${CSS.escape(id)}"]`)?.classList.add(cls))
  }, [])

  useEffect(() => markNotes("is-selected", selected.map((n) => n.id)), [selected, markNotes])

  // ---- playback loop (UI side: cursor, sounding keys, auto-stop)
  useEffect(() => {
    if (!playing || !score) return
    let raf = 0
    const frame = () => {
      const t = engine.position()
      setPosition(t)
      const active = score.notes.filter((n) => n.time <= t && t < n.time + n.duration)
      const ids = active.map((n) => n.id)
      if (ids.join() !== activeIds.current.join()) {
        activeIds.current = ids
        markNotes("is-playing", ids)
        setSounding(new Set(active.map((n) => n.midi)))
        if (follow && ids[0]) {
          container.current?.querySelector(`[id="${CSS.escape(ids[0])}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" })
        }
      }
      if (t > score.length + 300) {
        engine.stop()
        setPlaying(false)
        setPosition(0)
        markNotes("is-playing", [])
        setSounding(new Set())
        return
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [playing, score, engine, follow, markNotes])

  const play = async (from = position) => {
    if (!score) return
    try {
      await engine.play(score.notes, from, scale)
      setPlaying(true)
      if (engine.sound === "synth") toast.message("Piano samples unavailable — using a simple synth sound.")
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const pause = () => {
    engine.pause()
    setPlaying(false)
    setPosition(engine.position())
  }
  const stop = () => {
    engine.stop()
    setPlaying(false)
    setPosition(0)
    activeIds.current = []
    markNotes("is-playing", [])
    setSounding(new Set())
  }
  const changeTempo = (v: number) => {
    setBpm(v)
    if (engine.playing && score) {
      const at = engine.position()
      engine.play(score.notes, at, (score.baseTempo ?? 120) / v)
    }
  }

  // ---- clicking notes
  const onScoreClick = (e: React.MouseEvent) => {
    if (!score) return
    const target = e.target as Element
    const note = target.closest("g.note")
    const chord = target.closest("g.chord")
    const els = note ? [note] : chord ? Array.from(chord.querySelectorAll("g.note")) : []
    const infos = els.map((el) => score.info(el.id, el)).filter((n): n is NoteInfo => !!n)
    if (!infos.length) return
    infos.sort((a, b) => b.midi - a.midi)
    setSelected(infos)
    engine.preview(infos.map((n) => n.midi)).catch(() => {})
  }

  if (loadError)
    return (
      <StatusCard
        title="The recognised score couldn't be displayed"
        text={loadError}
        action={
          <Button className="h-11 rounded-full px-5" onClick={onRetry}>
            <RotateCcw data-icon="inline-start" /> Read the notes again
          </Button>
        }
      />
    )
  if (!score) return <Loading label="Engraving the score…" />

  return (
    <div className="grid gap-4">
      {/* transport */}
      <div className="sticky top-2 z-20 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[1.5rem] border border-foreground bg-sand px-4 py-3">
        <Button
          onClick={() => (playing ? pause() : play())}
          className="h-11 gap-2 rounded-full px-6 text-base"
          aria-label={playing ? "Pause" : "Play"}
        >
          {playing ? <Pause /> : <Play />} {playing ? "Pause" : position > 0 ? "Resume" : "Play"}
        </Button>
        <Button variant="outline" size="icon-lg" className="rounded-full border-foreground" onClick={stop} aria-label="Stop">
          <Square />
        </Button>
        <span className="font-heading text-sm tabular-nums">
          {formatTime((position / 1000) * scale)} / {formatTime((score.length / 1000) * scale)}
        </span>
        <Rule className="hidden min-w-6 md:block" />
        <div className="flex min-w-56 flex-1 items-center gap-3 md:flex-none">
          <span className="text-sm whitespace-nowrap">
            ♩ = <b className="font-heading tabular-nums">{Math.round(tempo)}</b>
          </span>
          <Slider min={30} max={200} step={1} value={tempo} onValueChange={(v) => changeTempo(Array.isArray(v) ? v[0] : v)} aria-label="Tempo" />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} className="accent-flame" />
          Follow
        </label>
        <Button
          variant="outline"
          className="ml-auto rounded-full border-foreground"
          onClick={() => downloadBlob(score.midiFile(tempo), `${song.title}.mid`)}
        >
          <Download data-icon="inline-start" /> MIDI
        </Button>
        <a
          href={api.scoreUrl(song.id)}
          download={`${song.title}.musicxml`}
          className={cn(buttonVariants({ variant: "ghost" }), "rounded-full")}
        >
          MusicXML
        </a>
      </div>

      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Spark className="size-3" />
        Notes were read automatically and can contain mistakes — compare with the original lines tab.
        Key: {keySignatureName(score.fifths)}.
      </p>

      {/* score */}
      <div
        ref={container}
        onClick={onScoreClick}
        className="score-view grid gap-4 rounded-[1.5rem] border border-foreground bg-white p-3 sm:p-6"
      >
        {score.pages.map((svg, i) => (
          <div key={i} dangerouslySetInnerHTML={{ __html: svg }} />
        ))}
      </div>

      {/* note details + keyboard */}
      <div className="sticky bottom-2 z-20 grid gap-3 rounded-[1.5rem] border border-foreground bg-sheet p-3 shadow-[0_-8px_24px_rgba(0,0,0,0.06)]">
        <NotePanel
          notes={selected}
          fifths={score.fifths}
          onPlayFrom={(t) => {
            setPosition(t)
            play(t)
          }}
          onClear={() => setSelected([])}
        />
        <PianoKeyboard
          selected={selected.map((n) => n.midi)}
          sounding={sounding}
          onKey={(m) => engine.preview([m]).catch(() => {})}
        />
        <p className="flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground">
          <Volume2 className="size-3" /> Click a note in the score, or a key, to hear it.
        </p>
      </div>
    </div>
  )
}

function OriginalLines({ song }: { song: Song }) {
  return (
    <ol className="grid gap-2.5">
      {Array.from({ length: song.n_systems }, (_, i) => (
        <li key={i} className="overflow-hidden rounded-[1.25rem] border border-foreground bg-white">
          {/* eslint-disable-next-line @next/next/no-img-element -- dynamic API image */}
          <img src={api.songLineUrl(song.id, i)} alt={`Line ${i + 1}`} loading="lazy" className="block h-auto w-full" />
        </li>
      ))}
    </ol>
  )
}

function StatusCard({ title, text, busy, action }: { title: string; text: string; busy?: boolean; action?: React.ReactNode }) {
  return (
    <div className="grid place-items-center gap-4 rounded-[1.75rem] border border-foreground bg-sand px-6 py-14 text-center">
      <span className="grid size-14 place-items-center rounded-full border border-foreground bg-sun">
        {busy ? <Loader2 className="size-6 animate-spin" /> : <FileMusic className="size-6" />}
      </span>
      <p className="font-heading text-2xl">{title}</p>
      <p className="max-w-lg text-muted-foreground">{text}</p>
      {action}
    </div>
  )
}

function Loading({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 rounded-[1.5rem] border border-foreground bg-sand px-5 py-6">
      <Loader2 className="size-5 animate-spin" /> {label}
    </div>
  )
}
