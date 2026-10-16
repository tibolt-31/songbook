import { cn } from "@/lib/utils"

/** Four-point orange spark used as a bullet throughout the UI (as in the reference design). */
export function Spark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-4 shrink-0", className)}>
      <path
        d="M12 1.5 14.6 9.4 22.5 12 14.6 14.6 12 22.5 9.4 14.6 1.5 12 9.4 9.4Z"
        className="fill-flame stroke-foreground"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 24" aria-hidden className={cn("h-5 w-auto", className)}>
      {/* three beamed notes */}
      <path d="M6 4 L28 1 L28 6 L6 9 Z" className="fill-foreground" />
      <rect x="6" y="6" width="3" height="13" className="fill-foreground" />
      <rect x="16" y="4.5" width="3" height="13" className="fill-foreground" />
      <rect x="25" y="3" width="3" height="13" className="fill-foreground" />
      <ellipse cx="5" cy="19.5" rx="4" ry="3.2" className="fill-foreground" />
      <ellipse cx="15" cy="18" rx="4" ry="3.2" className="fill-foreground" />
      <ellipse cx="24" cy="16.5" rx="4" ry="3.2" className="fill-flame stroke-foreground" strokeWidth="1.2" />
    </svg>
  )
}

/** Thin horizontal rule, used as a decorative spacer inside pills and cards. */
export function Rule({ className }: { className?: string }) {
  return <span aria-hidden className={cn("h-px flex-1 bg-foreground", className)} />
}
