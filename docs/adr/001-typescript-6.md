# ADR 001: Pin TypeScript to 6.0.x

Date: 2026-12-12 · Status: accepted

**Context.** The latest TypeScript is 7.x (native compiler). typescript-eslint 8.x supports `typescript >=4.8.4 <6.1.0`, so TS 7 breaks linting.

**Decision.** Pin `typescript@~6.0.3` at the workspace root.

**Consequences.** Lint and typecheck share one compiler. Revisit when typescript-eslint supports TS 7 (Dependabot will propose it).
