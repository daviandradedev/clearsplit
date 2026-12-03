# ClearSplit Architecture

## Overview

ClearSplit is a full-stack group bill splitting and non-custodial Pix settlement application built on Next.js 16 (App Router), React 19, TypeScript, PostgreSQL, and `@daviandrade/ui`.

## Core Layers

1. **Pure Domain Core (`src/lib/fintech/`)**
   - `money.ts`: Integer-cent arithmetic (`splitEquallyCents`) with deterministic remainder distribution and localized BRL parsing/formatting.
   - `ledger.ts`: Append-only double-entry journal (`SUM(amountCents) === 0`), SHA-256 hash chain (`verifyLedgerIntegrity`), balance derivation, and Minimum Cash Flow debt simplification (`simplifyDebts`).
   - `pix.ts`: Strict Brazilian Pix key validation (CPF/CNPJ check digits, E.164 `+55` phone, email, EVP UUID) and static EMVCo BR Code assembly with CRC16-CCITT (`br.gov.bcb.pix` for real keys, `br.gov.bcb.pix.sim` for demo keys).
   - `security.ts`: Canonical JSON, SHA-256 destination fingerprints, HMAC-SHA256 payment tokens and webhook signatures with constant-time comparison, and sliding-window rate limiting.
   - `engine.ts`: Keyed lock manager (`KeyedLockManager`), idempotency store, expense CRUD via balanced reversals, participant CRUD, signed payment intents, webhook state machine, and manual cash/external payment recording.
   - `store.ts`: Transactional PostgreSQL persistence (`SELECT ... FOR UPDATE` row locking) for authenticated users, in-memory isolation for visitors, and LGPD DTO projection (`buildWorkspaceSnapshot`).

2. **Unified HTTP API Layer (`src/lib/api/http.ts` + `src/app/api/`)**
   - Centralizes session lookup, `401 AUTH_REQUIRED` enforcement, rate limiting, safe JSON parsing, visitor cookie handling, and `PublicWorkspaceSnapshot` serialization across all REST endpoints.

3. **Zero-Dependency Receipt Exporter (`src/lib/receipt-export.ts`)**
   - Renders third-person thermal-style group receipts to PNG (Canvas) and PDF (pure PDF 1.4 stream builder with embedded JPEG) directly in the browser.

4. **Shared Shell & SSO (`@daviandrade/ui` + `auth.daviandrade.dev`)**
   - Consumes the ecosystem shell, visitor prompt modal, system error pages, PT/EN i18n cookies, and Better Auth one-time-token SSO bootstrap with daily client-side `SessionKeepAlive`.
