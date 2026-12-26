/** Two questions: has this site been rebuilt, and is this copy behind GitHub? */

export const HOSTED_ORIGIN = "https://budgetlens.cbangera.com"
export const UPDATE_COMMAND = "pnpm update:app"
const COMPARE = "https://api.github.com/repos/cbangera2/BudgetLens/compare"

function field(data: unknown, key: string): unknown {
  return typeof data === "object" && data !== null ? Reflect.get(data, key) : undefined
}

/** True when the server now serves a different build from the one that is open. */
export async function newBuildReady(): Promise<boolean> {
  if (import.meta.env.DEV) return false
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, {
      cache: "no-store",
    })
    if (!response.ok) return false
    const id = field(await response.json(), "id")
    return typeof id === "string" && id !== __BUILD_ID__
  } catch {
    // Offline, or a server without version.json: nothing to offer.
    return false
  }
}

/** Changes on main that this build lacks, or null when GitHub cannot say. */
export async function commitsBehind(sha: string = __BUILD_SHA__): Promise<number | null> {
  if (!sha) return null
  try {
    const response = await fetch(`${COMPARE}/${sha}...main`)
    if (!response.ok) return null
    const ahead = field(await response.json(), "ahead_by")
    return typeof ahead === "number" ? ahead : null
  } catch {
    return null
  }
}
