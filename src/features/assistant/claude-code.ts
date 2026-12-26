/**
 * App side of the local Claude Code bridge (`pnpm assistant:claude`). The app
 * only ever holds the bridge's pairing token; Claude sign-in stays entirely
 * inside the user's own CLI.
 */
export const CLAUDE_CODE_PROVIDER_ID = "claude-code"

/** Errors raised by the bridge carry this marker; they are never auto-retried. */
export const CLAUDE_BRIDGE_ERROR_MARKER = "claude-bridge:"

const PAIRING_TOKEN_KEY = "budgetlens.assistant.claude-pairing.v1"

/** A developer option: only for an app served from this computer. */
export function isClaudeCodeBridgeAvailable(hostname = window.location.hostname): boolean {
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname)
}

/** Tab-scoped, so closing the panel or reloading does not lose the pairing. */
export function loadPairingToken(): string {
  try {
    return window.sessionStorage.getItem(PAIRING_TOKEN_KEY) ?? ""
  } catch {
    return ""
  }
}

export function savePairingToken(token: string): void {
  try {
    if (token) window.sessionStorage.setItem(PAIRING_TOKEN_KEY, token)
    else window.sessionStorage.removeItem(PAIRING_TOKEN_KEY)
  } catch {
    // Storage blocked: the token lasts as long as the panel is open.
  }
}
