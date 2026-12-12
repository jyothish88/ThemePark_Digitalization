# ADR 006: Stripe payment intent and webhook move to Phase 3

Date: 2026-12-12 · Status: accepted

**Context.** The prompt lists the Stripe PaymentIntent and webhook under dining-svc in Phase 2. The webhook must be reachable from Stripe and must verify the signature against the raw request body. Internal services sit behind the BFF and parse JSON before routing.

**Decision.** Build the payment intent and webhook in Phase 3, in the BFF's dining module (the public edge), which records results through dining-svc. Orders already work without payment.

**Consequences.** The `payments` table exists but is unused until Phase 3.
