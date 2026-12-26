/**
 * App side of the local Claude Code bridge (`pnpm assistant:claude`). The app
 * only ever holds the bridge's pairing token; Claude sign-in stays entirely
 * inside the user's own CLI.
 */
export const CLAUDE_CODE_PROVIDER_ID = "claude-code"

/** Errors raised by the bridge carry this marker; they are never auto-retried. */
export const CLAUDE_BRIDGE_ERROR_MARKER = "claude-bridge:"

/** A developer option: only for an app served from this computer. */
export function isClaudeCodeBridgeAvailable(hostname = window.location.hostname): boolean {
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname)
}

// Never written to storage. Held here so closing the panel does not lose it; a
// reload asks for it again.
let pairingToken = ""

export function loadPairingToken(): string {
  return pairingToken
}

export function savePairingToken(token: string): void {
  pairingToken = token
}
