# budgetlens-sync

Cloudflare Worker for device sync. It stores one encrypted blob per vault in a
Durable Object (free plan is enough). The encryption key is derived on the
device from the sync code and is never sent here.

`.github/workflows/deploy-sync.yml` deploys it from `main`. To run your own,
deploy with `npx wrangler deploy` from this folder, change `ALLOWED_ORIGINS`,
and build the app with `VITE_SYNC_URL` set to the Worker's address. A desktop
build also needs that address in both CSP lines of `src-tauri/tauri.conf.json`.

`MAX_VAULTS` caps how many separate sync codes the server accepts (default 3),
so a public copy of the app cannot fill your account.
