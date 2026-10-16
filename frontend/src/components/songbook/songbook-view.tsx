"use client"

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { ArrowRight, ArrowUpRight, BookOpen, Search } from "lucide-react"
import { toast } from "sonner"

import { Rule, Spark } from "@/components/brand"
import { SongCard } from "@/components/songbook/song-card"
import { ConfirmDeleteDialog, TextPromptDialog } from "@/components/songbook/song-dialogs"
import { Button, buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { api, downloadBlob, type Instrument, type Song, type Stats } from "@/lib/api"
import { useInstrument } from "@/lib/instrument"
import { cn } from "@/lib/utils"

type Sort = "newest" | "title"

const COPY = {
  piano: {
    title: "Your piano songbook",
    blurb: "Every score you captured from piano tutorials: treble and bass staves, cleaned up and ready to print.",
  },
  guitar: {
    title: "Your guitar songbook",
    blurb: "Tabs and chord charts captured from guitar lessons, one tidy PDF per song and one book for all of them.",
  },
}

export function SongbookView() {
  const { instrument } = useInstrument()
  // remount per songbook so search, selection and the list start fresh
  return <Songbook key={instrument} instrument={instrument} />
}

function Songbook({ instrument }: { instrument: Instrument }) {
  const [songs, setSongs] = useState<Song[] | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [sort, setSort] = useState<Sort>("newest")
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [renaming, setRenaming] = useState<Song | null>(null)
  const [deleting, setDeleting] = useState<Song | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [exporting, setExporting] = useState(false)

  const [version, setVersion] = useState(0)
  const reload = () => setVersion((v) => v + 1)

  useEffect(() => {
    let cancelled = false
    Promise.all([api.songs(instrument), api.stats()]).then(
      ([list, st]) => {
        if (cancelled) return
        setSongs(list)
        setStats(st)
        setError(null)
      },
      (e: Error) => {
        if (cancelled) return
        setError(e.message)
        setSongs([])
      },
    )
    return () => {
      cancelled = true
    }
  }, [instrument, version])

  // refresh while any song's notes are being read, so cards update by themselves
  const reading = songs?.some((s) => s.omr_status === "queued" || s.omr_status === "running")
  useEffect(() => {
    if (!reading) return
    const t = setInterval(reload, 4000)
    return () => clearInterval(t)
  }, [reading])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = (songs ?? []).filter((s) => !q || s.title.toLowerCase().includes(q))
    return sort === "title" ? [...list].sort((a, b) => a.title.localeCompare(b.title)) : list
  }, [songs, query, sort])

  const toggle = (id: number, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const exportIds = selected.size ? visible.filter((s) => selected.has(s.id)).map((s) => s.id) : visible.map((s) => s.id)
  const mine = stats?.[instrument]
  const copy = COPY[instrument]

  return (
    <div className="grid gap-14">
      {/* ---------------------------------------------------------------- hero */}
      <section className="grid items-start gap-8 lg:grid-cols-[1.15fr_1fr]">
        <div className="grid gap-6">
          <h1 className="text-5xl leading-[1.02] font-medium sm:text-6xl">
            {copy.title}
            <span className="ml-3 inline-flex translate-y-1 items-center align-middle">
              <span className="size-9 rounded-full border border-foreground bg-flame sm:size-11" />
              <span className="-ml-4 grid size-9 place-items-center rounded-full border border-foreground bg-sun sm:size-11">
                <Spark className="size-4" />
              </span>
            </span>
          </h1>
          <p className="max-w-xl text-muted-foreground">{copy.blurb}</p>
          <div className="flex flex-wrap items-center gap-2 sm:gap-0">
            <Link
              href="/new"
              className={cn(buttonVariants(), "z-10 h-12 gap-4 rounded-full px-7 text-base")}
            >
              Add a song <ArrowRight />
            </Link>
            <Button
              variant="outline"
              disabled={!visible.length}
              onClick={() => setExportOpen(true)}
              className="h-12 gap-3 sm:-ml-3 rounded-full border-foreground bg-sand pr-2 pl-7 text-base hover:bg-sun"
            >
              Export songbook
              <span className="grid size-8 place-items-center rounded-full bg-foreground text-background">
                <BookOpen className="size-4" />
              </span>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <StatCard
            className="col-span-2 sm:col-span-1"
            value={mine?.songs}
            label={`${instrument === "piano" ? "Piano" : "Guitar"} songs`}
            accent
          />
          <StatCard className="col-span-2 sm:col-span-1" value={mine?.lines} label="Lines of music captured" />
          <div className="col-span-2 flex items-center gap-4 rounded-[1.75rem] border border-foreground bg-sand px-5 py-4">
            <Spark />
            <Rule />
            <p className="text-sm">
              <span className="font-heading text-2xl font-medium">{mine?.pages ?? "–"}</span> printable pages
            </p>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------------- songs */}
      <section className="grid gap-6 border-t border-foreground pt-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-4xl font-medium sm:text-5xl">Songs</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search titles"
                aria-label="Search titles"
                className="h-10 w-56 rounded-full bg-sheet pl-10"
              />
            </div>
            {(["newest", "title"] as Sort[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSort(s)}
                aria-pressed={sort === s}
                className="flex h-10 items-center gap-2 rounded-full border border-foreground px-4 text-sm aria-pressed:bg-sun"
              >
                <Spark className="size-3" />
                {s === "newest" ? "Newest" : "A–Z"}
              </button>
            ))}
          </div>
        </div>

        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-full border border-foreground bg-sun px-5 py-2 text-sm">
            <span className="font-medium">{selected.size} selected for export</span>
            <Rule className="min-w-6" />
            <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
            <Button size="sm" className="rounded-full px-4" onClick={() => setExportOpen(true)}>
              Export selected
            </Button>
          </div>
        )}

        {error && (
          <p className="rounded-[1.25rem] border border-destructive px-5 py-4 text-destructive">
            Couldn&apos;t load the songbook: {error}
          </p>
        )}

        {songs === null ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-72 rounded-[1.75rem] bg-sand" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <EmptyState searching={!!query && !!songs.length} instrument={instrument} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((song) => (
              <SongCard
                key={song.id}
                song={song}
                selected={selected.has(song.id)}
                onSelect={(on) => toggle(song.id, on)}
                onRename={() => setRenaming(song)}
                onDelete={() => setDeleting(song)}
                onReadNotes={() => api.runOmr(song.id).then(reload, (e: Error) => toast.error(e.message))}
              />
            ))}
          </div>
        )}
      </section>

      <HowItWorks />

      <TextPromptDialog
        open={!!renaming}
        onOpenChange={(o) => !o && setRenaming(null)}
        title="Rename song"
        label="Title"
        initial={renaming?.title ?? ""}
        submitLabel="Save"
        onSubmit={async (title) => {
          if (!renaming) return
          try {
            await api.renameSong(renaming.id, title)
            setRenaming(null)
            reload()
          } catch (e) {
            toast.error((e as Error).message)
          }
        }}
      />

      <ConfirmDeleteDialog
        title={deleting?.title ?? ""}
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return
          try {
            await api.deleteSong(deleting.id)
            toast.success(`Deleted “${deleting.title}”`)
            toggle(deleting.id, false)
            setDeleting(null)
            reload()
          } catch (e) {
            toast.error((e as Error).message)
          }
        }}
      />

      <TextPromptDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        title="Export songbook"
        description={`${exportIds.length} song${exportIds.length === 1 ? "" : "s"} in the order shown, with a cover page and a clickable table of contents.`}
        label="Songbook title"
        initial={instrument === "piano" ? "My Piano Songbook" : "My Guitar Songbook"}
        submitLabel={exporting ? "Building PDF…" : "Download PDF"}
        busy={exporting}
        onSubmit={async (title) => {
          setExporting(true)
          try {
            downloadBlob(await api.exportSongbook(title, exportIds), `${title}.pdf`)
            setExportOpen(false)
          } catch (e) {
            toast.error((e as Error).message)
          } finally {
            setExporting(false)
          }
        }}
      />
    </div>
  )
}

function StatCard({ value, label, accent, className }: { value?: number; label: string; accent?: boolean; className?: string }) {
  return (
    <div className={cn("flex min-h-36 flex-col justify-between rounded-[1.75rem] border border-foreground p-5", accent ? "bg-sheet" : "bg-sand", className)}>
      <div className="flex items-start justify-between">
        <p className="font-heading text-5xl font-medium">{value ?? "–"}</p>
        {accent && (
          <Link
            href="/new"
            aria-label="Add a song"
            className="grid size-11 place-items-center rounded-full border border-foreground bg-sun transition-transform hover:rotate-45"
          >
            <ArrowUpRight className="size-5" />
          </Link>
        )}
      </div>
      <p className="text-sm">{label}</p>
    </div>
  )
}

function EmptyState({ searching, instrument }: { searching: boolean; instrument: string }) {
  return (
    <div className="grid place-items-center gap-4 rounded-[1.75rem] border border-dashed border-foreground bg-sand/50 px-6 py-14 text-center">
      <Spark className="size-7" />
      <p className="font-heading text-2xl">{searching ? "No songs match that search" : `Your ${instrument} songbook is empty`}</p>
      {!searching && (
        <>
          <p className="max-w-md text-muted-foreground">
            Paste a link to a tutorial video that shows the {instrument === "piano" ? "sheet music" : "tabs"} on screen and
            Scorecap turns it into a printable PDF.
          </p>
          <Link href="/new" className={cn(buttonVariants(), "h-11 rounded-full px-6")}>
            Add your first song <ArrowRight data-icon="inline-end" />
          </Link>
        </>
      )}
    </div>
  )
}

const STEPS = [
  ["Paste a link", "Any YouTube tutorial that shows the score or tabs on screen, or upload a video file."],
  ["Frame the score", "The score area is detected for you. Nudge the box to leave out the keyboard and player."],
  ["We read every page", "Cursor and highlights are ignored, every line is kept exactly once, in order."],
  ["Print & collect", "Review the lines, download the PDF, and bundle songs into one songbook."],
]

function HowItWorks() {
  return (
    <section id="how-it-works" className="grid scroll-mt-8 gap-6 border-t border-foreground pt-10">
      <h2 className="text-4xl font-medium sm:text-5xl">How it works</h2>
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="flex flex-col gap-3 rounded-[1.75rem] border border-foreground p-5">
            <div className="flex items-center gap-3">
              <Spark />
              <Rule />
              <span className="rounded-full border border-foreground px-2.5 text-xs">0{i + 1}</span>
            </div>
            <p className="font-heading text-xl font-medium">{title}</p>
            <p className="text-sm text-muted-foreground">{text}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}
