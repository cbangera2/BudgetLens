import { useMemo } from "react"

import { usePreference, writePreference } from "@/lib/preference"

import type { CashFlowView } from "./cashflow-flow"

export const CASHFLOW_VIEW_KEY = "budgetlens.cashflow.view.v1"

function parse(raw: string | null): { hidden: string[]; expandOther: boolean } {
  try {
    const value: unknown = JSON.parse(raw ?? "")
    const stored = typeof value === "object" && value !== null ? value : {}
    const hidden: unknown = "hidden" in stored ? stored.hidden : []
    return {
      hidden: Array.isArray(hidden)
        ? hidden.filter((key): key is string => typeof key === "string")
        : [],
      expandOther: "expandOther" in stored && stored.expandOther === true,
    }
  } catch {
    return { hidden: [], expandOther: false }
  }
}

/** Which diagram items the user hid, remembered on this device. */
export function useCashFlowView() {
  const raw = usePreference(CASHFLOW_VIEW_KEY)
  return useMemo(() => {
    const stored = parse(raw)
    const view: CashFlowView = { hidden: new Set(stored.hidden), expandOther: stored.expandOther }
    const save = (hidden: readonly string[], expandOther: boolean) =>
      writePreference(
        CASHFLOW_VIEW_KEY,
        hidden.length === 0 && !expandOther ? null : JSON.stringify({ hidden, expandOther }),
      )
    return {
      view,
      setShown: (key: string, shown: boolean) =>
        save(
          shown ? stored.hidden.filter((entry) => entry !== key) : [...stored.hidden, key],
          stored.expandOther,
        ),
      setExpandOther: (expandOther: boolean) => save(stored.hidden, expandOther),
      reset: () => save([], false),
    }
  }, [raw])
}
