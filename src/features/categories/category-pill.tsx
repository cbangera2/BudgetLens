import { ChevronDown } from "lucide-react"

import { AUTO_CATEGORY, P2P_CATEGORY, TRANSIT_CATEGORY } from "@/domain/categorize"
import { categoryName, UNCATEGORIZED } from "@/domain/category-style"
import { cn } from "@/lib/cn"

import { CategoryIcon, tint } from "./category-icon"
import { useCategoryStyles } from "./store"

const FILTER_VALUE = "__filter__"
const NONE_VALUE = "__uncategorized__"

/**
 * Category shown as a coloured pill that doubles as its own editor: a native
 * select sits invisibly on top, so touch and keyboard get the system picker.
 */
export function CategoryPill({
  category,
  label,
  options,
  onChange,
  onFilter,
  className,
}: {
  category: string | null
  /** Accessible name, e.g. "Category for Example Market". */
  label: string
  options: readonly string[]
  onChange: (category: string | null) => void
  onFilter?: (category: string) => void
  className?: string
}) {
  const { colorFor } = useCategoryStyles()
  const name = categoryName(category)
  const choices = [
    ...new Set([...options, AUTO_CATEGORY, P2P_CATEGORY, TRANSIT_CATEGORY, category ?? ""]),
  ].filter((choice) => choice && choice !== UNCATEGORIZED)
  const color = colorFor(category)
  return (
    <span
      data-row-action
      className={cn(
        "relative inline-flex max-w-full items-center gap-1 rounded-full border py-0.5 pr-1.5 pl-0.5 text-xs font-medium focus-within:ring-2 focus-within:ring-ring",
        className,
      )}
      style={{ background: tint(color, 10), borderColor: tint(color, 35) }}
    >
      <CategoryIcon category={category} className="size-4 [&>svg]:size-2.5" />
      <span className="truncate" aria-hidden="true">
        {name}
      </span>
      <ChevronDown className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
      <select
        aria-label={label}
        className="absolute inset-0 cursor-pointer opacity-0"
        value={category && category !== UNCATEGORIZED ? category : NONE_VALUE}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          const value = event.target.value
          if (value === FILTER_VALUE) onFilter?.(name)
          else onChange(value === NONE_VALUE ? null : value)
        }}
      >
        {onFilter && <option value={FILTER_VALUE}>Show only {name}</option>}
        {choices.toSorted().map((choice) => (
          <option key={choice} value={choice}>
            {choice}
          </option>
        ))}
        <option value={NONE_VALUE}>{UNCATEGORIZED}</option>
      </select>
    </span>
  )
}
