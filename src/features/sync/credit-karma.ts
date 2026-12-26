/** Talks to the Credit Karma Data Exporter extension through its page bridge. */

const CHANNEL = "budgetlens-sync"

/** Days before the newest transaction that a sync re-reads, for late postings. */
export const SYNC_OVERLAP_DAYS = 7

export interface SyncRange {
  from: string
  to: string
}

/** From just before the newest stored transaction up to today. */
export function syncRange(dates: readonly string[], today: string): SyncRange {
  const latest = dates.reduce((max, date) => (date > max && date <= today ? date : max), "")
  if (!latest) return { from: `${Number(today.slice(0, 4)) - 1}-01-01`, to: today }
  const start = Date.parse(`${latest}T00:00:00Z`) - SYNC_OVERLAP_DAYS * 86_400_000
  return { from: new Date(start).toISOString().slice(0, 10), to: today }
}

interface Answer {
  ok: boolean
  error?: string
  bundle?: unknown
}

function isAnswer(data: unknown, id: string): data is Answer {
  return (
    typeof data === "object" &&
    data !== null &&
    "channel" in data &&
    data.channel === CHANNEL &&
    "direction" in data &&
    data.direction === "response" &&
    "id" in data &&
    data.id === id &&
    "ok" in data
  )
}

/** Null when nothing answered, which means the extension is not there. */
function ask(request: Record<string, string>, timeoutMs: number): Promise<Answer | null> {
  const id = crypto.randomUUID()
  return new Promise((resolve) => {
    function finish(answer: Answer | null) {
      clearTimeout(timer)
      window.removeEventListener("message", listen)
      resolve(answer)
    }
    function listen(event: MessageEvent) {
      if (event.origin === window.location.origin && isAnswer(event.data, id)) finish(event.data)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    window.addEventListener("message", listen)
    window.postMessage(
      { ...request, channel: CHANNEL, direction: "request", id },
      window.location.origin,
    )
  })
}

export async function extensionPresent(): Promise<boolean> {
  return (await ask({ type: "ping" }, 1_000))?.ok === true
}

/** A BudgetLens bundle for the dates, as a file ready for the import preview. */
export async function fetchSyncFile({ from, to }: SyncRange): Promise<File> {
  const answer = await ask({ type: "sync", startDate: from, endDate: to }, 10 * 60_000)
  if (!answer) throw new Error("The extension did not answer. Reload this page and try again.")
  if (!answer.ok || !answer.bundle) throw new Error(answer.error || "The sync did not return data.")
  return new File([JSON.stringify(answer.bundle)], `budgetlens_${from}_to_${to}.json`, {
    type: "application/json",
  })
}
