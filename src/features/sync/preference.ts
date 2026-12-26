/** Whether this device offers Credit Karma sync. On unless turned off. */
const KEY = "budgetlens.creditKarmaSync"

export function syncEnabled(): boolean {
  return window.localStorage.getItem(KEY) !== "off"
}

export function setSyncEnabled(enabled: boolean): void {
  if (enabled) window.localStorage.removeItem(KEY)
  else window.localStorage.setItem(KEY, "off")
}
