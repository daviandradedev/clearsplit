# ClearSplit

Group bill splitting and non-custodial Pix settlement built on a double-entry SHA-256 hash-chained ledger, idempotency keys, deterministic concurrency locks, static BCB Pix QR codes, and PNG/PDF receipt export.

Live app: [clearsplit.daviandrade.dev](https://clearsplit.daviandrade.dev)

> **Non-custodial & LGPD notice:** ClearSplit never accesses bank accounts or holds funds. Visitors explore an isolated demo (`br.gov.bcb.pix.sim`); authenticated users generate real static BCB Pix QR codes (`br.gov.bcb.pix`), keep raw keys masked on shared views, and can erase their group data at any time.

---

## English

### What it does

- **Group bill splitting in integer cents:** Splits bills deterministically with zero floating-point drift and minimizes transfers via a Minimum Cash Flow solver.
- **Immutable double-entry ledger + SHA-256 hash chain:** Balances are derived from balanced journal entries (`SUM(amount_cents) === 0`). Edits, deletions, and payment reversals append immutable reversal entries instead of mutating history.
- **Static BCB Pix QR + manual contributions:** Authenticated group leaders manage participants, register a real Pix key (CPF, CNPJ, email, `+55` phone, or EVP), generate EMVCo CRC16-CCITT QR codes, and record cash, external Pix, or bank-transfer payments.
- **Exportable group receipts:** Generates third-person thermal-style receipts exportable directly to PNG and PDF with zero external rendering dependencies.
- **LGPD & anti-tamper security:** Payment amounts and destinations are derived server-side, cryptographically bound to a SHA-256 `destinationFingerprint` + HMAC-SHA256 `paymentToken`, and stripped of raw PII/secrets before serialization to the client.
- **Visitor demo + shared SSO:** Works immediately without login (preloaded demo in memory, zero DB writes). Sign in via [auth.daviandrade.dev](https://auth.daviandrade.dev) to persist workspaces in PostgreSQL with `SELECT ... FOR UPDATE` row locking.

### Key engineering choices

- **Zero-trust payment & LGPD architecture:** See [docs/SECURITY.md](./docs/SECURITY.md) for the threat model, cryptographic controls, and privacy boundaries.
- **Shared design system:** Consumes [`@daviandrade/ui`](https://www.npmjs.com/package/@daviandrade/ui) ([GitHub](https://github.com/daviandradedev/daviandrade-ui) · [Storybook](https://ui.daviandrade.dev)), authored by Davi Andrade, for shared UI primitives, visitor prompts, system pages, and WCAG 2.2 AA accessibility.
- **Local port 3400:** Runs alongside `daviandradedev-auth` (3100), `daviandrade-portfolio` (3200), and `riteflow` (3300).

### Stack

Next.js 16 · React 19 · TypeScript · `@daviandrade/ui` · Tailwind CSS 4 · PostgreSQL (`pg`) · Better Auth · Zod · `qrcode` · Sonner · Vitest · `axe-core`

### Run locally

```bash
git clone https://github.com/daviandradedev/clearsplit.git
cd clearsplit
pnpm install
cp .env.example .env.local
pnpm dev
```

Open [http://localhost:3400](http://localhost:3400).

### Scripts

| Command | Description |
| --- | --- |
| `pnpm dev` | Start dev server on port 3400 |
| `pnpm test` | Run fintech security, concurrency, LGPD, receipt export, auth, and `axe-core` tests |
| `pnpm lint` | Run ESLint (`--max-warnings 0`) |
| `pnpm check-types` | Run TypeScript strict check |
| `pnpm build` | Production build |

---

## Português

### O que faz

- **Divisão de contas em centavos inteiros:** Divide despesas de forma determinística sem erro de ponto flutuante e reduz transferências cruzadas com o algoritmo *Minimum Cash Flow*.
- **Livro-razão de partidas dobradas encadeado em SHA-256:** Saldos são calculados a partir de lançamentos balanceados (`SUM(amount_cents) === 0`). Edições, exclusões e estornos registram lançamentos inversos imutáveis (*reversals*).
- **QR Code Pix estático (BCB) e contribuições fora do app:** Líderes autenticados gerenciam participantes, cadastram chave Pix real (CPF, CNPJ, e-mail, celular `+55` ou chave aleatória), geram QR Code padrão EMVCo + CRC16-CCITT e registram pagamentos em espécie, Pix externo ou transferência.
- **Extrato exportável em imagem e PDF:** Gera comprovante impessoal do grupo em formato de cupom, pronto para baixar em PNG ou PDF sem dependências pesadas.
- **LGPD e proteção contra adulteração:** Valores e chaves de destino são calculados exclusivamente no servidor, assinados com `destinationFingerprint` SHA-256 + `paymentToken` HMAC-SHA256, e higienizados antes do envio ao navegador (sem chaves brutas ou tokens).
- **Modo demonstração + SSO compartilhado:** Visitantes exploram imediatamente com dados de exemplo (sem gravação no banco). Ao entrar pelo [auth.daviandrade.dev](https://auth.daviandrade.dev), o grupo real é salvo no PostgreSQL com transações `SELECT ... FOR UPDATE`.

### Principais decisões

- **Pipeline financeiro zero-trust e LGPD:** Veja o modelo de ameaças completo em [docs/SECURITY.md](./docs/SECURITY.md).
- **Design system compartilhado:** Consome [`@daviandrade/ui`](https://www.npmjs.com/package/@daviandrade/ui) ([GitHub](https://github.com/daviandradedev/daviandrade-ui) · [Storybook](https://ui.daviandrade.dev)), criado por Davi Andrade, para componentes compartilhados, avisos, páginas de sistema e acessibilidade WCAG 2.2 AA.
- **Porta local 3400:** Roda em paralelo com auth hub (3100), portfólio (3200) e Riteflow (3300).

### Stack

Next.js 16 · React 19 · TypeScript · `@daviandrade/ui` · Tailwind CSS 4 · PostgreSQL (`pg`) · Better Auth · Zod · `qrcode` · Sonner · Vitest · `axe-core`

### Rodar localmente

```bash
git clone https://github.com/daviandradedev/clearsplit.git
cd clearsplit
pnpm install
cp .env.example .env.local
pnpm dev
```

Abra [http://localhost:3400](http://localhost:3400).

### Scripts

| Comando | Descrição |
| --- | --- |
| `pnpm dev` | Sobe o servidor local na porta 3400 |
| `pnpm test` | Roda testes de segurança fintech, concorrência, LGPD, exportação, auth e `axe-core` |
| `pnpm lint` | Roda ESLint (`--max-warnings 0`) |
| `pnpm check-types` | Verifica tipos TypeScript |
| `pnpm build` | Gera o build de produção |
