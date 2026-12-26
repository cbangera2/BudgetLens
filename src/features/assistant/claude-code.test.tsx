import {
  CLAUDE_CODE_PROVIDER_ID,
  isClaudeCodeBridgeAvailable,
  loadPairingToken,
  savePairingToken,
} from "@/features/assistant/claude-code"
import {
  defaultSettingsFor,
  needsHostedConsent,
  readAssistantSettings,
  requestChatTurn,
  visibleAssistantPresets,
} from "@/features/assistant/provider"

afterEach(() => {
  vi.unstubAllGlobals()
  window.sessionStorage.clear()
})

describe("Claude Code provider", () => {
  it("is offered to a locally served app only", () => {
    expect(isClaudeCodeBridgeAvailable("localhost")).toBe(true)
    expect(isClaudeCodeBridgeAvailable("budgetlens.example")).toBe(false)
    expect(visibleAssistantPresets().map((preset) => preset.id)).toContain(CLAUDE_CODE_PROVIDER_ID)
  })

  it("needs its own consent despite a loopback URL or earlier hosted consent", () => {
    const settings = defaultSettingsFor(CLAUDE_CODE_PROVIDER_ID)
    expect(needsHostedConsent({ ...settings, hostedConsent: true })).toBe(true)
    expect(needsHostedConsent({ ...settings, claudeCodeConsent: true })).toBe(false)
    const stored = JSON.stringify({ ...settings, claudeCodeConsent: true })
    expect(readAssistantSettings({ getItem: () => stored }).claudeCodeConsent).toBe(true)
  })

  it("never writes the pairing token to storage", () => {
    savePairingToken("abc")
    expect(loadPairingToken()).toBe("abc")
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
    savePairingToken("")
    expect(loadPairingToken()).toBe("")
  })

  it.each([429, 502])("never retries a %i from the bridge", async (status) => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ error: { message: "claude-bridge: nope" } }), { status }),
    )
    vi.stubGlobal("fetch", fetchMock)
    await expect(
      requestChatTurn({
        baseURL: "http://127.0.0.1:8765/v1",
        apiKey: "token",
        model: "sonnet",
        system: "s",
        history: [{ role: "user", content: "hi" }],
        tools: [{ type: "function", function: { name: "x", description: "", parameters: {} } }],
      }),
    ).rejects.toThrow("claude-bridge: nope")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
