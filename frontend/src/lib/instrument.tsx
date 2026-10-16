"use client"

import { createContext, useCallback, useContext, useSyncExternalStore } from "react"

import type { Instrument } from "@/lib/api"

const KEY = "scorecap.instrument"
const listeners = new Set<() => void>()

function read(): Instrument {
  try {
    return localStorage.getItem(KEY) === "guitar" ? "guitar" : "piano"
  } catch {
    return "piano"
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  window.addEventListener("storage", cb)
  return () => {
    listeners.delete(cb)
    window.removeEventListener("storage", cb)
  }
}

interface InstrumentCtx {
  instrument: Instrument
  setInstrument: (i: Instrument) => void
}

const Ctx = createContext<InstrumentCtx | null>(null)

/** The active songbook (piano or guitar), remembered per browser. */
export function InstrumentProvider({ children }: { children: React.ReactNode }) {
  const instrument = useSyncExternalStore(subscribe, read, () => "piano" as Instrument)
  const setInstrument = useCallback((i: Instrument) => {
    try {
      localStorage.setItem(KEY, i)
    } catch {}
    listeners.forEach((cb) => cb())
  }, [])
  return <Ctx.Provider value={{ instrument, setInstrument }}>{children}</Ctx.Provider>
}

export function useInstrument() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error("useInstrument must be used inside <InstrumentProvider>")
  return ctx
}
