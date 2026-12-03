# ClearSplit Security & Privacy Architecture

ClearSplit follows a **zero-trust, non-custodial payment model** paired with **LGPD privacy-by-default** boundaries. Clients, URLs, and webhook callers are treated as untrusted.

## Threat Matrix & Controls

| Attack Vector / Risk | Defense Implemented | Verification |
| --- | --- | --- |
| **Payment redirection (swapping Pix key)** | `POST /api/payments/intents` rejects client-supplied Pix keys or amounts (`.strict()` Zod schema). Both values are derived strictly from the server ledger and leader registry, then bound into a SHA-256 `destinationFingerprint` and HMAC-SHA256 `paymentToken`. | `fintech-security.test.ts` (`409 PAYMENT_TAMPER_DETECTED`) |
| **Amount tampering** | Webhook `amountCents` and `destinationFingerprint` are verified against the immutable payment intent snapshot before any ledger write. | `fintech-security.test.ts` (`409 PAYMENT_TAMPER_DETECTED`) |
| **Forged webhooks** | `POST /api/webhooks/payments` authenticates `x-clearsplit-signature: t=<unix>,v1=<hex>` over exact raw bytes (`await request.text()`) using HMAC-SHA256 and `crypto.timingSafeEqual`. | `fintech-security.test.ts` (`401 WEBHOOK_INVALID_SIGNATURE`) |
| **Replay attacks** | Webhook timestamps older than `300s` (or > `60s` ahead) are rejected; processed `eventId` values are deduplicated uniquely. | `fintech-security.test.ts` (`401 WEBHOOK_REPLAY_EXPIRED` / `200 deduplicated`) |
| **Double-charging / retry collisions** | Write endpoints require `Idempotency-Key`, store a SHA-256 hash of canonical JSON payload, replay identical retries, and reject mismatched payload reuse with `409 IDEMPOTENCY_CONFLICT`. | `fintech-security.test.ts` |
| **Double-spending / race conditions** | Deterministic ascending key lock ordering (`KeyedLockManager` + Postgres `SELECT ... FOR UPDATE`) combined with a strict finite state machine (`pending -> settled -> refunded`). | `runConcurrencyStressTest` (5 parallel attempts: 1 settled, 4 blocked) |
| **Silent ledger tampering** | Immutable double-entry ledger (`SUM(amountCents) === 0`) linked in a SHA-256 hash chain (`entryHash = SHA256(prevHash | sequence | lines)`). Edits, deletions, and refunds append balanced reversals rather than mutating history. | `verifyLedgerIntegrity()` |
| **Visitor abuse / Pix key injection** | Unauthenticated visitors stay in isolated in-memory demos and receive `401 AUTH_REQUIRED` on `PATCH /api/workspace`, `POST /api/payments/manual`, `POST /api/members`, and `DELETE /api/members/[id]`. | `http.ts` + API routes |
| **PII / secret leakage (LGPD)** | `buildWorkspaceSnapshot()` projects internal state into a `PublicWorkspaceSnapshot` DTO that strips raw `pixKey`, member emails, `paymentToken`, `receiverPixKeySnapshot`, and internal audit logs; `brCode` is omitted from settled payments. | `fintech-security.test.ts` |
| **Open redirects & XSS** | Strict CSP (`frame-ancestors 'none'`, `object-src 'none'`), production-only HSTS, `X-Frame-Options: DENY`, Pix key sanitizer blocking URLs/control chars, and relative-only `next` path sanitizer. | `next.config.ts` + `auth-public.test.ts` |
| **Brute-force / API flooding** | Sliding-window rate limiter on all write routes returning `429 Too Many Requests` with `Retry-After`. | `fintech-security.test.ts` |

## Non-Custodial & LGPD Model

- **Non-custodial (BCB Pix):** ClearSplit never connects to bank accounts, holds funds, or initiates financial transfers. Authenticated leaders generate standard static EMVCo Pix QR codes (`br.gov.bcb.pix` with CRC16-CCITT) locally, and payers are explicitly instructed to verify the recipient full name and exact amount inside their banking app before confirming.
- **Data minimization & erasure (LGPD Art. 18, VI):** Group participants only require a display name. Leaders can erase all stored group data at any time from the Leader Panel (`DELETE /api/workspace`).
- **Demo isolation:** Visitors explore a preloaded demo using simulated Pix payloads (`br.gov.bcb.pix.sim` / `SIMULATION ONLY`) with zero database writes.
