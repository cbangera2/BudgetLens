import { useMemo } from "react"

import {
  categoryStyle,
  cssColor,
  parseCategoryStyles,
  type CategoryStyle,
  type CategoryStyles,
} from "@/domain/category-style"
import { readPreference, usePreference, writePreference } from "@/lib/preference"

export const CATEGORY_STYLES_KEY = "budgetlens.category-styles.v1"

function parse(raw: string | null): CategoryStyles {
  if (!raw) return {}
  try {
    return parseCategoryStyles(JSON.parse(raw))
  } catch {
    return {}
  }
}

export function readCategoryStyles(): CategoryStyles {
  return parse(readPreference(CATEGORY_STYLES_KEY))
}

export function writeCategoryStyles(styles: CategoryStyles): void {
  writePreference(
    CATEGORY_STYLES_KEY,
    Object.keys(styles).length === 0 ? null : JSON.stringify(styles),
  )
}

/** Set one category's style, or pass null to go back to its default. */
export function setCategoryStyle(name: string, style: CategoryStyle | null): void {
  const next = readCategoryStyles()
  if (style) next[name] = style
  else delete next[name]
  writeCategoryStyles(next)
}

export function useCategoryStyles() {
  const raw = usePreference(CATEGORY_STYLES_KEY)
  return useMemo(() => {
    const styles = parse(raw)
    const styleFor = (category: string | null | undefined) => categoryStyle(category, styles)
    return {
      styles,
      styleFor,
      colorFor: (category: string | null | undefined) => cssColor(styleFor(category).color),
    }
  }, [raw])
}
