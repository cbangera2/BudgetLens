# Self-hosted mode

An optional way to keep one copy of your BudgetLens data on your own Mac and view it from your
phone. The Mac is the only device that edits. Phones and other browsers view a full copy that
stays readable while the Mac is asleep. Nothing leaves your tailnet.

If you do not set this up, nothing changes: the public site and the desktop and iOS apps keep
their data in that browser or app, exactly as before. The design is in
[SELF_HOSTED_DB_DESIGN.md](SELF_HOSTED_DB_DESIGN.md).

## What you need

- A Mac with this repository checked out, Node 22.18 or later and pnpm.
- Tailscale on the Mac and the phone, signed in to the same tailnet, with HTTPS certificates
  enabled for the tailnet.

## Install

From the repository on the Mac:

```bash
pnpm install
pnpm self-hosted:install --owner <your tailscale login> --host <mac>.<tailnet>.ts.net:8444
```

This creates `~/Library/Application Support/BudgetLens-Server`, builds the app into it and prints
a one-time **claim code**. Keep the code for the next step. Add `--launch-agent` to start the
server at every login (it writes `~/Library/LaunchAgents/com.budgetlens.server.plist`); add
`--data <dir>` to use another folder.

Without `--launch-agent`, start the server yourself and leave it running:

```bash
node server/self-hosted/main.ts serve --data "$HOME/Library/Application Support/BudgetLens-Server"
```

Then publish it on your tailnet (tailnet only; do not use `tailscale funnel`). Run
`tailscale serve status` first: serving on a port that is already listed replaces that entry. The
commands here use port 8444, which must match the port given to `--host`:

```bash
tailscale serve --bg --https=8444 "unix:$HOME/Library/Application Support/BudgetLens-Server/budgetlens.sock"
```

The server listens only on a Unix socket that only your user can open (`0600`). If your Tailscale
client cannot open the socket (the Mac App Store build is sandboxed), use a loopback port instead:

```bash
node server/self-hosted/main.ts serve --data "$HOME/Library/Application Support/BudgetLens-Server" --tcp 127.0.0.1:8787
tailscale serve --bg --https=8444 8787
```

Other user accounts on the same Mac can then reach that port. Requests still need the right
host name, a Tailscale identity that matches `--owner`, and, for writes, the editor device.

## Make the Mac the editor

1. On the Mac, open `https://<mac>.<tailnet>.ts.net:8444`.
2. Go to **Settings → Server**, enter the claim code and choose **Make this device the editor**.
3. To bring over what you already have in "This browser" mode at the same address, choose
   **Upload this browser's data**. Otherwise restore a JSON backup or start fresh.

Need a new code? `node server/self-hosted/main.ts claim-code --data <dir>`.

## View on the phone

Open the same address on the phone and add it to the Home Screen. It downloads a full copy and
shows **View only**. Edit buttons are hidden, imports and paycheck rules do not run, and the server
refuses writes from any device that is not the editor. Privacy mode, density and the color theme
are per device and can still be changed.

When the Mac is asleep the phone opens its saved copy and shows when it was last updated.

## Changing the editor

There is only ever one editor. To move editing to another device, choose **Stop editing on this
device** on the old one (it must have sent everything first), then claim with a new code on the
new one. If the old editor is lost, run `node server/self-hosted/main.ts release-writer --data <dir>`
on the Mac, then claim again.

## When something goes wrong

Sync never drops changes on its own. If the server refuses a change or the copies disagree, a
banner and **Settings → Server** explain what happened and offer:

- **Download backup** of this device's copy (always first);
- **Try again** or **Reload**;
- **Replace the server copy** with this device's copy (type `REPLACE`);
- **Use the server's copy** on this device (type `USE SERVER`; a backup downloads first).

The server keeps daily snapshots (the newest 30) in `<data>/snapshots`, and one before every
replace, wipe or restore. To roll back, stop the server and run
`node server/self-hosted/main.ts restore <snapshot file> --data <dir>`.

## Delete everything

**Settings → Server** has two separate actions:

- **Wipe the server copy** (editor only, type `WIPE`): snapshots, then empties the server. All
  devices follow.
- **Reset this device** (type `RESET`): clears this device's copy and reloads it from the server.
  Nothing is sent to the server.

Neither touches "This browser" data at the same address.

## Updating

```bash
pnpm self-hosted:update
```

This pulls, installs and builds into a staging folder, then switches the served build in one step,
so the running server never serves a half-built app. Open tabs offer a reload. If the server code
changed, restart it: `launchctl kickstart -k gui/$(id -u)/com.budgetlens.server`, or stop and start
it yourself. Use `--data <dir>` for a non-default folder.

## Other commands

```bash
node server/self-hosted/main.ts status --data <dir>     # epoch, revision and editor
node server/self-hosted/main.ts snapshot --data <dir>   # snapshot now
node server/self-hosted/main.ts export --data <dir> --out backup.json   # BudgetLens backup file
```

## Turning it off

Stop the server (`launchctl bootout gui/$(id -u)/com.budgetlens.server` if you used the launch
agent) and remove its serve entry with `tailscale serve --https=8444 off` (`tailscale serve reset`
would remove every entry). Opening the app anywhere
else uses "This browser" mode as before; a browser that switches back restores its own data.
