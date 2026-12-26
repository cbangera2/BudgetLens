# Use your own Claude Code with the assistant

A developer option: the assistant can answer through the `claude` CLI **you**
installed and signed in to on **your** computer. There is no shared account and
no hosted relay, and BudgetLens never sees your Claude sign-in.

> **Your financial data goes to Anthropic.** Your questions, recent chat
> messages and the results of the app's data tools are sent under your own
> account or API key, subject to your agreement with Anthropic.

## Run it

1. Install [Claude Code](https://code.claude.com/docs/en/setup) and run `claude`
   once to sign in.
2. `pnpm dev`
3. In a second terminal: `pnpm assistant:claude`
4. In the app, open the assistant settings, pick **Your Claude Code**, and paste
   the pairing token the bridge printed. It is not stored, so paste it again
   after reloading the page.

Options: `--port 8765`, `--origin http://localhost:5208` (if the app runs on
another port), `--model sonnet`. The token changes on every start.

To bill an API key instead of your subscription, set `ANTHROPIC_API_KEY` in the
terminal that runs the bridge. Claude Code then uses that key.

## What Anthropic's documentation says

Checked 2026-12-26. Read the pages for the current wording.

- [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance):
  developers building products or services, including on the Agent SDK, "should
  use API key authentication". Anthropic "does not permit third-party developers
  to offer Claude.ai login into their own applications, or to route requests
  through Free, Pro, Max, or Ultra plan credentials on behalf of their users".
  It also says this does not "prevent an end user from signing in to the
  unmodified Claude Code binary with their own Claude subscription".
- The same page says running Claude Code in your products or services requires
  the Commercial Terms, an unmodified binary with no authentication method
  removed, and each user authenticating and paying for themselves. It also says
  advertised plan limits "assume ordinary, individual usage".
- [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview):
  "Unless previously approved, Anthropic does not allow third party developers
  to offer claude.ai login or rate limits for their products".

The docs do not directly address a project that ships a script for running your
own CLI. This design keeps to what is clearly the user's own use: opt-in, local,
the unmodified CLI, no login UI and no credential handling. The Agent SDK
sentence about "rate limits for their products" could still be read to cover it,
so ask Anthropic before promoting this as a product feature.

## Security model

- Listens on `127.0.0.1` only. Every request needs an allowed loopback `Origin`,
  a matching `Host` and the pairing token.
- The CLI runs with `--safe-mode --tools "" --strict-mcp-config
--setting-sources "" --settings '{"disableAllHooks":true}'
--disable-slash-commands --no-session-persistence --no-chrome
--permission-mode dontAsk`, without a shell, in a new empty directory. The
  bridge stops the run if the CLI reports any tool or MCP server.
- Claude Code expands `@path` mentions into file attachments even with tools
  disabled, so the bridge escapes every `@` before the text reaches it.
- Conversation and data go over stdin. Request size, concurrency, rate and run
  time are limited. Prompts and answers are not logged.
- App tools run in the browser, and anything that writes still needs your
  approval on a card.

## Limits

- Only for an app served from `localhost`; hidden in the hosted demo, desktop
  and iOS builds.
- Answers arrive whole, not streamed, and each question usually costs two CLI
  runs (one to ask for data, one to answer).
- One round of tool calls per question, as with other providers.
- User settings files are not loaded, so `apiKeyHelper` or provider variables
  defined only in `settings.json` do not apply. Organization-managed settings
  and managed hooks still do.
- Another program running as you can read the terminal or your files anyway; the
  token protects against web pages, not local malware.
