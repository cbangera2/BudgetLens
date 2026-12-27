import { useSearch } from "@tanstack/react-router"

import { ImportPage } from "@/features/imports/import-page"
import { usePrivacy } from "@/lib/money"

export function ImportsPage() {
  usePrivacy()
  const { from } = useSearch({ from: "/imports" })
  return <ImportPage {...(from ? { linkedUrls: from } : {})} />
}
