// Wire format between the app and the self-hosted server. Leaf module with no
// imports: the server reads it as well.

/** Must be `1` on every write; a cross-site form or image cannot set it. */
export const API_HEADER = "X-BudgetLens"
/** The device id of the sender. */
export const DEVICE_HEADER = "X-BudgetLens-Device"
/** The app build the sender runs; the server refuses any other build. */
export const BUILD_HEADER = "X-BudgetLens-Build"

export type BatchOp =
  | { t: "doc"; table: string; id: string; value: unknown }
  | { t: "set"; key: string; value: string | null }

export interface BatchRequest {
  id: string
  epoch: string
  baseRevision: number
  ops: BatchOp[]
}

export interface ReplaceRequest {
  id: string
  /** The epoch being replaced, as last seen by the sender. */
  epoch: string
  tables: Record<string, unknown[]>
  settings: Record<string, string>
}

export interface WriteResult {
  epoch: string
  revision: number
  duplicate?: boolean
}

export interface Session {
  epoch: string
  revision: number
  buildId: string
  role: "writer" | "viewer"
  hasWriter: boolean
  /** True when the server holds no rows and no settings. */
  empty: boolean
}

export interface DocChange {
  table: string
  id: string
  /** `null` for a deleted row. */
  value: unknown
}

export interface SettingChange {
  key: string
  value: string | null
}

export interface Changes {
  epoch: string
  revision: number
  /** True when this is the whole server copy rather than changes since `since`. */
  full: boolean
  docs: DocChange[]
  settings: SettingChange[]
}

export type RejectReason =
  | "build"
  | "not-writer"
  | "epoch"
  | "revision"
  | "constraint"
  | "invalid"
  | "too-large"
  | "writer-exists"
  | "bad-code"
  | "forbidden"

export interface Rejection {
  error: RejectReason
  message: string
  epoch?: string
  revision?: number
  buildId?: string
}

export interface ServerEvent {
  epoch: string
  revision: number
  buildId: string
}
