import { cn } from "@/lib/cn"

/** A labelled figure; place inside a `dl`. */
export function StatTile({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("text-sm font-semibold break-words tabular-nums sm:text-xl", tone)}>
        {value}
      </dd>
    </div>
  )
}
