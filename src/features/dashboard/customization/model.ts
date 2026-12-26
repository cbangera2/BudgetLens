import { arrayMove } from "@dnd-kit/sortable"

import {
  DASHBOARD_MODULE_IDS,
  isDashboardModuleId,
  type DashboardModuleId,
  type DashboardModuleSpan,
} from "./catalog"

export const DASHBOARD_CUSTOMIZATION_STORAGE_KEY = "budgetlens.dashboard.customization.v2"

export interface DashboardCustomization {
  version: 3
  order: DashboardModuleId[]
  hidden: DashboardModuleId[]
  removed: DashboardModuleId[]
  /** Width chosen per module, where it differs from the catalog. */
  spans?: Partial<Record<DashboardModuleId, DashboardModuleSpan>>
}

/** Modules that start hidden, to keep the first screen about the essentials. */
const HIDDEN_BY_DEFAULT: readonly DashboardModuleId[] = [
  "forecast",
  "insights",
  "customCharts",
  "totals",
  "budgetGoals",
  "imports",
  "netWorth",
  "yearReview",
]

// The default order before version 3, when every module was shown.
const PREVIOUS_DEFAULT_ORDER = [
  "metrics",
  "customCharts",
  "categories",
  "totals",
  "monthlyTrends",
  "transactions",
  "budgetGoals",
  "imports",
  "netWorth",
  "yearReview",
].join()

export const defaultDashboardCustomization: DashboardCustomization = {
  version: 3,
  order: [...DASHBOARD_MODULE_IDS],
  hidden: [...HIDDEN_BY_DEFAULT],
  removed: [],
}

function uniqueModuleIds(value: unknown): DashboardModuleId[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter(isDashboardModuleId))]
}

export function normalizeDashboardCustomization(value: unknown): DashboardCustomization {
  if (!value || typeof value !== "object") return defaultDashboardCustomization
  const candidate = value as Partial<Omit<DashboardCustomization, "version">> & {
    version?: number
  }
  // A layout saved by version 2 that was never changed moves to the new default.
  if (
    candidate.version === 2 &&
    !candidate.hidden?.length &&
    !candidate.removed?.length &&
    candidate.order?.join() === PREVIOUS_DEFAULT_ORDER
  ) {
    return defaultDashboardCustomization
  }
  const removed = uniqueModuleIds(candidate.removed)
  const ordered = uniqueModuleIds(candidate.order).filter((id) => !removed.includes(id))
  const order = [
    ...ordered,
    ...DASHBOARD_MODULE_IDS.filter((id) => !removed.includes(id) && !ordered.includes(id)),
  ]
  // Layouts saved before the cash flow diagram get it near the top, not last.
  if (!ordered.includes("cashflow") && !removed.includes("cashflow")) {
    order.splice(order.indexOf("cashflow"), 1)
    order.splice(order.indexOf("metrics") + 1, 0, "cashflow")
  }
  // Layouts saved before Safe to spend was a module keep it beside the metrics.
  if (!ordered.includes("safeToSpend") && !removed.includes("safeToSpend")) {
    order.splice(order.indexOf("safeToSpend"), 1)
    order.splice(order.indexOf("metrics") + 1, 0, "safeToSpend")
  }
  const hidden = uniqueModuleIds(candidate.hidden).filter(
    (id) => !removed.includes(id) && order.includes(id),
  )
  const spans = Object.fromEntries(
    Object.entries(candidate.spans ?? {}).filter(
      ([id, span]) => isDashboardModuleId(id) && (span === "half" || span === "full"),
    ),
  )
  return {
    version: 3,
    order,
    hidden,
    removed,
    ...(Object.keys(spans).length > 0 ? { spans } : {}),
  }
}

export function moveDashboardModule(
  customization: DashboardCustomization,
  id: DashboardModuleId,
  direction: -1 | 1,
): DashboardCustomization {
  const from = customization.order.indexOf(id)
  const to = from + direction
  if (from < 0 || to < 0 || to >= customization.order.length) return customization
  return { ...customization, order: arrayMove(customization.order, from, to) }
}

export function reorderDashboardModules(
  customization: DashboardCustomization,
  activeId: DashboardModuleId,
  overId: DashboardModuleId,
): DashboardCustomization {
  const from = customization.order.indexOf(activeId)
  const to = customization.order.indexOf(overId)
  if (from < 0 || to < 0 || from === to) return customization
  return { ...customization, order: arrayMove(customization.order, from, to) }
}

export function setDashboardModuleVisibility(
  customization: DashboardCustomization,
  id: DashboardModuleId,
  visible: boolean,
): DashboardCustomization {
  if (!customization.order.includes(id)) return customization
  return {
    ...customization,
    hidden: visible
      ? customization.hidden.filter((moduleId) => moduleId !== id)
      : [...new Set([...customization.hidden, id])],
  }
}

export function removeDashboardModule(
  customization: DashboardCustomization,
  id: DashboardModuleId,
): DashboardCustomization {
  return {
    ...customization,
    order: customization.order.filter((moduleId) => moduleId !== id),
    hidden: customization.hidden.filter((moduleId) => moduleId !== id),
    removed: [...new Set([...customization.removed, id])],
  }
}

export function addDashboardModule(
  customization: DashboardCustomization,
  id: DashboardModuleId,
): DashboardCustomization {
  if (!customization.removed.includes(id) && customization.order.includes(id)) return customization
  return {
    ...customization,
    order: [...customization.order.filter((moduleId) => moduleId !== id), id],
    hidden: customization.hidden.filter((moduleId) => moduleId !== id),
    removed: customization.removed.filter((moduleId) => moduleId !== id),
  }
}
