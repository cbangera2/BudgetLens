import { BillCalendarPageContent } from "@/features/bill-calendar/bill-calendar-page"
import { usePrivacy } from "@/lib/money"

export function BillsPage() {
  usePrivacy()
  return <BillCalendarPageContent />
}
