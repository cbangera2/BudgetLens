import { useLiveQuery } from "dexie-react-hooks"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { repositories } from "@/db/repositories"
import { AUTO_CATEGORY, P2P_CATEGORY, TRANSIT_CATEGORY } from "@/domain/categorize"
import {
  CATEGORY_COLORS,
  CATEGORY_ICONS,
  categoryName,
  cssColor,
  isCategoryIcon,
} from "@/domain/category-style"

import { CategoryIcon } from "./category-icon"
import { setCategoryStyle, useCategoryStyles } from "./store"

const CUSTOM = "custom"

export function CategorySettings() {
  const { styles, styleFor } = useCategoryStyles()
  // The colour inputs read computed theme colours, so re-read them when those change.
  const [, setThemeRevision] = useState(0)
  useEffect(() => {
    const observer = new MutationObserver(() => setThemeRevision((value) => value + 1))
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    })
    return () => observer.disconnect()
  }, [])
  const used = useLiveQuery(async () => {
    const [transactions, budgets] = await Promise.all([
      repositories.transactions.list(),
      repositories.budgets.list(),
    ])
    return [...transactions, ...budgets].map((row) => categoryName(row.category))
  }, [])
  const names = [
    ...new Set([
      ...(used ?? []),
      ...Object.keys(styles),
      AUTO_CATEGORY,
      P2P_CATEGORY,
      TRANSIT_CATEGORY,
    ]),
  ].toSorted((left, right) => left.localeCompare(right))

  return (
    <Card>
      <CardHeader>
        <CardTitle>Categories</CardTitle>
        <CardDescription>Colour and icon used wherever a category appears.</CardDescription>
      </CardHeader>
      <CardContent>
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Edit {names.length} categories
          </summary>
          <ul className="mt-3 divide-y">
            {names.map((name) => {
              const style = styleFor(name)
              const custom = style.color.startsWith("#")
              return (
                <li key={name} className="flex flex-wrap items-center gap-2 py-2">
                  <CategoryIcon category={name} />
                  <span className="min-w-32 flex-1 truncate text-sm font-medium">{name}</span>
                  <select
                    aria-label={`Colour for ${name}`}
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm capitalize"
                    value={custom ? CUSTOM : style.color}
                    onChange={(event) => {
                      if (event.target.value !== CUSTOM) {
                        setCategoryStyle(name, { ...style, color: event.target.value })
                      }
                    }}
                  >
                    {CATEGORY_COLORS.map((color) => (
                      <option key={color} value={color}>
                        {color}
                      </option>
                    ))}
                    {custom && <option value={CUSTOM}>custom</option>}
                  </select>
                  <input
                    type="color"
                    aria-label={`Custom colour for ${name}`}
                    className="h-9 w-10 rounded-lg border border-input bg-background p-1"
                    value={custom ? style.color : resolvedHex(cssColor(style.color))}
                    onChange={(event) =>
                      setCategoryStyle(name, { ...style, color: event.target.value })
                    }
                  />
                  <select
                    aria-label={`Icon for ${name}`}
                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                    value={style.icon}
                    onChange={(event) => {
                      const icon = event.target.value
                      if (isCategoryIcon(icon)) setCategoryStyle(name, { ...style, icon })
                    }}
                  >
                    {CATEGORY_ICONS.map((icon) => (
                      <option key={icon} value={icon}>
                        {icon.replaceAll("-", " ")}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={!Object.hasOwn(styles, name)}
                    aria-label={`Reset ${name}`}
                    onClick={() => setCategoryStyle(name, null)}
                  >
                    Reset
                  </Button>
                </li>
              )
            })}
          </ul>
        </details>
      </CardContent>
    </Card>
  )
}

/** The colour input needs hex; read the theme colour's current value. */
function resolvedHex(color: string): string {
  const name = /^var\((--[\w-]+)\)$/.exec(color)?.[1]
  if (!name || typeof document === "undefined") return "#888888"
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return /^#[\da-f]{6}$/i.test(value) ? value : "#888888"
}
