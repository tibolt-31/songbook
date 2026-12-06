// Typed client for the Python backend. All calls go through the Next.js
// /api proxy (src/app/api/[...path]/route.ts), so the browser only talks to one origin.

export type Instrument = "piano" | "guitar"
export const INSTRUMENTS: Instrument[] = ["piano", "guitar"]

export type Roi = [number, number, number, number]

export type JobStatus = "queued" | "downloading" | "preparing" | "ready" | "processing" | "done" | "error"

export interface SystemInfo {
  index: number
  t: number
  page: number
  width: number
  height: number
}

export interface Job {
  id: string
  status: JobStatus
  progress: number
  message: string
  title: string
  source_url: string
  duration: number
  width: number
  height: number
  auto_roi: Roi | null
  roi: Roi | null
  systems: SystemInfo[]
  debug: boolean
}

export interface Song {
  id: number
  title: string
  url: string
  created_at: string
  n_systems: number
  n_pages: number
  instrument: Instrument
  /** note recognition (piano): none | queued | running | done | error */
  omr_status: OmrStatus
  omr_message: string
}

export type OmrStatus = "none" | "queued" | "running" | "done" | "error"

export type Stats = Record<Instrument, { songs: number; lines: number; pages: number }>

export type Settings = Record<string, number | boolean | string>

export class ApiError extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, { cache: "no-store", ...init })
  if (!res.ok) {
    let msg = res.statusText
    try {
      const body = await res.json()
      msg = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail ?? body)
    } catch {}
    throw new ApiError(msg || `Request failed (${res.status})`)
  }
  return (res.headers.get("content-type")?.includes("json") ? res.json() : res) as Promise<T>
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
})

export const api = {
  config: () => request<Settings>("/config"),
  stats: () => request<Stats>("/stats"),
  songs: (instrument: Instrument) => request<Song[]>(`/songs?instrument=${instrument}`),
  song: (id: number) => request<Song>(`/songs/${id}`),
  runOmr: (id: number) => request<Song>(`/songs/${id}/omr`, { method: "POST" }),
  scoreUrl: (id: number) => `/api/songs/${id}/score.musicxml`,
  renameSong: (id: number, title: string) =>
    request<{ ok: true }>(`/songs/${id}`, { ...json({ title }), method: "PATCH" }),
  deleteSong: (id: number) => request<{ ok: true }>(`/songs/${id}`, { method: "DELETE" }),
  songPdfUrl: (id: number) => `/api/songs/${id}/pdf`,
  songLineUrl: (id: number, n: number) => `/api/songs/${id}/lines/${n}.png`,
  exportSongbook: async (title: string, songIds: number[]): Promise<Blob> => {
    const res = await request<Response>("/songbook", json({ title, song_ids: songIds }))
    return res.blob()
  },

  createJob: (url: string) => request<Job>("/jobs", json({ url })),
  uploadJob: (file: File) => {
    const fd = new FormData()
    fd.append("file", file)
    return request<Job>("/jobs/upload", { method: "POST", body: fd })
  },
  job: (id: string) => request<Job>(`/jobs/${id}`),
  frameUrl: (id: string, t: number) => `/api/jobs/${id}/frame?t=${t.toFixed(2)}`,
  process: (id: string, roi: Roi, settings: Settings) => request<Job>(`/jobs/${id}/process`, json({ roi, settings })),
  systemUrl: (id: string, index: number, clean: boolean) =>
    `/api/jobs/${id}/systems/${index}.png?variant=${clean ? "clean" : "color"}`,
  debugUrl: (id: string) => `/api/jobs/${id}/debug.zip`,
  finalize: (id: string, body: { title: string; keep: number[]; clean: boolean; instrument: Instrument }) =>
    request<{ song_id: number; pdf: string }>(`/jobs/${id}/finalize`, json(body)),
}

export function formatTime(seconds: number) {
  const t = Math.max(0, Math.round(seconds))
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
