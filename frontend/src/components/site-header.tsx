"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Suspense } from "react"
import { Plus } from "lucide-react"

import { Logo, Rule } from "@/components/brand"
import { InstrumentSwitch } from "@/components/instrument-switch"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

const NAV = [
  { href: "/", label: "Songbook" },
  { href: "/new", label: "New song" },
  { href: "/#how-it-works", label: "How it works" },
]

/** Nav links; the active one is highlighted. usePathname() is runtime URL data, so with
 *  Cache Components it renders inside <Suspense> (the fallback is the same links, unhighlighted). */
function NavLinks() {
  return <Links active={usePathname()} />
}

function Links({ active }: { active: string | null }) {
  return (
    <>
      {NAV.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={cn(
            "underline-offset-4 hover:underline",
            active === item.href && "font-semibold underline decoration-flame decoration-2",
          )}
        >
          {item.label}
        </Link>
      ))}
    </>
  )
}

export function SiteHeader() {
  return (
    <header className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[2rem] border border-foreground bg-sand px-5 py-2.5 md:rounded-full">
      <Link href="/" className="flex items-center gap-2.5 font-heading text-lg font-semibold">
        <Logo />
        Scorecap
      </Link>
      <Rule className="hidden max-w-16 lg:block" />
      <nav className="order-last flex w-full gap-5 text-sm md:order-none md:w-auto">
        <Suspense fallback={<Links active={null} />}>
          <NavLinks />
        </Suspense>
      </nav>
      <Rule className="hidden max-w-16 lg:block" />
      <div className="ml-auto flex items-center gap-2">
        <InstrumentSwitch />
        <Link
          href="/new"
          className={cn(
            buttonVariants(),
            "h-9 rounded-full border-foreground bg-sun px-4 text-foreground hover:bg-sun/70",
          )}
        >
          <Plus data-icon="inline-start" />
          <span className="hidden sm:inline">Add song</span>
        </Link>
      </div>
    </header>
  )
}
