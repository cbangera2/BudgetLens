import {
  createBrowserHistory,
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
} from "@tanstack/react-router"

import { AppShell } from "@/app/app-shell"
import { NotFoundPage } from "@/app/not-found"
import { DEFAULT_IMPORT_LIMITS } from "@/features/imports/types"
import { SETTINGS_SECTION_IDS, type SettingsSection } from "@/features/settings/sections"
import { isNativeCapacitorSync } from "@/lib/isNative"
import { isTauriSync } from "@/lib/isTauri"

const rootRoute = createRootRoute({ component: AppShell })

const routes = [
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: lazyRouteComponent(() => import("@/routes/index"), "OverviewPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/review",
    component: lazyRouteComponent(() => import("@/routes/review"), "ReviewPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/net-worth",
    component: lazyRouteComponent(() => import("@/routes/net-worth"), "NetWorthPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/transactions",
    component: lazyRouteComponent(() => import("@/routes/transactions"), "TransactionsPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/transactions/$transactionId",
    component: lazyRouteComponent(
      () => import("@/routes/transaction-detail"),
      "TransactionDetailPage",
    ),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/groups",
    component: lazyRouteComponent(() => import("@/routes/groups"), "GroupsPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/groups/$groupId",
    component: lazyRouteComponent(() => import("@/routes/group-detail"), "GroupDetailPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/trips",
    component: lazyRouteComponent(() => import("@/routes/trips"), "TripsPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/trips/$tripId",
    component: lazyRouteComponent(() => import("@/routes/trip-detail"), "TripDetailPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/budgets",
    component: lazyRouteComponent(() => import("@/routes/budgets"), "BudgetsPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/tax-summary",
    component: lazyRouteComponent(() => import("@/routes/tax-summary"), "TaxSummaryPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/bills",
    component: lazyRouteComponent(() => import("@/routes/bills"), "BillsPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/imports",
    // `?from=<link>` (repeatable) offers those files for import.
    validateSearch: (search: Record<string, unknown>): { from?: string[] } => {
      const from = [search["from"]].flat().filter((link) => typeof link === "string")
      return from.length > 0 ? { from: from.slice(0, DEFAULT_IMPORT_LIMITS.maxFiles) } : {}
    },
    component: lazyRouteComponent(() => import("@/routes/imports"), "ImportsPage"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings",
    validateSearch: (search: Record<string, unknown>): { section?: SettingsSection } => {
      const section = SETTINGS_SECTION_IDS.find((id) => id === search["section"])
      return section ? { section } : {}
    },
    component: lazyRouteComponent(() => import("@/routes/settings"), "SettingsPage"),
  }),
]

const routeTree = rootRoute.addChildren(routes)

// Keep router base in sync with Vite `base` (import.meta.env.BASE_URL).
// "/BudgetLens/" -> "/BudgetLens", "/" -> "/"
// Embedded shells (Tauri desktop binary on a custom protocol, Capacitor iOS
// shell on capacitor://localhost) have no server history fallback: hash
// history with base "/". Gated on runtime detection so one dist/ serves
// web + desktop + iOS.
const embedded = isTauriSync() || isNativeCapacitorSync()
const rawBase = import.meta.env.BASE_URL
const basepath = embedded ? "/" : rawBase.replace(/\/$/, "") || "/"
const history = embedded ? createHashHistory() : createBrowserHistory()

export const router = createRouter({
  routeTree,
  basepath,
  history,
  defaultNotFoundComponent: NotFoundPage,
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
