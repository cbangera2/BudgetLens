import { ImportPage } from "@/features/imports/import-page"
import { usePrivacy } from "@/lib/money"

export function ImportsPage() {
  usePrivacy()
  return <ImportPage />
}
