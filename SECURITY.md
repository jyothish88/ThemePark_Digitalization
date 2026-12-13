# Security

This file tracks the security controls in ParkPal, the issues that have been found and fixed, and the risks that are still open. Update it whenever you fix a finding or accept a risk. Scan evidence is in [docs/evidence/gate8-security.md](docs/evidence/gate8-security.md).

## Reporting a vulnerability
Don't open a public issue. Contact the repository owner privately through GitHub. Include the steps to reproduce it and the affected endpoint or file.

## 1. Controls in place
| Area | Control | Where |
|---|---|---|
| Authentication | 15-minute HS256 access JWT with a pinned algorithm and issuer. Opaque refresh token stored in Redis, valid once (GETDEL rotation) and revocable. | `services/bff/src/auth.ts` |
| Passwords | Hashed with argon2 | `packages/db` seed, BFF auth module |
| Authorization | Role checks (guest, staff, kitchen) on the Ops BFF. Each user can reach only their own resources. | `services/bff/src/modules/*` |
| Service-to-service | Shared internal token on every BFF → service call. Services aren't exposed publicly. | `services/shared/src/server.ts` |
| Input validation | Zod on every body, query and event. Project Semgrep rule blocks Mongo filters built from request input. | `packages/contracts`, `.semgrep/parkpal.yml` |
| Rate limits | Redis-backed limits: login 5/min, signup 10/h, refresh 30/min (per IP); booking and ordering 10/min (per user) | `services/bff/src/middleware.ts` |
| Bot protection | Cloudflare Turnstile on pass booking and food orders, when configured | `services/bff/src/middleware.ts`, `TURNSTILE_SECRET` |
| Duplicate requests | `Idempotency-Key` required on pass and order POSTs; replays return the stored response | `services/bff/src/middleware.ts` |
| Overbooking | Atomic Redis seat counters plus a Postgres check constraint (`booked <= capacity`) | `services/pass-svc/src/slots.ts` |
| Pass QR codes | HMAC-SHA256 signed tokens | `services/pass-svc/src/booking.ts` |
| Payments | Stripe webhooks accepted only with a valid signature | BFF dining module, integration test |
| HTTP headers | helmet. A strict CSP for JSON (`default-src 'none'`, `frame-ancestors 'none'`). A hash-based CSP for `/docs`. Permissions-Policy and COEP. | `services/bff/src/app.ts` |
| CORS | Allow-list from `CORS_ORIGINS` | `services/bff/src/env.ts` |
| Realtime | Socket.IO handshake requires a valid JWT. Users join only their own room; staff join `ops`. | `services/bff/src/realtime.ts` |
| Errors | Unknown errors return a generic message and a traceId, with no stack traces | `services/shared/src/errors.ts` |
| Client token storage | Expo SecureStore on iOS and Android, `sessionStorage` on the web | `apps/shell/src/shell/tokens.ts` |
| Secrets | `.env` is generated per machine with random values and is git-ignored. Startup env checks reject weak JWT secrets (32+ chars). | `scripts/gen-env.mjs`, `*/src/env.ts` |
| Supply chain | Actions pinned to commit SHAs. Dependabot with a 7-day cooldown. pnpm `blockExoticSubdeps`, `trustPolicy: no-downgrade` and `minimumReleaseAge`. Frozen lockfile in CI. | `.github/`, `pnpm-workspace.yaml` |

## 2. Automated review and scanning
| Tool | What it checks | When |
|---|---|---|
| CodeRabbit | AI review of every PR | PR (`.coderabbit.yaml`) |
| CodeQL (security-extended) | Static analysis of JS/TS | PR, push to main, weekly |
| Semgrep | OWASP Top 10, Node.js, TypeScript, React and secrets packs, plus the project rule and its tests | PR, push, weekly |
| Gitleaks | Secrets in the full git history | PR, push, weekly |
| Trivy | Vulnerable dependencies, secrets and misconfigurations (HIGH and CRITICAL fail the build) | PR, push, weekly |
| pnpm audit | Dependency CVEs (high and above fail the build) | PR, push, weekly |
| OWASP ZAP | API scan of all 25 BFF paths, plus a baseline scan of `/docs` | Run locally in Phase 8 |
| axe (Playwright) | WCAG 2.1 AA on 12 guest screens | `pnpm --filter @parkpal/shell e2e` |

## 3. Issues found and fixed
| ID | Date | Severity | Issue | Fix | Status |
|---|---|---|---|---|---|
| SEC-01 | 2026-12-13 | High | Planted NoSQL injection: `POST /notifications/read` spread the client's `filter` into a Mongo update, so `{"userId":{"$ne":""}}` marked every guest's notifications read. The registry packs missed it. | Added the project Semgrep rule (it fails the build), restored Zod validation (`ids: uuid[] 1..100`) in `services/notifier-svc/src/app.ts` | Fixed (`cde897e`, merged `0fef678`) |
| SEC-02 | 2026-12-13 | Medium | `ci.yml` was invalid YAML, so CI would never have run | Rewrote the workflow | Fixed |
| SEC-03 | 2026-12-13 | Medium | 11 GitHub Actions on mutable tags, one of them `@master` | Pinned to commit SHAs | Fixed |
| SEC-04 | 2026-12-13 | Low | Dependabot had no cooldown, and pnpm had no supply-chain guards | 7-day cooldown, `blockExoticSubdeps`, `trustPolicy`, `minimumReleaseAge` | Fixed |
| SEC-05 | 2026-12-13 | Low | Semgrep flagged 2 "raw HTML" spots in the BFF: internal paths built from ids | Escaped them and marked them as reviewed (the ids are already validated) | Fixed |
| SEC-06 | 2026-12-13 | Medium | ZAP: 3 CSP findings (missing or weak policy, inline styles in `/docs`) | Strict JSON-API CSP, a hashed policy for `/docs`, BFF-owned `/docs/` redirect, Permissions-Policy and COEP | Fixed; rescan has no medium or high findings |
| SEC-07 | 2026-12-13 | Low | Accessibility: wrong `autocomplete` on the password field, a disabled button Tab couldn't reach, mismatched labels | Fixed; axe is clean | Fixed |
| SEC-08 | 2026-12-13 | Medium | Duplicate bookings on mobile: idempotency keys used Web Crypto, which Hermes doesn't have | Key generation that doesn't need Web Crypto | Fixed (`f52abd8`) |

## 4. Open risks
| ID | Risk | Likelihood / impact | Mitigation or next step |
|---|---|---|---|
| R-01 | CodeRabbit, CodeQL, Gitleaks and Trivy haven't run on GitHub yet, so issues they would catch are unknown | Medium / Medium | Push, open the `demo/pr-review` PR, and confirm `security.yml` is green |
| R-02 | 8 moderate npm advisories remain | Low / Low-Medium | Dependabot PRs; review them before release |
| R-03 | `minimumReleaseAge` is 1 day rather than 7 (148 locked packages are newer than 7 days) | Low / Medium (a malicious release could get in) | Raise it to 7 days once the lockfile settles |
| R-04 | JWTs are HS256 with one shared secret, and an access token can't be revoked before its 15 minutes run out | Low / Medium | Move to asymmetric keys (EdDSA) with a key id and rotation; add a denylist on logout if needed |
| R-05 | The internal token is one shared secret for all services, and service traffic is plain HTTP | Low / High if the network is breached | Production: mTLS through a service mesh, a separate identity per service, NetworkPolicies |
| R-06 | Web tokens are in `sessionStorage`, which an XSS attack could read | Low / High | Strict CSP and React escaping help. Consider an httpOnly SameSite cookie for the refresh token. |
| R-07 | Turnstile and Stripe fall back to mock mode when unset, and the bot check is skipped with only a log warning | Medium in production / Medium | Make these settings required when `NODE_ENV=production` |
| R-08 | Swagger UI at `/docs` is public | Low / Low | Turn it off or protect it in production |
| R-09 | The ops console in the web host isn't covered by the axe accessibility pass | Medium / Low | Add ops screens to `a11y.spec.ts` |
| R-10 | The planned legacy turnstile integration (VPN, adapter, offline allow-list) doesn't exist yet | n/a / High when built | Follow `docs/diagrams/05-legacy-integration.md`: mTLS, an anti-corruption layer, signed allow-lists, replay protection |
| R-11 | The Kafka dead-letter topic has no alert or replay tool, so failed events could pile up unnoticed | Medium / Medium | Add a DLQ-size alert in Grafana and a replay script |
| R-12 | Dev infrastructure (Redpanda Console, Kafka Connect, Postgres, Mongo, Redis) runs without TLS and with default ports on localhost | Low locally | Never expose it. Production uses managed services with TLS and authentication. |
| R-13 | The Helm chart has never been rendered or scanned (no image signing, no admission policy enforced) | n/a / Medium at deploy | Run `helm template` with Trivy config scanning, cosign signing and a policy controller before any deployment |

## 5. Security rules for contributors and agents
- Never commit `.env`, keys or tokens, and never print them in logs or output.
- Validate everything that crosses a trust boundary (HTTP, Kafka, webhooks) with Zod.
- Don't build Mongo or SQL queries from raw request input.
- Every PR goes through CodeRabbit and `security.yml`. Don't merge with failing or skipped checks.
- New third-party integrations go behind an env setting, with a documented fallback.
- Record every fixed finding in section 3, and every accepted risk in section 4.
