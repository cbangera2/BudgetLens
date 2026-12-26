import {
  BarChart3,
  CalendarDays,
  FileText,
  Inbox,
  Landmark,
  Layers,
  Plane,
  ReceiptText,
  Settings,
  Target,
  Upload,
} from "lucide-react"

import {
  DEFAULT_TAB_ROUTES,
  normalizeNavigationPreference,
  serializeNavigationPreference,
  type NavigationPreference,
} from "@/components/mobile/tabs"
import { usePreference, writePreference } from "@/lib/preference"

export const NAVIGATION_GROUPS = ["Track", "Plan", "Tidy up"] as const

export const NAVIGATION = [
  { to: "/", label: "Overview", icon: BarChart3, group: "Track" },
  { to: "/transactions", label: "Transactions", icon: ReceiptText, group: "Track" },
  { to: "/net-worth", label: "Net worth", icon: Landmark, group: "Track" },
  { to: "/budgets", label: "Budgets", icon: Target, group: "Plan" },
  { to: "/bills", label: "Bills", icon: CalendarDays, group: "Plan" },
  { to: "/groups", label: "Groups", icon: Layers, group: "Plan" },
  { to: "/trips", label: "Trips", icon: Plane, group: "Plan" },
  { to: "/review", label: "Review", icon: Inbox, group: "Tidy up" },
  { to: "/imports", label: "Imports", icon: Upload, group: "Tidy up" },
  // Reached from the Transactions menu, More, and the command palette.
  { to: "/tax-summary", label: "Tax", icon: FileText, group: null },
  { to: "/settings", label: "Settings", icon: Settings, group: null },
] as const

export type NavigationRoute = (typeof NAVIGATION)[number]["to"]

export const NAVIGATION_KEY = "budgetlens.navigation.v1"

/** Which destinations are hidden and which four are phone tabs. */
export function useNavigationPreference() {
  const raw = usePreference(NAVIGATION_KEY)
  const preference = normalizeNavigationPreference(
    raw,
    NAVIGATION.map((item) => item.to),
  )
  return {
    preference,
    save: (next: NavigationPreference) =>
      writePreference(NAVIGATION_KEY, serializeNavigationPreference(next)),
    reset: () => writePreference(NAVIGATION_KEY, null),
  }
}

export { DEFAULT_TAB_ROUTES }
