/**
 * Mobile tab-bar membership: four chosen destinations plus "More", which holds
 * everything else, so every destination stays at most two taps away.
 *
 * Membership is expressed as route paths so `app/navigation.ts` keeps owning
 * the labels and icons and this module only splits them.
 */

export const MOBILE_TAB_COUNT = 4

export const DEFAULT_TAB_ROUTES: readonly string[] = [
  "/",
  "/transactions",
  "/budgets",
  "/net-worth",
]

/** Settings holds the controls that bring hidden destinations back. */
export const ALWAYS_SHOWN_ROUTES: readonly string[] = ["/", "/settings"]

export interface NavigationPreference {
  hidden: string[]
  tabs: string[]
}

export function normalizeNavigationPreference(
  raw: string | null,
  routes: readonly string[],
): NavigationPreference {
  let value: unknown = null
  try {
    value = JSON.parse(raw ?? "null")
  } catch {
    // A damaged preference falls back to the defaults.
  }
  const list = (key: "hidden" | "tabs"): string[] => {
    if (typeof value !== "object" || value === null || !(key in value)) return []
    const found: unknown = Reflect.get(value, key)
    if (!Array.isArray(found)) return []
    return [
      ...new Set(
        found.filter((item): item is string => typeof item === "string" && routes.includes(item)),
      ),
    ]
  }
  const chosen = list("tabs").slice(0, MOBILE_TAB_COUNT)
  return {
    hidden: list("hidden").filter((route) => !ALWAYS_SHOWN_ROUTES.includes(route)),
    tabs: chosen.length > 0 ? chosen : [...DEFAULT_TAB_ROUTES],
  }
}

export function serializeNavigationPreference(preference: NavigationPreference): string {
  return JSON.stringify(preference)
}

export interface MobileTabSplit<T extends { to: string }> {
  primary: T[]
  more: T[]
}

/**
 * Split a navigation array into visible tabs and overflow-sheet entries.
 * Order follows the input array; everything not chosen falls through to `more`
 * so it stays reachable rather than silently dropping off.
 */
export function splitNavigation<T extends { to: string }>(
  navigation: readonly T[],
  tabs: readonly string[] = DEFAULT_TAB_ROUTES,
): MobileTabSplit<T> {
  const chosen = new Set(tabs)
  return {
    primary: navigation.filter((item) => chosen.has(item.to)),
    more: navigation.filter((item) => !chosen.has(item.to)),
  }
}
