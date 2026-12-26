const ADD_EVENT = "budgetlens:add-transaction"
let pending = false

/** Ask the Transactions page to open its form, now or when it mounts. */
export function requestAddTransaction(): void {
  pending = true
  window.dispatchEvent(new Event(ADD_EVENT))
}

export function onAddTransactionRequest(open: () => void): () => void {
  const take = () => {
    if (!pending) return
    pending = false
    open()
  }
  window.addEventListener(ADD_EVENT, take)
  take()
  return () => window.removeEventListener(ADD_EVENT, take)
}
