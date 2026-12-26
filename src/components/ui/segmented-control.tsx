import { Button } from "@/components/ui/button"
import { cn } from "@/lib/cn"

export interface Segment<T extends string | number> {
  value: T
  label: string
}

/** A row of buttons where one choice is active: periods, ranges, windows. */
export function SegmentedControl<T extends string | number>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  /** Names the group for screen readers. */
  label: string
  options: readonly Segment<T>[]
  /** Null or a value outside the options leaves nothing pressed. */
  value: T | null
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <fieldset
      className={cn(
        "flex w-fit max-w-full flex-wrap rounded-lg border bg-muted/50 p-0.5",
        className,
      )}
    >
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <Button
          key={option.value}
          type="button"
          size="sm"
          variant="ghost"
          aria-pressed={value === option.value}
          className="aria-pressed:bg-background aria-pressed:shadow-sm pointer-coarse:h-11"
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </fieldset>
  )
}
