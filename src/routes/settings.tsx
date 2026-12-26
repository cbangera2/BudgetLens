import { useSearch } from "@tanstack/react-router"

import { SettingsPage as SettingsFeaturePage } from "@/features/settings/settings-page"
import { usePrivacy } from "@/lib/money"

export function SettingsPage() {
  usePrivacy()
  const { section } = useSearch({ from: "/settings" })
  return <SettingsFeaturePage {...(section ? { section } : {})} />
}
