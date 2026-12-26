import { Select } from "@/components/ui/select"
import { cn } from "@/lib/cn"
import { DATE_PRESETS } from "@/lib/date-ranges"

const CUSTOM = "Custom"
const NO_EXTRA: readonly never[] = []

/** The range dropdown shared by every page that filters by date. */
export function DateRangeSelect<T extends string = never>({
  value,
  onChange,
  extra = NO_EXTRA,
  className,
}: {
  /** Null when the dates were picked by hand. */
  value: (typeof DATE_PRESETS)[number] | NoInfer<T> | null
  onChange: (value: (typeof DATE_PRESETS)[number] | NoInfer<T>) => void
  /** Choices listed ahead of the presets. */
  extra?: readonly T[]
  className?: string
}) {
  const choices = [...extra, ...DATE_PRESETS]
  return (
    <Select
      aria-label="Date range"
      className={cn("h-9 w-32", className)}
      value={value ?? CUSTOM}
      onValueChange={(next) => {
        const choice = choices.find((item) => item === next)
        if (choice) onChange(choice)
      }}
      options={[
        ...(value === null ? [{ value: CUSTOM, label: CUSTOM, disabled: true }] : []),
        ...choices.map((item) => ({ value: item, label: item })),
      ]}
    />
  )
}
