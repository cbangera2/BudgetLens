import { useEffect } from "react"

import { usePreference, writePreference } from "@/lib/preference"

export const DENSITY_KEY = "budgetlens.density.v1"

export type Density = "comfortable" | "compact"

export function useDensity() {
  const density: Density = usePreference(DENSITY_KEY) === "compact" ? "compact" : "comfortable"
  return {
    density,
    setDensity: (next: Density) =>
      writePreference(DENSITY_KEY, next === "compact" ? "compact" : null),
  }
}

/** Puts the chosen density on the document, where the stylesheet reads it. */
export function useApplyDensity() {
  const { density } = useDensity()
  useEffect(() => {
    document.documentElement.dataset.density = density
  }, [density])
}
