import { SettingsPage as SettingsFeaturePage } from "@/features/settings/settings-page"
import { usePrivacy } from "@/lib/money"

export function SettingsPage() {
  usePrivacy()
  return <SettingsFeaturePage />
}
