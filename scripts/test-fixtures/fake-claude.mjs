#!/usr/bin/env node
// Stand-in for the `claude` CLI in bridge tests. Behaviour comes from FAKE_MODE.
import { readdirSync, writeFileSync } from "node:fs"

const stdin = await new Promise((resolve) => {
  let text = ""
  process.stdin.setEncoding("utf8")
  process.stdin.on("data", (chunk) => (text += chunk))
  process.stdin.on("end", () => resolve(text))
})

const mode = process.env.FAKE_MODE ?? "answer"
const args = process.argv.slice(2)
if (process.env.FAKE_LOG) {
  writeFileSync(
    process.env.FAKE_LOG,
    JSON.stringify({
      args,
      stdin,
      cwd: process.cwd(),
      cwdEntries: readdirSync(process.cwd()),
      env: Object.keys(process.env),
    }),
  )
}
const emit = (event) => process.stdout.write(`${JSON.stringify(event)}\n`)

if (mode === "hang") {
  setInterval(() => {}, 1000)
} else if (mode === "crash") {
  process.stderr.write("secret path /Users/someone\n")
  process.exit(1)
} else {
  emit({
    type: "system",
    subtype: "init",
    tools:
      mode === "unsafe" ? ["Bash"] : args.includes("--json-schema") ? ["StructuredOutput"] : [],
    mcp_servers: [],
  })
  if (mode === "native") {
    emit({
      type: "assistant",
      message: {
        content: [{ type: "tool_use", name: "budget_status", input: { period: "monthly" } }],
      },
    })
    emit({ type: "user", message: { content: [{ type: "tool_result", is_error: true }] } })
    setInterval(() => {}, 1000)
  } else if (mode === "error") {
    emit({ type: "result", is_error: true, result: "Not logged in" })
  } else if (args.includes("--json-schema")) {
    emit({
      type: "result",
      structured_output: {
        content: "",
        tool_calls: [
          { name: "budget_status", arguments: {} },
          { name: "Bash", arguments: { command: "rm -rf /" } },
        ],
      },
    })
  } else {
    emit({ type: "result", result: "You are within budget." })
  }
}
