import { Link } from "@tanstack/react-router"
import { useLiveQuery } from "dexie-react-hooks"
import { Download, ShieldCheck, Trash2, Upload } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PageHeader, PageLayout } from "@/components/ui/page-header"
import { database } from "@/db/database"
import { repositories } from "@/db/repositories"
import { CategorySettings } from "@/features/categories/category-settings"
import { NotificationsSettingsCard } from "@/features/notifications/notifications-toggle"
import { PaycheckSettings } from "@/features/paycheck/paycheck-settings"
import { readAppLockMode, writeAppLockMode, type AppLockMode } from "@/features/security/app-lock"
import { isServerMode } from "@/features/self-hosted/mode"
import { useCanEdit } from "@/features/self-hosted/role"
import { downloadBackupWithNotice, ServerSettings } from "@/features/self-hosted/server-settings"
import { AboutCard } from "@/features/settings/about-card"
import { AppearanceSettings } from "@/features/settings/appearance-settings"
import { readAutoBackupEnabled, writeAutoBackupEnabled } from "@/features/settings/auto-backup"
import {
  type BackupPreview,
  clearAllData,
  createBackup,
  previewBackup,
  restoreBackup,
} from "@/features/settings/backup"
import { wipeBrowserData } from "@/features/settings/browser-data"
import { DesktopUpdateCard } from "@/features/settings/desktop-update-card"
import { ImportProfileSettings, RuleSettings } from "@/features/settings/rule-settings"
import { SETTINGS_SECTIONS, type SettingsSection } from "@/features/settings/sections"
import { SyncSettings } from "@/features/sync/sync-settings"
import { WebUpdateCard } from "@/features/updates/web-update-card"
import { cn } from "@/lib/cn"
import {
  backupFilename,
  checkBiometrics,
  isNative,
  shareBackupFile,
  type BiometricsStatus,
} from "@/lib/native"

function describeRestorePreview(preview: BackupPreview): string {
  const parts = [
    `${preview.counts.transactions} transactions`,
    `${preview.counts.wealth} wealth observations`,
    `${preview.counts.wealthBreakdown} breakdown snapshots`,
    `${preview.counts.wealthAccounts} account snapshots`,
    `${preview.counts.budgets} budgets`,
    `${preview.counts.transactionGroups} groups`,
    `${preview.counts.imports} import batches`,
  ]
  const exported = preview.exportedAt ? `Exported ${preview.exportedAt}. ` : ""
  return `${exported}Holds ${parts.join(", ")}.`
}

export function SettingsPage({ section = "appearance" }: { section?: SettingsSection }) {
  const [confirmation, setConfirmation] = useState("")
  const [isNativeShell] = useState(() => isNative())
  const [lockMode, setLockMode] = useState<AppLockMode>(() => readAppLockMode(window.localStorage))
  const [biometrics, setBiometrics] = useState<BiometricsStatus | null>(null)
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(() => {
    try {
      return readAutoBackupEnabled(window.localStorage, isNativeShell)
    } catch {
      return isNativeShell
    }
  })
  const [restoreName, setRestoreName] = useState<string | null>(null)
  const [restorePreview, setRestorePreview] = useState<BackupPreview | null>(null)
  const [restorePayload, setRestorePayload] = useState<unknown>(null)
  const [restoreConfirmation, setRestoreConfirmation] = useState("")
  const [restoreError, setRestoreError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [serverMode] = useState(() => isServerMode())
  const canEdit = useCanEdit()
  useEffect(() => {
    if (!isNativeShell) return () => undefined
    let cancelled = false
    void checkBiometrics().then((status) => {
      if (!cancelled) setBiometrics(status)
    })
    return () => {
      cancelled = true
    }
  }, [isNativeShell])
  const counts = useLiveQuery(async () => {
    const [transactions, wealth, wealthBreakdown, wealthAccounts, imports, groups] =
      await Promise.all([
        repositories.transactions.list(),
        repositories.wealth.list(),
        repositories.wealthBreakdown.list(),
        repositories.wealthAccounts.list(),
        repositories.imports.list(),
        repositories.transactionGroups.list({ includeArchived: true }),
      ])
    return {
      transactions: transactions.length,
      wealth: wealth.length,
      wealthBreakdown: wealthBreakdown.length,
      wealthAccounts: wealthAccounts.length,
      imports: imports.length,
      groups: groups.length,
    }
  }, [])

  async function downloadBackup() {
    setBusy(true)
    if (serverMode) {
      await downloadBackupWithNotice()
      setBusy(false)
      return
    }
    try {
      const backup = await createBackup(repositories)
      await shareBackupFile(backupFilename(), JSON.stringify(backup, null, 2))
      toast.success("Backup exported")
    } catch {
      toast.error("Could not create the backup")
    } finally {
      setBusy(false)
    }
  }

  async function deleteEverything() {
    if (confirmation !== "DELETE") return
    setBusy(true)
    try {
      await clearAllData(repositories)
      await wipeBrowserData()
      setConfirmation("")
      toast.success("All data stored on this device was deleted")
      // Open views still hold settings and chats in memory; start clean.
      window.setTimeout(() => window.location.reload(), 1500)
    } catch {
      toast.error("Could not delete all data")
    } finally {
      setBusy(false)
    }
  }

  function resetRestore() {
    setRestoreName(null)
    setRestorePreview(null)
    setRestorePayload(null)
    setRestoreConfirmation("")
    setRestoreError(null)
  }

  async function selectRestoreFile(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setRestoreError(null)
    try {
      const text = await file.text()
      const payload: unknown = JSON.parse(text)
      const preview = previewBackup(payload)
      setRestoreName(file.name)
      setRestorePreview(preview)
      setRestorePayload(payload)
      setRestoreConfirmation("")
    } catch (caught) {
      resetRestore()
      setRestoreError(
        caught instanceof Error ? caught.message : "That file is not a BudgetLens backup.",
      )
    } finally {
      setBusy(false)
    }
  }

  async function applyRestore() {
    if (!restorePayload || restoreConfirmation !== "RESTORE") return
    setBusy(true)
    try {
      const receipt = await restoreBackup(database, restorePayload)
      resetRestore()
      toast.success(
        `Backup restored: ${receipt.transactions} transactions, ${receipt.budgets} budgets`,
      )
    } catch (caught) {
      setRestoreError(caught instanceof Error ? caught.message : "Could not restore that backup.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageLayout>
      <PageHeader title="Settings" />
      <div className="grid gap-(--page-gap) lg:grid-cols-[11rem_minmax(0,48rem)] lg:items-start">
        <nav aria-label="Settings sections" className="min-w-0">
          <ul className="flex gap-1 overflow-x-auto lg:flex-col">
            {SETTINGS_SECTIONS.filter(([id]) => serverMode || id !== "server").map(
              ([id, label]) => (
                <li key={id} className="shrink-0">
                  <Link
                    to="/settings"
                    search={{ section: id }}
                    aria-current={section === id ? "page" : undefined}
                    className={cn(
                      "flex min-h-9 items-center rounded-lg px-3 text-sm font-medium text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
                      section === id && "bg-accent text-foreground",
                    )}
                  >
                    {label}
                  </Link>
                </li>
              ),
            )}
          </ul>
        </nav>
        <div className="flex min-w-0 flex-col gap-(--page-gap)">
          {section === "appearance" && <AppearanceSettings />}
          {section === "categories" && <CategorySettings />}
          {section === "rules" && <RuleSettings />}
          {section === "paycheck" && <PaycheckSettings />}
          {section === "profiles" && <ImportProfileSettings />}
          {section === "data" && (
            <>
              {isNativeShell ? (
                <Card>
                  <CardHeader>
                    <CardTitle>App lock</CardTitle>
                    <CardDescription>
                      Require Face ID or the device passcode to open your finances on this device.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={lockMode === "biometric"}
                        onChange={(event) => {
                          const next: AppLockMode = event.target.checked ? "biometric" : "off"
                          writeAppLockMode(window.localStorage, next)
                          setLockMode(next)
                        }}
                      />
                      <span>Lock app with Face ID or passcode</span>
                    </label>
                    <p className="text-xs text-muted-foreground">
                      {biometrics === null
                        ? "Checking device capabilities…"
                        : biometrics.available
                          ? "Biometric unlock is available on this device."
                          : "No biometrics enrolled — the device passcode will be offered instead."}
                    </p>
                  </CardContent>
                </Card>
              ) : null}

              {isNativeShell ? (
                <Card>
                  <CardHeader>
                    <CardTitle>Automatic backup</CardTitle>
                    <CardDescription>
                      Keep a daily JSON copy without thinking about it.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={autoBackupEnabled}
                        onChange={(event) => {
                          const next = event.target.checked
                          writeAutoBackupEnabled(window.localStorage, next)
                          setAutoBackupEnabled(next)
                        }}
                      />
                      <span>Back up automatically when the app suspends</span>
                    </label>
                    <p className="text-xs text-muted-foreground">
                      Native only: overwrites budgetlens-auto-backup.json in Documents at most once
                      per day.
                    </p>
                  </CardContent>
                </Card>
              ) : null}

              <NotificationsSettingsCard />

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <ShieldCheck className="size-5" aria-hidden="true" />
                    Local data and privacy
                  </CardTitle>
                  <CardDescription>
                    Financial records stay in this browser&apos;s IndexedDB storage. BudgetLens has
                    no analytics and does not upload imported files.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                    <div className="rounded-lg bg-muted p-3">
                      <dt className="text-muted-foreground">Transactions</dt>
                      <dd className="mt-1 text-xl font-semibold tabular-nums">
                        {counts?.transactions ?? 0}
                      </dd>
                    </div>
                    <div className="rounded-lg bg-muted p-3">
                      <dt className="text-muted-foreground">Wealth observations</dt>
                      <dd className="mt-1 text-xl font-semibold tabular-nums">
                        {counts?.wealth ?? 0}
                      </dd>
                    </div>
                    <div className="rounded-lg bg-muted p-3">
                      <dt className="text-muted-foreground">Breakdown snapshots</dt>
                      <dd className="mt-1 text-xl font-semibold tabular-nums">
                        {counts?.wealthBreakdown ?? 0}
                      </dd>
                    </div>
                    <div className="rounded-lg bg-muted p-3">
                      <dt className="text-muted-foreground">Account snapshots</dt>
                      <dd className="mt-1 text-xl font-semibold tabular-nums">
                        {counts?.wealthAccounts ?? 0}
                      </dd>
                    </div>
                    <div className="rounded-lg bg-muted p-3">
                      <dt className="text-muted-foreground">Groups</dt>
                      <dd className="mt-1 text-xl font-semibold tabular-nums">
                        {counts?.groups ?? 0}
                      </dd>
                    </div>
                    <div className="rounded-lg bg-muted p-3">
                      <dt className="text-muted-foreground">Import batches</dt>
                      <dd className="mt-1 text-xl font-semibold tabular-nums">
                        {counts?.imports ?? 0}
                      </dd>
                    </div>
                  </dl>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void downloadBackup()}
                  >
                    <Download className="size-4" aria-hidden="true" />
                    Download JSON backup
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    Includes transactions, wealth history, budgets, groups, rules, saved views,
                    review decisions, dashboard layout and receipt photos. Assistant chats and API
                    keys are not included. The file holds your financial data, so store it somewhere
                    private.
                  </p>
                  <div className="space-y-2 border-t pt-4">
                    <Label htmlFor="restore-file">Restore from a JSON backup</Label>
                    <Input
                      id="restore-file"
                      type="file"
                      accept=".json,application/json"
                      disabled={busy || !canEdit}
                      aria-invalid={Boolean(restoreError)}
                      aria-describedby={`restore-file-help${restoreError ? " restore-file-error" : ""}`}
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0]
                        event.currentTarget.value = ""
                        void selectRestoreFile(file)
                      }}
                    />
                    <p id="restore-file-help" className="text-xs text-muted-foreground">
                      Restoring replaces what is stored now with the backup contents, so download a
                      backup first if you want to keep it. Version-1 bundles restore through Imports
                      instead.
                    </p>
                  </div>
                  {restoreError ? (
                    <div
                      id="restore-file-error"
                      role="alert"
                      className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive"
                    >
                      <p className="font-medium">That backup cannot be restored</p>
                      <p className="mt-1">{restoreError}</p>
                    </div>
                  ) : null}
                  {restorePreview && restoreName ? (
                    <div className="space-y-3 rounded-xl border p-3">
                      <p className="text-sm">
                        <span className="font-medium">{restoreName}</span> is ready.{" "}
                        {describeRestorePreview(restorePreview)}
                      </p>
                      <div className="max-w-sm space-y-2">
                        <Label htmlFor="restore-confirmation">Type RESTORE to confirm</Label>
                        <Input
                          id="restore-confirmation"
                          value={restoreConfirmation}
                          autoComplete="off"
                          onChange={(event) => setRestoreConfirmation(event.target.value)}
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="destructive"
                          disabled={busy || restoreConfirmation !== "RESTORE"}
                          onClick={() => void applyRestore()}
                        >
                          <Upload className="size-4" aria-hidden="true" />
                          Restore backup
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => resetRestore()}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              {serverMode ? (
                <Card className="border-destructive/40">
                  <CardHeader>
                    <CardTitle>Delete data</CardTitle>
                    <CardDescription>
                      In server mode, wiping the server copy and resetting this device are separate
                      actions.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Link
                      to="/settings"
                      search={{ section: "server" }}
                      className="text-sm font-medium underline"
                    >
                      Open server settings
                    </Link>
                  </CardContent>
                </Card>
              ) : (
                <Card className="border-destructive/40">
                  <CardHeader>
                    <CardTitle>Delete all local data</CardTitle>
                    <CardDescription>
                      This permanently removes everything BudgetLens stored on this device:
                      transactions, wealth history, budgets, groups, import history, rules, saved
                      views, review decisions, receipt photos, assistant chats and saved API keys.
                      Download a backup first if you might want any of it back.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="max-w-sm space-y-2">
                      <Label htmlFor="delete-confirmation">Type DELETE to confirm</Label>
                      <Input
                        id="delete-confirmation"
                        value={confirmation}
                        autoComplete="off"
                        onChange={(event) => setConfirmation(event.target.value)}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      className="mr-2"
                      disabled={busy}
                      onClick={() => void downloadBackup()}
                    >
                      <Download className="size-4" aria-hidden="true" />
                      Download backup first
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={busy || confirmation !== "DELETE"}
                      onClick={() => void deleteEverything()}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                      Delete everything
                    </Button>
                  </CardContent>
                </Card>
              )}
            </>
          )}
          {section === "advanced" && <SyncSettings />}
          {section === "server" && serverMode && <ServerSettings />}
          {section === "about" && (
            <>
              <DesktopUpdateCard />
              <WebUpdateCard />
              <AboutCard />
            </>
          )}
        </div>
      </div>
    </PageLayout>
  )
}
