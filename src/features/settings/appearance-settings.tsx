import { Laptop, Moon, Sun } from "lucide-react"

import { NAVIGATION, useNavigationPreference } from "@/app/navigation"
import { useTheme } from "@/app/theme-provider"
import { ALWAYS_SHOWN_ROUTES, MOBILE_TAB_COUNT } from "@/components/mobile/tabs"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/cn"
import { useDensity, type Density } from "@/lib/density"
import { usePrivacy } from "@/lib/money"

const COLOR_THEMES = [
  {
    value: "neutral",
    label: "Neutral",
    description: "Plain greys with muted chart colours.",
    swatches: ["#171717", "#a993dc", "#93b896", "#e091a5"],
  },
  {
    value: "classic",
    label: "Classic",
    description: "The original blue-tinted look with a green accent.",
    swatches: ["#171a24", "#2fbf85", "#818cf8", "#fbbf24"],
  },
] as const

const themes = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Laptop },
] as const

const DENSITIES: readonly { value: Density; label: string; description: string }[] = [
  { value: "comfortable", label: "Comfortable", description: "Room to breathe." },
  { value: "compact", label: "Compact", description: "More rows on screen." },
]

const choice = (selected: boolean) =>
  cn(
    "flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
    selected && "border-primary bg-accent",
  )

export function AppearanceSettings() {
  const { theme, setTheme, colorTheme, setColorTheme } = useTheme()
  const { density, setDensity } = useDensity()
  const privacy = usePrivacy()

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <fieldset className="grid gap-2 sm:grid-cols-3">
            <legend className="mb-1 text-sm font-medium">Theme</legend>
            {themes.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={theme === value}
                onClick={() => setTheme(value)}
                className={choice(theme === value)}
              >
                <Icon className="size-4" aria-hidden="true" />
                {label}
              </button>
            ))}
          </fieldset>
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-medium">Colour theme</legend>
            {COLOR_THEMES.map(({ value, label, description, swatches }) => (
              <button
                key={value}
                type="button"
                aria-pressed={colorTheme === value}
                onClick={() => setColorTheme(value)}
                className={cn(choice(colorTheme === value), "grid gap-1")}
              >
                <span className="flex items-center justify-between gap-2">
                  {label}
                  <span className="flex gap-1" aria-hidden="true">
                    {swatches.map((color) => (
                      <span
                        key={color}
                        className="size-4 rounded-full border"
                        style={{ background: color }}
                      />
                    ))}
                  </span>
                </span>
                <span className="text-xs font-normal text-muted-foreground">{description}</span>
              </button>
            ))}
          </fieldset>
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-medium">Density</legend>
            {DENSITIES.map(({ value, label, description }) => (
              <button
                key={value}
                type="button"
                aria-pressed={density === value}
                onClick={() => setDensity(value)}
                className={cn(choice(density === value), "grid gap-0.5")}
              >
                {label}
                <span className="text-xs font-normal text-muted-foreground">{description}</span>
              </button>
            ))}
          </fieldset>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={privacy.hidden} onChange={privacy.toggle} />
            Privacy mode: hide amounts and blur names
          </label>
        </CardContent>
      </Card>
      <NavigationSettings />
    </>
  )
}

function NavigationSettings() {
  const { preference, save, reset } = useNavigationPreference()

  return (
    <Card>
      <CardHeader>
        <CardTitle>Navigation</CardTitle>
        <CardDescription>
          Hidden pages stay in More and the command palette. Phones show {MOBILE_TAB_COUNT} tabs.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="py-2 text-left font-medium">Page</th>
              <th className="w-20 py-2 font-medium">Sidebar</th>
              <th className="w-20 py-2 font-medium">Phone tab</th>
            </tr>
          </thead>
          <tbody>
            {NAVIGATION.map(({ to, label }) => {
              const tab = preference.tabs.includes(to)
              return (
                <tr key={to} className="border-b last:border-0">
                  <th scope="row" className="py-1 text-left font-normal">
                    {label}
                  </th>
                  <td className="text-center">
                    {to === "/tax-summary" ? null : (
                      <input
                        type="checkbox"
                        className="size-4"
                        aria-label={`Show ${label} in the sidebar`}
                        checked={!preference.hidden.includes(to)}
                        disabled={ALWAYS_SHOWN_ROUTES.includes(to)}
                        onChange={(event) =>
                          save({
                            ...preference,
                            hidden: event.target.checked
                              ? preference.hidden.filter((route) => route !== to)
                              : [...preference.hidden, to],
                          })
                        }
                      />
                    )}
                  </td>
                  <td className="text-center">
                    <input
                      type="checkbox"
                      className="size-4"
                      aria-label={`Use ${label} as a phone tab`}
                      checked={tab}
                      // One tab must remain, and no more than fit.
                      disabled={
                        tab
                          ? preference.tabs.length === 1
                          : preference.tabs.length >= MOBILE_TAB_COUNT
                      }
                      onChange={(event) =>
                        save({
                          ...preference,
                          tabs: event.target.checked
                            ? [...preference.tabs, to]
                            : preference.tabs.filter((route) => route !== to),
                        })
                      }
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-self-start"
          onClick={reset}
        >
          Reset navigation
        </Button>
      </CardContent>
    </Card>
  )
}
