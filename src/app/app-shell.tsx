import { Link, Outlet } from "@tanstack/react-router"
import { Eye, EyeOff, MessageCircle, Moon, PanelLeftClose, PanelLeftOpen, Sun } from "lucide-react"
import { useEffect, useState } from "react"

import { NAVIGATION, NAVIGATION_GROUPS, useNavigationPreference } from "@/app/navigation"
import { ReviewBadge } from "@/app/review-badge"
import { useTheme } from "@/app/theme-provider"
import { MobileTabs } from "@/components/mobile/mobile-tabs"
import { useIsCoarsePointer } from "@/components/mobile/use-media-query"
import { Button } from "@/components/ui/button"
import { AssistantPanel } from "@/features/assistant/assistant-panel"
import { ASSISTANT_OPEN_KEY } from "@/features/assistant/provider"
import { DemoBanner } from "@/features/demo/demo-banner"
import { ensureDemoData } from "@/features/demo/demo-seed"
import { ASSISTANT_OPEN_EVENT } from "@/features/palette/assistant-bridge"
import { PaycheckRunner } from "@/features/paycheck/paycheck-runner"
import { AppLockGate } from "@/features/security/app-lock-gate"
import { isServerMode } from "@/features/self-hosted/mode"
import { useCanEdit } from "@/features/self-hosted/role"
import { SelfHostedBanner } from "@/features/self-hosted/self-hosted-banner"
import { UpdateBanner } from "@/features/updates/update-banner"
import { useApplyDensity } from "@/lib/density"
import { usePrivacy } from "@/lib/money"

export const SIDEBAR_PREFERENCE_KEY = "budgetlens.sidebar.v1"

export function readSidebarPreference(storage: Pick<Storage, "getItem">): boolean {
  try {
    const value = storage.getItem(SIDEBAR_PREFERENCE_KEY)
    if (value === null) return false

    const parsed: unknown = JSON.parse(value)
    return typeof parsed === "object" && parsed !== null && "collapsed" in parsed
      ? parsed.collapsed === true
      : false
  } catch {
    return false
  }
}

export function readAssistantOpenPreference(storage: Pick<Storage, "getItem">): boolean {
  try {
    return storage.getItem(ASSISTANT_OPEN_KEY) === "open"
  } catch {
    return false
  }
}

export function AppShell() {
  const { theme, setTheme } = useTheme()
  const privacy = usePrivacy()
  useApplyDensity()
  const { preference } = useNavigationPreference()
  const canEdit = useCanEdit()

  useEffect(() => {
    document.documentElement.dataset.privacy = privacy.hidden ? "on" : "off"
  }, [privacy.hidden])
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    readSidebarPreference(window.localStorage),
  )
  const [assistantOpen, setAssistantOpen] = useState(() =>
    readAssistantOpenPreference(window.localStorage),
  )
  const coarsePointer = useIsCoarsePointer()

  useEffect(() => {
    if (coarsePointer) document.documentElement.dataset.coarsePointer = "true"
    else delete document.documentElement.dataset.coarsePointer
  }, [coarsePointer])

  useEffect(() => {
    window.localStorage.setItem(
      SIDEBAR_PREFERENCE_KEY,
      JSON.stringify({ collapsed: sidebarCollapsed }),
    )
  }, [sidebarCollapsed])

  useEffect(() => {
    try {
      window.localStorage.setItem(ASSISTANT_OPEN_KEY, assistantOpen ? "open" : "closed")
    } catch {
      // Private-mode storage may throw; the panel just defaults to closed.
    }
  }, [assistantOpen])

  useEffect(() => {
    // The server's copy is never seeded with demo data.
    if (!isServerMode()) void ensureDemoData()
  }, [])

  // Command palette bridge: open the assistant (optionally with a preset
  // question the palette prefills itself). Panel internals are untouched.
  useEffect(() => {
    const handler = () => setAssistantOpen(true)
    window.addEventListener(ASSISTANT_OPEN_EVENT, handler)
    return () => window.removeEventListener(ASSISTANT_OPEN_EVENT, handler)
  }, [])

  const sidebarToggleLabel = sidebarCollapsed ? "Expand navigation" : "Collapse navigation"

  return (
    <AppLockGate>
      <div className="flex min-h-svh flex-col bg-background text-foreground">
        <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-(--shell-max) items-center justify-between px-4 sm:h-16 sm:px-6">
            <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight">
              <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground">
                B
              </span>
              <span>BudgetLens</span>
            </Link>
            <div className="flex items-center gap-1">
              {!assistantOpen && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Open assistant"
                  title="Ask about your finances"
                  onClick={() => setAssistantOpen(true)}
                >
                  <MessageCircle className="size-5" aria-hidden="true" />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                aria-label="Hide amounts"
                aria-pressed={privacy.hidden}
                title={privacy.hidden ? "Show amounts" : "Hide amounts"}
                onClick={privacy.toggle}
              >
                {privacy.hidden ? (
                  <EyeOff className="size-5" aria-hidden="true" />
                ) : (
                  <Eye className="size-5" aria-hidden="true" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Toggle color theme"
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              >
                <Sun className="hidden size-5 dark:block" aria-hidden="true" />
                <Moon className="size-5 dark:hidden" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </header>
        <UpdateBanner />
        <SelfHostedBanner />
        {/* Background writers run only where edits are made. */}
        {canEdit ? <PaycheckRunner /> : null}
        <DemoBanner />
        <div
          className={`mx-auto grid w-full max-w-(--shell-max) flex-1 content-start gap-8 px-4 pt-4 pb-24 transition-[grid-template-columns] sm:px-6 sm:pt-6 lg:gap-6 lg:py-6 ${
            sidebarCollapsed ? "lg:grid-cols-[3rem_1fr]" : "lg:grid-cols-[11rem_1fr]"
          }`}
        >
          {/*
            Single Primary landmark on every viewport. On `lg` it flows as the
            sidebar; below `lg` it pins to the viewport bottom and hosts the
            tab bar (5 tabs + More sheet), keeping all 7 destinations reachable.
          */}
          <nav
            aria-label="Primary"
            className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:sticky lg:top-22 lg:z-auto lg:self-start lg:border-t-0 lg:bg-transparent lg:pb-0 lg:backdrop-blur-none"
          >
            <div className="hidden lg:block">
              {[...NAVIGATION_GROUPS, null].map((group) => {
                const items = NAVIGATION.filter(
                  (item) =>
                    item.group === group &&
                    item.to !== "/tax-summary" &&
                    !preference.hidden.includes(item.to),
                )
                if (items.length === 0) return null
                return (
                  <div key={group ?? "app"} className={group ? "mb-3" : "border-t pt-2"}>
                    {group && !sidebarCollapsed ? (
                      <p className="px-2.5 pb-1 text-xs text-muted-foreground">{group}</p>
                    ) : null}
                    <ul
                      className="flex flex-col gap-0.5"
                      {...(group ? { "aria-label": group } : {})}
                    >
                      {items.map(({ to, label, icon: Icon }) => (
                        <li key={to}>
                          <Link
                            to={to}
                            activeOptions={{ exact: to === "/" }}
                            aria-label={sidebarCollapsed ? label : undefined}
                            title={sidebarCollapsed ? label : undefined}
                            className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background [&.active]:bg-accent [&.active]:text-foreground ${
                              sidebarCollapsed ? "justify-center" : ""
                            }`}
                          >
                            <Icon className="size-4 shrink-0" aria-hidden="true" />
                            <span className={sidebarCollapsed ? "sr-only" : undefined}>
                              {label}
                            </span>
                            {to === "/review" && !sidebarCollapsed ? <ReviewBadge /> : null}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
              <Button
                variant="ghost"
                size="icon"
                className={`mt-2 flex ${sidebarCollapsed ? "mx-auto" : ""}`}
                aria-label={sidebarToggleLabel}
                title={sidebarToggleLabel}
                aria-expanded={!sidebarCollapsed}
                onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="size-4" aria-hidden="true" />
                ) : (
                  <PanelLeftClose className="size-4" aria-hidden="true" />
                )}
              </Button>
            </div>
            <MobileTabs navigation={NAVIGATION} tabs={preference.tabs} />
          </nav>
          <main id="main-content" className="min-w-0">
            <Outlet />
          </main>
        </div>
        {assistantOpen && <AssistantPanel onClose={() => setAssistantOpen(false)} />}
      </div>
    </AppLockGate>
  )
}
