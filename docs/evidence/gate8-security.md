# Gate 8: security and quality hardening

The repo has no GitHub remote yet, so CodeRabbit and CodeQL could not run on a pull request. Every other scanner in
`.github/workflows/security.yml` was run locally with the same settings.

## Semgrep (same command as CI)
- First scan: 19 findings and 1 parse error.
  - **`ci.yml` was invalid YAML** (`${{ }}` inside a `{ }` mapping), so GitHub would have rejected the workflow. Fixed.
  - 11 workflow actions on mutable tags (one on `@master`) → pinned to commit SHAs.
  - Dependabot without a cooldown → 7-day cooldown on all three ecosystems.
  - pnpm supply-chain settings → `blockExoticSubdeps`, `trustPolicy: no-downgrade`, `minimumReleaseAge`
    (1 day for now: 148 locked packages are newer than 7 days; raise later).
  - 2 "raw HTML" hits in the BFF were internal API paths built from validated ids → escaped and marked as reviewed.
- Final scan with `--error`: exit 0.

## Planted vulnerability: caught and fixed
- Branch `demo/planted-nosql-injection`, commit `39cb7ae`: `POST /notifications/read` spread the client's
  `filter` into the Mongo update. `{"filter": {"userId": {"$ne": ""}}}` would mark every guest's notifications read.
- **The registry rule packs did not catch it.** Added the project rule `.semgrep/parkpal.yml`: request input
  reaching a Mongoose filter without `validate()`, with its own tests in `.semgrep/parkpal.ts`, run in CI.
- The rule flags it, exit 1: `gate8-semgrep-planted-finding.txt`.
- Fix `cde897e` restores zod validation; the rescan exits 0. Merged with `--no-ff` as `0fef678`.

## ZAP (zaproxy/zap-stable)
- API scan of all 25 guest BFF paths from `/openapi.json`: 120 checks passed, 0 warnings (`gate8-zap-api.json`).
- Baseline scan of `/docs`: first run had 3 medium CSP findings and 2 low. Fixes:
  - Services answer JSON only, so they now send `default-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'`,
    plus `Permissions-Policy` and `Cross-Origin-Embedder-Policy`.
  - `/docs` gets its own policy: Swagger UI's inline `<style>` is allowed by hash, with no `unsafe-inline` styles or `https:` wildcards.
  - The `/docs` → `/docs/` redirect is sent by the BFF, because Express's static handler replaced the policy.
- Final baseline: no medium or high findings (`gate8-zap-baseline.html`). What's left is low or informational
  (cacheable static files, a timestamp in Swagger's bundle).

## Dependencies
`pnpm audit --audit-level high`: passes (0 high or critical, 8 moderate).

## Accessibility
`apps/shell/e2e/a11y.spec.ts`: axe WCAG 2.1 A/AA (contrast included) on 12 guest screens, plus a keyboard-order check on sign-in. Both pass.
- Fixed: a slide indicator labelled without a role, `autocomplete="password"` (now `current-password`), and a disabled
  Sign in button that Tab skipped (it now explains what's missing). Five cards had spoken labels that didn't match their
  text (WCAG 2.5.3); the visible text is now their name.

## Not done
- CodeRabbit and CodeQL on a real PR, and a green `security.yml` run on GitHub: need a GitHub repo.
- Gitleaks and Trivy not run locally.
- The ops console in the web host is not covered by the axe pass.
