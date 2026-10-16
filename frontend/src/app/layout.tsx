import type { Metadata } from "next"
import { DM_Sans, Space_Grotesk } from "next/font/google"

import { SiteHeader } from "@/components/site-header"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { InstrumentProvider } from "@/lib/instrument"
import "./globals.css"

const display = Space_Grotesk({ variable: "--font-display", subsets: ["latin"] })
const body = DM_Sans({ variable: "--font-body", subsets: ["latin"] })

export const metadata: Metadata = {
  title: "Scorecap — score videos to printable songbooks",
  description: "Turn piano and guitar tutorial videos into clean PDF sheet music and keep them in your songbooks.",
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} h-full antialiased`}>
      <body className="min-h-full">
        <InstrumentProvider>
          <TooltipProvider>
            <div className="mx-auto max-w-7xl px-3 py-4 sm:px-6 sm:py-8">
              <div className="rounded-[2rem] bg-sheet p-4 shadow-[0_1px_0_rgba(0,0,0,0.04)] sm:p-8">
                <SiteHeader />
                <main className="pt-8 sm:pt-12">{children}</main>
              </div>
            </div>
            <Toaster position="bottom-center" />
          </TooltipProvider>
        </InstrumentProvider>
      </body>
    </html>
  )
}
