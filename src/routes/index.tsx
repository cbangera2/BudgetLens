import { CashflowForecastSection } from "@/features/cashflow/cashflow-forecast-section"
import { DashboardPage } from "@/features/dashboard/dashboard-page"
import { StaleDataNudge } from "@/features/dashboard/stale-nudge-banner"
import { InsightsSection } from "@/features/insights/insights-section"
import { SafeToSpendSection } from "@/features/safe-to-spend/safe-to-spend-section"
import { usePrivacy } from "@/lib/money"

export function OverviewPage() {
  usePrivacy()
  return (
    <DashboardPage
      notice={<StaleDataNudge />}
      extraModules={{
        safeToSpend: <SafeToSpendSection />,
        forecast: <CashflowForecastSection />,
        insights: <InsightsSection />,
      }}
    />
  )
}
