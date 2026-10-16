// Minimal typings for the parts of Verovio (https://www.verovio.org) used by the score player.
declare module "verovio/wasm" {
  const createVerovioModule: () => Promise<unknown>
  export default createVerovioModule
}

declare module "verovio/esm" {
  export interface TimemapEntry {
    tstamp: number
    qstamp: number
    on?: string[]
    off?: string[]
    tempo?: number
    measureOn?: string
  }

  export class VerovioToolkit {
    constructor(module: unknown)
    setOptions(options: Record<string, unknown>): void
    loadData(data: string): boolean
    getPageCount(): number
    renderToSVG(page?: number, xmlDeclaration?: boolean): string
    renderToMIDI(): string
    renderToTimemap(options?: Record<string, unknown>): TimemapEntry[]
    getElementAttr(id: string): Record<string, string>
    getMIDIValuesForElement(id: string): { pitch?: number; time?: number; duration?: number }
    getElementsAtTime(ms: number): { notes: string[]; page: number; measure: string }
    getLog(): string
  }
}
