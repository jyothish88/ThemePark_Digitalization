# Gate 6: swap one MFE without rebuilding the host

Web runtime: `apps/web-host` (Rsbuild + Module Federation 2) loads each MFE remote at run time.
Remote URLs come from `mfe-manifest.json`, which is fetched with `cache: 'no-store'` when the page starts.
It is a plain file in the deployed host, so you can edit it after the build.

## Steps (run 2026-12-12)

1. Build the host once: `pnpm --filter @parkpal/web-host web:build`, then serve it:
   `node scripts/serve-static.mjs apps/web-host/dist-web 3300`.
2. Build `mfe-pass` v1: `pnpm --filter @parkpal/mfe-pass web:build`. Copy `dist-web` to a `mfe-pass-v1` folder and serve it on 3112.
   Point `apps/web-host/dist-web/mfe-manifest.json` → `"mfe_pass": "http://localhost:3112/mf-manifest.json"`.
   The Passes page shows **"My passes"** (`gate6-1-pass-v1.jpg`).
3. Change the heading in `packages/mfe-pass/src/screens.tsx` to "Your virtual passes".
   Rebuild **only** `mfe-pass`, copy it to `mfe-pass-v2`, and serve it on 3122.
4. Edit only the deployed manifest: `"mfe_pass": "http://localhost:3122/mf-manifest.json"`. Reload the page.
   The host shows **"Your virtual passes"** (`gate6-2-pass-v2.jpg`).
5. Check: an md5 of every host file except `mfe-manifest.json`, taken before and after, matched.
   The host was not rebuilt or changed. Rolling back means pointing the manifest at 3112 again.

The demo label was reverted afterwards.

## Other Gate 6 checks

- Live pause (`gate6-3-guest-sees-pause.jpg`): staff paused Sky Drop in the ops console on the web host, choosing "Technical" as the reason.
  A guest tab on the Sky Drop page switched to "Paused · Technical" without a reload.
  The change travels by CDC: Postgres → Debezium → `pg.public.rides` → the BFF → Socket.IO.
- Ops console overview: `gate6-4-ops-overview.jpg`.
- Role checks on the Ops BFF:

  | Request | Result |
  |---|---|
  | Guest token, `GET /ops/kpis`, `/ops/rides`, `/ops/alerts`, `/ops/cafes` | 403 |
  | Guest token, `PATCH /ops/rides/sky-drop/status` | 403 |
  | No token | 401 |
