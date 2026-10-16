import type { Metadata } from "next"
import { Suspense } from "react"
import { Loader2 } from "lucide-react"

import { SongPlayer } from "@/components/player/song-player"

export const metadata: Metadata = { title: "Song — Scorecap" }

export default function SongPage({ params }: PageProps<"/song/[id]">) {
  // params are runtime data with Cache Components: resolve them inside Suspense
  return (
    <Suspense
      fallback={
        <div className="flex items-center gap-3 rounded-[1.5rem] border border-foreground bg-sand px-5 py-6">
          <Loader2 className="size-5 animate-spin" /> Loading song…
        </div>
      }
    >
      {params.then(({ id }) => (
        <SongPlayer id={Number(id)} />
      ))}
    </Suspense>
  )
}
