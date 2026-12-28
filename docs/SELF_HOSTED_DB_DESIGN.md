# Self-hosted database mode: design (one writer)

Status: v1 design, scoped to **one writer**. Written against `main` at `d6f5c13`.
It replaces an earlier two-writer draft; the review findings against that draft
are answered in "Review requirements and where they are met" at the end.

## Summary

An optional mode in which a small Node server on the user's Mac keeps the served
copy of the data in a SQLite file, serves the built app, and is reached from the
Mac and the phone through `tailscale serve`. Tailscale identity is the login.

- **One writer.** Exactly one browser (the Mac) is the _editor_. Every other
  device is a _viewer_: it keeps a full local replica, refreshed from the server,
  readable while the Mac sleeps, and it cannot edit.
- **The editor keeps working exactly as today.** It reads and writes its own
  IndexedDB through Dexie. A Dexie DBCore middleware records every successful
  change in an outbox **inside the same IndexedDB transaction**, and a flusher
  sends the outbox to the server in order, one batch at a time.
- **Viewers apply what the server sends** into their own IndexedDB in one
  transaction per pull, so the existing `useLiveQuery` screens update by
  themselves. Edit and import controls are hidden, background writers are off,
  and the server refuses writes from anything but the editor.
- **"This browser" mode stays the default.** The mode is chosen by the page the
  server serves; the public site, the Tauri desktop app and the iOS app never
  see the marker and behave exactly as before.

Why this shape: with one writer there are no write conflicts, so the server does
not need per-row revisions or merge logic. The editor's local copy is the source
of truth, the server is an ordered copy of it, and viewers are copies of the
server. Every failure mode reduces to "the server is behind the editor" or "the
server was replaced", and both are detected by two numbers (epoch and revision)
and resolved by an explicit user choice.

## What the code does today (verified)

- **Dexie.** `src/db/database.ts`: database `budgetlens`, seven tables, all keyed
  `&id`. Unique compound indexes: `wealth &[series+date]`,
  `wealthBreakdown &[segment+date]`,
  `wealthAccounts &[accountType+sourceLabel+date]`.
  `DATABASE_SCHEMA_VERSION` is `3` but the Dexie version is `4` (a data
  migration), so neither number identifies the app build.
- **Writers that bypass the repositories** (`import-service.ts`, `backup.ts`,
  `trips/store.ts`, `paycheck/reconcile.ts`, `demo-seed.ts`) all go through
  Dexie, so a DBCore middleware sees them without edits.
- **Background writers.** `PaycheckRunner` (writes contribution rows whenever
  transactions or plans change), `ensureDemoData` in `app-shell.tsx`, and the
  onboarding demo seed. The notification schedulers write device-local keys only.
- **localStorage.** `BACKED_UP_SETTING_KEYS` in
  `src/features/settings/browser-data.ts` (32 keys) are user data. About 34
  modules write them directly with `setItem`/`removeItem`; only some announce
  the change with `PREFERENCES_EVENT`. `budgetlens.receipts.sidecar.v1` is one
  key holding the whole transaction-to-receipts map.
- **Receipts.** Images live outside Dexie (OPFS, fallback IndexedDB, app files
  on iOS), keyed by SHA-256; backups embed them as base64.
- **restoreBackup** writes images, then one Dexie transaction over seven tables,
  then 32 separate settings writes.
- **Updates.** `version.json` carries the build id; `pnpm update:app` runs
  `pnpm build`, which empties `dist/` before writing it again.
- **No service worker** exists today.

### Dexie behaviour the design relies on (checked on the installed Dexie 4.4.4)

| Call                                 | What DBCore `mutate` receives                                                                                                        |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `add`, `bulkAdd`                     | `type: "add"`, full values; `res.failures` lists failed positions even when the caller catches the error and the transaction commits |
| `put`, `bulkPut`                     | `type: "put"`, full values                                                                                                           |
| `update`, `modify`, `bulkUpdate`     | `type: "put"` with full values (plus `criteria`/`updates` metadata)                                                                  |
| `delete`, `bulkDelete`               | `type: "delete"`, keys                                                                                                               |
| `where("id").startsWith(p).delete()` | `type: "deleteRange"`, a key range, **no keys**                                                                                      |
| `clear()`                            | `type: "deleteRange"`, the full range, **no keys**                                                                                   |
| Upgrade (`version(n).upgrade`)       | goes through the middleware too, inside the versionchange transaction                                                                |

Adding a store name in the middleware's `transaction()` lets the middleware write
to it on the same IDB transaction; an aborted transaction discards those writes.

## Roles and the editor designation

- Each browser profile in server mode has a random **device id** (128 bits,
  kept in the server-mode database). Every API request sends it in
  `X-BudgetLens-Device`.
- The server stores **at most one** editor device id in `meta.writer`. Every
  write is checked against it inside the same SQLite transaction that applies
  the write, so two editors cannot both be accepted, even for a moment.
- **Claiming** needs the one-time _claim code_ printed by
  `budgetlens-server claim-code` in Terminal on the Mac. That ties the
  designation to someone with a shell on the server, not to whichever device
  opens the page first. A claim succeeds only when there is no editor, and it
  rotates the code.
- **Handing over** (deliberate change): on the current editor, Settings →
  Server → "Stop editing on this device". The flusher first sends every
  outstanding change; the server then clears `meta.writer` only if the request
  comes from the editor and carries the server's current revision. The device
  becomes a viewer. The new device then claims with a fresh code.
- **Lost editor** (dead laptop browser, wiped profile): `budgetlens-server
release-writer` on the Mac clears the editor. If the old device ever comes
  back, its outbox is refused as "not the editor" and handled by the recovery
  flow below; nothing is merged or dropped silently.
- The last role the server reported is cached in localStorage
  (`budgetlens.selfhost.role.v1`) so the app knows synchronously at start-up
  whether to run background writers. An unknown role is treated as viewer.
- The editor can edit while the server is unreachable: its outbox simply waits.
  A viewer never edits, online or not.

## Mode selection and switching

- The server injects `<meta name="budgetlens-server" content="1">` into
  `index.html`. `src/features/self-hosted/mode.ts` reads it synchronously; it is
  the first import in `main.tsx`, before any module reads storage.
- **Separate database.** Server mode uses the Dexie database
  `budgetlens-server`, with two extra stores (`_outbox`, `_sync`) declared
  alongside the normal ones at the same version numbers. The `budgetlens`
  database is never opened in server mode, so a browser that had data at the
  same origin keeps it untouched.
- **Separate settings.** localStorage is shared per origin, so the backed-up
  keys (plus the onboarding and demo-manifest keys) are _swapped_ at start-up
  when the mode changes: the current values are saved into
  `budgetlens.selfhost.stash.<mode>.v1`, the other mode's saved values are put
  back, and a marker records the mode. The swap is journaled
  (`to:<mode>` marker while it runs) so an interrupted swap finishes on the next
  start instead of overwriting a stash.
- **Turning it on with existing browser data** at the same origin: that data is
  set aside, not mixed. On an empty server the editor is offered "Upload this
  browser's data" (reads the old `budgetlens` database and the browser stash).
  The usual path from the public site is a backup file restored on the editor.
- **Turning it off** (the origin serves a plain build again): the swap restores
  the browser-mode settings and the app opens `budgetlens` as before. The
  server-mode copy stays in `budgetlens-server` and its own stash, ready if the
  mode is turned back on. To take server data back to plain browser mode, export
  a backup in server mode and restore it.
- Server mode never seeds demo data and skips onboarding.

## Editor write path

### Capture (DBCore middleware, editor only)

1. `transaction(stores, "readwrite")` that touches a synced table also gets
   `_outbox` added to its scope.
2. `mutate(req)` on a synced table:
   - `deleteRange`: first resolves the keys inside the transaction with a
     primary-key query over the same range, then calls down, then records a
     tombstone per key. This covers `clear()` and `startsWith().delete()`.
   - `add`/`put`: calls down, then records the value of every position that is
     **not** in `res.failures`.
   - `delete`: calls down, then records a tombstone per key.
3. Records are appended to `_outbox` with a down-level `mutate` on the same
   transaction, tagged with that transaction's batch id (a random id created
   when the transaction is created). The outbox key is auto-increment, and every
   capturing transaction includes `_outbox` in its scope, so IndexedDB
   serialises them and the sequence order is commit order.
4. Nothing else happens inside the transaction. No network call, no non-Dexie
   `await`. After commit the flusher is poked.
5. If the transaction aborts, its outbox records vanish with it. Nothing is
   buffered in memory that could outlive an abort.

### Settings (synchronous capture)

- In server mode `Storage.prototype.setItem`, `removeItem` and `clear` are
  wrapped (for `localStorage` only). A write to a synced key is caught
  **synchronously**: on the editor the write goes through and an outbox record
  is appended in a raw IndexedDB `readwrite` transaction on `_outbox` created in
  the same call. IndexedDB orders it after every transaction already created and
  before every later one, so settings and rows share one ordered stream.
  Writes made before the database is open are queued in memory and written by
  the database's `ready` handler, before Dexie runs any queued transaction.
- On a viewer, writes to synced keys are ignored (and a throttled toast says the
  device only views); device-local keys still work. Three display choices
  (`privacy`, `density`, `color-theme`) stay changeable on a viewer, so the
  phone can still hide amounts; they are never sent, and the editor's next
  change to one of them wins again.
- The receipt sidecar travels as its whole value, like every other key.

### Groups (multi-part operations)

Some operations span several transactions and settings writes. `restoreBackup`
is images, one Dexie transaction, then 32 settings writes. `withSyncGroup(fn)`
gives every record written while `fn` runs the group's batch id and holds a Web
Lock for the group. A group batch is sent only after its closing record is
written. A group whose tab died (lock gone, no closing record) is never sent in
part; it is shown as unsent changes with the recovery actions. Restore runs in a
group, so a viewer sees the old state or the restored state, never a mixture.

### Flush

- One tab syncs at a time (Web Lock `budgetlens-sync`); others wait.
- One batch in flight. A batch is every record with the same batch id, in
  sequence order, sent as `{ id, epoch, baseRevision, ops }`. A group runs
  across several transactions while other tabs may keep writing, so its records
  can interleave with other batches. The batch sent is therefore the oldest
  batch widened to every batch whose records fall inside its sequence range;
  this keeps the exact order of changes, still shows the group to viewers all
  at once, and keeps the oldest batch's id so a retry sends the same id.
- **Idempotent retries.** The server records applied batch ids. A batch id it
  has seen returns the stored result instead of applying again, so a lost
  response followed by a retry is safe. The id check comes before the revision
  check.
- After success the batch's records are deleted and `revision` advances.
- Receipt images referenced by a sidecar value in the batch are uploaded first
  if the server lacks them (content-addressed, so retries do no harm). A hash
  that is no longer in local storage is skipped; it was removed again later.
- Network errors and 5xx retry with backoff. Everything else is a rejection.

### Rejections never leave devices silently diverged

Any rejection stops the flusher with the reason stored in `_sync`; the outbox is
kept. A banner on every screen reads "N changes on this device are not on the
server" and links to Settings → Server, which explains the reason and offers:

| Reason                                                                          | Offered actions                                                                                                                                |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `build` (server runs another build)                                             | Reload. The outbox resumes after the reload.                                                                                                   |
| `not-writer`                                                                    | Download a backup of this device's copy. Claim editing again (claim code), then resend. Or use the server's copy (backup is downloaded first). |
| `epoch` / `revision` (server replaced, restored or changed outside this device) | Replace the server copy with this device's copy (server snapshot first), or use the server's copy (backup is downloaded first).                |
| `constraint` / `invalid` / `too-large`                                          | Replace the server copy with this device's full copy (server snapshot first).                                                                  |

Every action needs a confirmation. Nothing is discarded automatically; "use the
server's copy" always downloads a backup of the local copy before replacing it.

### Full copy upload ("replace")

Used for the first upload, the recovery actions, and moving browser data in.
The client reads all synced tables, the synced settings and the highest outbox
sequence in one read transaction; uploads referenced receipt images; then sends
`POST /api/replace`. The server takes a snapshot, replaces everything in one
SQLite transaction, starts a **new epoch**, and returns it. The client then
deletes outbox records up to that sequence (they are in the copy) and records
the new epoch and revision. Records written after the read are sent normally.
A replace is refused while a group is open.

## Server

- Node 22.18 or later (built-in `node:sqlite` and type stripping, no build
  step): `node server/self-hosted/main.ts serve --data <dir> ...`.
- **Listens on a Unix socket** `<data>/budgetlens.sock`, mode `0600`, in a
  `0700` directory. `tailscale serve unix:<path>` supports this target on macOS
  and Linux (stated in `tailscale serve --help`, v1.104). `--tcp
127.0.0.1:<port>` is the fallback for Tailscale builds that cannot reach the
  socket (for example a sandboxed client).
- **Storage** (SQLite, WAL):

```sql
docs(tbl TEXT, id TEXT, json TEXT, rev INTEGER, deleted INTEGER, PRIMARY KEY (tbl, id))
uniq(tbl TEXT, idx TEXT, key TEXT, id TEXT, PRIMARY KEY (tbl, idx, key))
settings(key TEXT PRIMARY KEY, value TEXT, rev INTEGER, deleted INTEGER)
blobs(hash TEXT PRIMARY KEY, type TEXT, bytes BLOB, created TEXT)
batches(id TEXT PRIMARY KEY, epoch TEXT, revision INTEGER, at TEXT)
meta(key TEXT PRIMARY KEY, value TEXT)  -- epoch, revision, writer, claim code hash
```

- **Unique indexes.** The table definitions are shared with the client
  (`src/db/schema.ts`, no imports). The server derives the unique indexes from
  them and maintains `uniq` while applying, in op order, so a batch that would
  break `&[series+date]` (or any other unique index) is rejected as `constraint`.
- **Revision and epoch.** Every applied batch increments `revision`. `epoch` is
  a random id created at `init` and replaced by every replace, wipe or snapshot
  restore. Restoring a snapshot brings back old revision numbers, and the new
  epoch is what tells every device that its revision no longer means anything.
- **Build id.** The server reads `version.json` of the build it serves. Every
  API response carries it, and every API request must send `X-BudgetLens-Build`
  equal to it, or gets `409 build`.

### API

All under `/api`, JSON unless noted.

| Endpoint                         | Who                                     | What                                                                                                                                                                                                           |
| -------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/session`               | any                                     | `{ epoch, revision, buildId, role, writer }`                                                                                                                                                                   |
| `GET /api/changes?since=&epoch=` | any                                     | Changes after `since` (tombstones included) read in one SQLite read transaction, so the result is exactly the server state at `revision`. A different epoch, or `since=0`, returns a full copy (`full: true`). |
| `GET /api/events`                | any                                     | Server-sent events: `{ epoch, revision, buildId }` on every change.                                                                                                                                            |
| `GET /api/blobs/:hash`           | any                                     | Receipt image.                                                                                                                                                                                                 |
| `POST /api/blobs/missing`        | editor                                  | Which of these hashes the server lacks.                                                                                                                                                                        |
| `PUT /api/blobs/:hash`           | editor                                  | Upload an image; the server checks the SHA-256.                                                                                                                                                                |
| `POST /api/batch`                | editor                                  | Apply one batch.                                                                                                                                                                                               |
| `POST /api/replace`              | editor, or a claimer on an empty server | Full copy upload, new epoch.                                                                                                                                                                                   |
| `POST /api/claim`                | any device, with claim code             | Become editor when there is none.                                                                                                                                                                              |
| `POST /api/release`              | editor                                  | Stop being editor.                                                                                                                                                                                             |
| `POST /api/wipe`                 | editor                                  | Snapshot, then empty the server copy, new epoch.                                                                                                                                                               |

### Security

Checks run in this order on **every** route, including `GET`, SSE and static
files:

1. **Host** must be one of the configured names (the `*.ts.net` name). This
   comes first: under DNS rebinding the attacker's page is same-origin with
   itself and can set any header, but its `Host` is the attacker's name.
2. **Identity**: `Tailscale-User-Login` must equal the configured owner. Serve
   strips client-supplied copies of this header and does not set it for tagged
   devices or Funnel; shared-device users do get it, hence the allowlist.
3. **Writes** (`POST`, `PUT`) also need `Origin` equal to the server's own
   origin, `Sec-Fetch-Site: same-origin`, the custom header `X-BudgetLens: 1`,
   and the right `Content-Type`. No CORS headers are ever sent.
4. **Sizes**: 16 MB per batch, 256 MB per replace, 20 MB per image; JSON depth
   and op count are bounded.
5. Headers on every response: a CSP (`frame-ancestors 'none'`, `object-src
'none'`, `base-uri 'none'`, scripts from self), `X-Content-Type-Options:
nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store` on
   `/api`.

**Known limit.** Any process or user that can reach the listening address can
forge the identity header. With the Unix socket (`0600`, `0700` directory) that
is limited to the owning macOS user and root, who can read the SQLite file
anyway. With the `--tcp` fallback, _every_ local user and process can reach
`127.0.0.1` and forge headers; use it only on a single-user Mac. Never use
`tailscale funnel`. FileVault covers data at rest.

Privacy note: tailnet HTTPS puts the machine and tailnet names in public
Certificate Transparency logs; use a generic machine name.

### Snapshots and recovery

- `VACUUM INTO <data>/snapshots/<time>-<reason>.sqlite`: daily, and before every
  replace, wipe and restore. The newest 30 are kept.
- `budgetlens-server restore <snapshot>` (server stopped) snapshots the current
  file, copies the snapshot in and sets a **new epoch**. Viewers then reload
  from scratch, and the editor stops with the `epoch` rejection and asks the
  user which copy wins; the restored server is never overwritten silently, and
  never overwrites the editor silently.
- `budgetlens-server export` writes a v3 JSON backup from SQLite.

## Viewer read path

- Pull on start, on SSE events, on focus and `visibilitychange`, and every 30
  seconds while visible.
- **Apply** one pull in one Dexie transaction over all seven tables plus
  `_sync`: delete every id that is deleted _or_ changed, then `bulkAdd` the new
  values. Deleting first means a row moving into a unique key another row is
  leaving cannot collide. Settings are written synchronously at the end of the
  transaction callback (no `await` after them), so rows are never visible
  without their settings; previous values are restored if the transaction
  fails. `PREFERENCES_EVENT` fires after commit.
- **Full reload** (first load, new epoch, or any failed apply): download the full
  copy into memory first, then clear and refill in one transaction. An
  interruption at any point leaves the previous copy intact. A failed
  incremental apply falls back to one full reload; a failed full reload stops
  and shows the error instead of looping.
- A viewer with a different build never applies a pull; it asks for a reload.
- Status line: "View only. Data as of <time>." plus "Server unreachable" when
  it is.

### What a viewer turns off

- Hidden or disabled: import, add and edit entry points, restore, the
  "delete everything" server action, demo seeding, onboarding.
- Not mounted: `PaycheckRunner` and `ensureDemoData`. Anything else that tries
  to write is blocked by the middleware (Dexie writes fail with a read-only
  error and a toast) and the storage wrapper (synced keys are not written).
  Viewer pulls and Dexie upgrade transactions are the only Dexie writes allowed.

## Receipts

- The editor uploads images before the batch whose sidecar value refers to them.
- Viewers (and a new editor) fetch an image from `/api/blobs/:hash` the first
  time it is needed, check its hash, and keep it in the existing receipt store.
- **Backups on a viewer.** Export fetches every referenced image first. If any
  cannot be fetched (server asleep), the export still completes but says
  clearly how many images are missing from the file.
- The server deletes images that no current sidecar value refers to, a day after
  they stop being referenced (snapshots keep their own copies).

## Offline shell (service worker, server mode only)

- The server serves `/sw.js`, generated per build with the build id and the list
  of built files. Only server mode registers it; nothing else ships a worker.
- Install caches the shell and every built asset for that build. Navigations are
  network-first with a short timeout and fall back to the cached shell; hashed
  assets are cache-first; `/api` is never cached. The previous build's cache is
  kept, so an old tab can still load its lazy chunks.
- An old shell served from cache is the normal case: it starts, its first API
  call returns `409 build`, and it asks for a reload instead of syncing.

## Updating without breaking the live server

`pnpm self-hosted:update` pulls, installs, builds into a temporary directory
(`vite build --outDir`), copies the result to `<data>/app/builds/<build id>`,
and switches `<data>/app/current` with an atomic symlink rename. The server
resolves `current` per request, so it never serves a half-written build, and it
falls back to the previous builds for hashed assets. `dist/` is never served.
The three newest builds are kept.

## Delete everything, in server mode

Settings shows two separate actions instead of one:

- **Wipe the server copy** (editor only): server snapshot, then empty server, new
  epoch. The editor resets its own copy to match; viewers reload empty.
- **Reset this device**: clears this device's server-mode copy, its synced
  settings and its cached images, then reloads from the server. It never sends
  anything to the server. On the editor with unsent changes it is refused until
  the user downloads a backup and confirms.

The browser-mode data at the same origin is untouched by both.

## First load, interruption and other transitions

| Situation                                                                | Behaviour                                                                                                                            |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Empty server, editor has data (restored backup or uploaded browser data) | First flush is a full replace, which creates the first data epoch.                                                                   |
| Viewer's first load interrupted                                          | Download is held in memory and applied in one transaction, so either nothing or everything is stored. The next start retries.        |
| Editor's first replace interrupted                                       | The server applies replaces in one SQLite transaction with an idempotent id, so a retry either repeats the response or applies once. |
| Mode switch interrupted                                                  | Journaled marker; the next start completes the swap.                                                                                 |
| New editor with an empty local copy                                      | It downloads the server copy before it can edit.                                                                                     |
| Editor's local copy is not from this server's current epoch              | Flusher stops with `epoch` and the user chooses (see above).                                                                         |

## Desktop and iOS apps

Unchanged and local-only in v1. Tauri's CSP and the iOS origin keep them off the
server; connecting them would need a device token design.

## Install and run on macOS

`pnpm self-hosted:install --owner <login> --host <machine>.<tailnet>.ts.net`
(`scripts/self-hosted/install.sh`) never edits the Tailscale configuration or
system settings; it prints the commands instead:

1. Checks for Node 22.18 or later (the server runs TypeScript directly with
   `node:sqlite`, no build step).
2. Runs `init`, which creates `~/Library/Application Support/BudgetLens-Server`
   (`0700`), the database and `config.json` (`0600`), and prints the claim code.
   An existing configuration is kept.
3. Builds the app into `<data>/app` with the update flow (`--no-pull`).
4. With `--launch-agent` only, writes `~/Library/LaunchAgents/com.budgetlens.server.plist`
   (run at load, keep alive) and loads it. Without it, it prints the `serve`
   command.
5. Prints `tailscale serve --bg unix:<data>/budgetlens.sock`.

The Mac App Store build of Tailscale is sandboxed and may not be able to open a
socket under the user's Library. In that case run `serve --tcp 127.0.0.1:<port>`
and `tailscale serve --bg <port>`; the loopback port is then reachable by any
local user of the Mac, which the server warns about at start. Host, identity
and the write checks still apply to every request.

A sleeping Mac cannot serve; the phone then shows its replica read-only.

## Testing

- **Unit (Vitest, `fake-indexeddb`)**: capture of every mutate type, including
  failures, aborts, `startsWith().delete()`, `clear()`, upgrades and groups;
  settings capture ordering; mode swap journaling; viewer apply with unique-key
  moves; full reload atomicity; flush idempotency and rejection handling against
  an in-process server.
- **Server (Vitest, temp SQLite)**: auth order (Host before identity, on GET,
  SSE and static), CSRF checks, size limits, batch idempotency, epoch and
  revision rejections, unique index enforcement, writer designation and
  release, replace and wipe snapshots, restore epoch, blob hash checks.
- **Browser (Playwright)**: a real server on a Unix socket behind a small proxy
  that adds the identity header like `tailscale serve` does; an editor context
  and a viewer context. Edits flow to the viewer; the viewer cannot edit; the
  server refuses a forged viewer write; the viewer reads with the server down;
  epoch change reloads the viewer and stops the editor; mode on, off and on
  again at one origin keeps both data sets.

## PR plan

| #   | PR                  | Contents                                                                                                                                                |
| --- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Design              | This document.                                                                                                                                          |
| 2   | Capture             | Mode module and settings swap, server-mode database, DBCore capture into the outbox, settings capture, groups. Inert without the server.                |
| 3   | Server              | `server/self-hosted/`: storage, API, security, static serving, snapshots, CLI.                                                                          |
| 4   | Sync                | Flusher, viewer pulls, roles and read-only UI, recovery flows, epoch and build gating, receipts, server-mode delete actions, two-context browser tests. |
| 5   | Offline and install | Service worker, update-and-swap, install script, README, offline and mode-switch browser tests.                                                         |

## Review requirements and where they are met

1. Outbox in the same IDB transaction, per-transaction batch, discarded on
   abort, failures excluded, no I/O inside: "Capture".
2. `deleteRange` keys resolved in the transaction; `modify`/`update` as full
   puts: "Capture", table of Dexie behaviour.
3. Batch ids, one in flight, one flushing tab: "Flush".
4. Rejections visible with explicit safe recovery: "Rejections never leave
   devices silently diverged".
5. Epoch: "Revision and epoch", "Snapshots and recovery".
6. Build id gating, cached old shells: "Build id", "Offline shell".
7. Synchronous settings capture in one ordered stream; restore never half
   visible: "Settings", "Groups", "Viewer read path".
8. Receipts on demand and honest backups: "Receipts".
9. Unique indexes on the server; viewer apply falls back to one full reload:
   "Unique indexes", "Viewer read path".
10. Host first on every route, identity, Origin, Sec-Fetch-Site, custom header,
    sizes, Unix socket: "Security".
11. Build elsewhere and swap: "Updating without breaking the live server".
12. Wipe server vs reset device: "Delete everything, in server mode".
13. Turning on with data, turning off, interrupted first load: "Mode selection
    and switching", "First load, interruption and other transitions".
