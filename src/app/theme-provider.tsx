import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState } from "react"

import { usePreference, writePreference } from "@/lib/preference"

type Theme = "light" | "dark" | "system"

export type ColorTheme = "neutral" | "classic"

export const COLOR_THEME_KEY = "budgetlens.color-theme.v1"

interface ThemeContextValue {
  theme: Theme
  setTheme: (theme: Theme) => void
  colorTheme: ColorTheme
  setColorTheme: (theme: ColorTheme) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)
const storageKey = "budgetlens-theme"

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => {
    const stored = window.localStorage.getItem(storageKey)
    return stored === "light" || stored === "dark" || stored === "system" ? stored : "system"
  })

  const colorTheme: ColorTheme =
    usePreference(COLOR_THEME_KEY) === "neutral" ? "neutral" : "classic"

  // A layout effect, so children reading theme colours in effects see the new values.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = colorTheme
  }, [colorTheme])

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const applyTheme = () => {
      const resolved = theme === "system" ? (media.matches ? "dark" : "light") : theme
      document.documentElement.classList.toggle("dark", resolved === "dark")
      document.documentElement.style.colorScheme = resolved
    }
    applyTheme()
    media.addEventListener("change", applyTheme)
    window.localStorage.setItem(storageKey, theme)
    return () => media.removeEventListener("change", applyTheme)
  }, [theme])

  const value = useMemo(
    () => ({
      theme,
      setTheme,
      colorTheme,
      setColorTheme: (next: ColorTheme) => writePreference(COLOR_THEME_KEY, next),
    }),
    [theme, colorTheme],
  )
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const value = useContext(ThemeContext)
  if (!value) throw new Error("useTheme must be used within ThemeProvider")
  return value
}
