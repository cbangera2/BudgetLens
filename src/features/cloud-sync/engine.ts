// Decides what a sync should do. A device only overwrites the other side when
// that side has nothing it has not seen; otherwise the person chooses.

export interface SyncState {
  /** Server revision this device last matched; 0 before the first sync. */
  revision: number
  /** Fingerprint of the local data at that time. */
  hash: string
}

export interface Snapshot {
  text: string
  hash: string
  /** False for an empty store or untouched sample data. */
  hasData: boolean
}

export type Remote =
  | { status: "missing" }
  | { status: "unchanged" }
  | { status: "newer"; revision: number; text: string }

export interface SyncDeps {
  snapshot: () => Promise<Snapshot>
  fetch: (have: number) => Promise<Remote>
  /** The new revision, or null when the server had moved on. */
  push: (text: string, expected: number) => Promise<number | null>
  /** Replace local data with the other device's; false if it changed meanwhile. */
  apply: (text: string) => Promise<boolean>
  hashOf: (text: string) => Promise<string>
}

export type Choice = "this-device" | "other-device"

export type SyncOutcome =
  | { kind: "idle" | "pushed" | "pulled"; state: SyncState }
  /** Nothing anywhere to sync yet. */
  | { kind: "empty" }
  /** The cloud copy was deleted from another device. */
  | { kind: "removed" }
  | { kind: "conflict" }
  /** Something changed mid-sync; the next run sorts it out. */
  | { kind: "retry" }

export async function syncOnce(
  state: SyncState,
  deps: SyncDeps,
  choice?: Choice,
): Promise<SyncOutcome> {
  const local = await deps.snapshot()
  // A choice needs the other copy even if this device has already seen it.
  const remote = await deps.fetch(choice ? -1 : state.revision)

  const push = async (expected: number): Promise<SyncOutcome> => {
    const revision = await deps.push(local.text, expected)
    return revision === null
      ? { kind: "retry" }
      : { kind: "pushed", state: { revision, hash: local.hash } }
  }

  if (remote.status === "missing") {
    if (state.revision > 0) return { kind: "removed" }
    return local.hasData ? push(0) : { kind: "empty" }
  }

  const changed = local.hash !== state.hash
  if (remote.status === "unchanged") {
    if (!changed) return { kind: "idle", state }
    // Emptying this device should not quietly empty the others.
    return local.hasData ? push(state.revision) : { kind: "conflict" }
  }

  if (local.hash === (await deps.hashOf(remote.text))) {
    return { kind: "idle", state: { revision: remote.revision, hash: local.hash } }
  }
  if (choice === "this-device") return push(remote.revision)
  // An emptied device that had synced before has changed too.
  if (!choice && changed && (local.hasData || state.revision > 0)) return { kind: "conflict" }

  // Do not overwrite an edit made while the other copy was downloading.
  if (!(await deps.apply(remote.text))) return { kind: "retry" }
  // The fingerprint of what arrived, so anything typed since still gets sent.
  return {
    kind: "pulled",
    state: { revision: remote.revision, hash: await deps.hashOf(remote.text) },
  }
}
