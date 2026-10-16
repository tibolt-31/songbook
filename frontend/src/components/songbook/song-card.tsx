"use client"

import Link from "next/link"
import { Download, ExternalLink, Loader2, MoreHorizontal, Music4, Pencil, RotateCcw, Trash2 } from "lucide-react"

import { Spark } from "@/components/brand"
import { Button, buttonVariants } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { api, type Song } from "@/lib/api"
import { cn } from "@/lib/utils"

const dateFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" })

export function SongCard({
  song,
  selected,
  onSelect,
  onRename,
  onDelete,
  onReadNotes,
}: {
  song: Song
  selected: boolean
  onSelect: (selected: boolean) => void
  onRename: () => void
  onDelete: () => void
  onReadNotes: () => void
}) {
  return (
    <article
      className={cn(
        "group flex flex-col overflow-hidden rounded-[1.75rem] border border-foreground bg-sand transition-shadow",
        selected && "ring-3 ring-flame",
      )}
    >
      <div className="relative border-b border-foreground bg-white">
        {/* eslint-disable-next-line @next/next/no-img-element -- dynamic API image */}
        <img
          src={api.songLineUrl(song.id, 0)}
          alt={`First line of ${song.title}`}
          loading="lazy"
          className="h-28 w-full object-cover object-top"
        />
        <label className="absolute top-3 left-3 flex items-center gap-2 rounded-full border border-foreground bg-sheet px-2.5 py-1 text-xs">
          <Checkbox checked={selected} onCheckedChange={onSelect} aria-label={`Select ${song.title}`} />
          Select
        </label>
      </div>

      <div className="flex flex-1 flex-col gap-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-xl leading-tight font-medium">{song.title}</h3>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon" className="-mt-1 -mr-2 rounded-full" />}
              aria-label="Song actions"
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onRename}>
                <Pencil /> Rename
              </DropdownMenuItem>
              {song.url && (
                <DropdownMenuItem onClick={() => window.open(song.url, "_blank", "noopener")}>
                  <ExternalLink /> Open video
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={onDelete}>
                <Trash2 /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <ul className="flex flex-wrap gap-2 text-xs">
          <li className="flex items-center gap-1.5 rounded-full border border-foreground px-2.5 py-1">
            <Spark className="size-3" /> {song.n_systems} lines
          </li>
          <li className="rounded-full border border-foreground px-2.5 py-1">
            {song.n_pages} page{song.n_pages === 1 ? "" : "s"}
          </li>
          <li className="rounded-full px-1 py-1 text-muted-foreground">{dateFmt.format(new Date(song.created_at))}</li>
        </ul>

        <div className="mt-auto grid gap-2">
          {song.instrument === "piano" && <PlayerLink song={song} onReadNotes={onReadNotes} />}
          <a
            href={api.songPdfUrl(song.id)}
            className={cn(buttonVariants(), "h-10 justify-between rounded-full pr-1.5 pl-5")}
          >
            Download PDF
            <span className="grid size-7 place-items-center rounded-full bg-sheet text-foreground">
              <Download className="size-3.5" />
            </span>
          </a>
        </div>
      </div>
    </article>
  )
}

function PlayerLink({ song, onReadNotes }: { song: Song; onReadNotes: () => void }) {
  const pill = "flex h-10 items-center justify-between rounded-full border border-foreground pr-1.5 pl-5 text-sm font-medium"
  if (song.omr_status === "done") {
    return (
      <Link href={`/song/${song.id}`} className={cn(pill, "bg-sun hover:bg-sun/70")}>
        Play &amp; explore notes
        <span className="grid size-7 place-items-center rounded-full bg-foreground text-background">
          <Music4 className="size-3.5" />
        </span>
      </Link>
    )
  }
  if (song.omr_status === "queued" || song.omr_status === "running") {
    return (
      <Link href={`/song/${song.id}`} className={cn(pill, "text-muted-foreground")}>
        Reading the notes…
        <Loader2 className="mr-1.5 size-4 animate-spin" />
      </Link>
    )
  }
  return (
    <button type="button" onClick={onReadNotes} className={cn(pill, "hover:bg-sun")} title={song.omr_message || undefined}>
      {song.omr_status === "error" ? "Notes failed — try again" : "Read the notes for playback"}
      <span className="grid size-7 place-items-center rounded-full bg-foreground text-background">
        {song.omr_status === "error" ? <RotateCcw className="size-3.5" /> : <Music4 className="size-3.5" />}
      </span>
    </button>
  )
}
