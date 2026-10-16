import type { Metadata } from "next"

import { NewSongWizard } from "@/components/new-song/new-song-wizard"

export const metadata: Metadata = { title: "New song — Scorecap" }

export default function NewSongPage() {
  return <NewSongWizard />
}
