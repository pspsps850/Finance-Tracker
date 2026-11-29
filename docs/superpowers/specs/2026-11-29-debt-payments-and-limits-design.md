# Debt payments posted to the ledger, with limits derived from debts

Date: 2026-11-29
Status: approved (2026-11-29) — overpayment disallowed; no-links remaining = full limit

## Intent and why

The Accounts page shows a liability's `Total limit` and `Remaining limit`, but `Remaining limit` is currently `limit_cents − account.balance_cents`. Account balances come from ledger transactions; adding or paying a debt only touches the separate `debts` table, so the card never reacts. The user wants (1) remaining limit to derive from linked debts and (2) an explicit Pay action that reduces the debt **and** posts a two-leg transfer to the ledger.

## Current architecture and constraints

- `Accounts.jsx` loads `api.accounts.list()` only. `SELECT_ACCOUNT` (`server/src/routes/accounts.js`) computes `balance_cents = opening_balance_cents ± SUM(transaction.amount_cents)`.
- `Debts.jsx` loads debts plus accounts; debts carry `principal_cents`, `current_balance_cents`, optional `account_id`, and are edited by hand. `requireAccount()` now accepts only liability accounts.
- `POST /api/transfers` (`server/src/routes/transactions.js:428-511`) already creates an atomic two-leg transfer: `-amount` on the source, `+amount` on the destination, both sharing a `transfer_group_id` and the user's `Transfer` category. Deleting either leg soft-deletes the whole group. Reports exclude `transfer_group_id` legs from cashflow.
- All server code uses parameterized queries; MySQL DDL implicitly commits, so schema changes must be re-runnable.
- No TypeScript; client contracts are Zod schemas, SQL projections, and mocks. Client tests use Vitest; server tests use Node's test runner against a local MySQL DB.
- Working tree is dirty with unrelated prior work and `stash@{0}` is retained as a backup. No commits are part of this change.

## Goals / non-goals / anti-goals

- Goals: remaining limit = `limit_cents − SUM(current_balance_cents of active debts linked to the account)`, or the full limit when no debts are linked (negative values are shown when debts exceed the limit); a Pay action on a linked debt reduces its balance and creates a two-leg transfer from a chosen active asset account to the linked liability account; reversing the ledger transfer restores the debt balance. Payments may not exceed the current balance, so both legs use exactly the applied amount.
- Non-goals: payment history UI, scheduled payments, interest recalculation, multi-currency conversion, changes to the existing manual Edit flow.
- Anti-goals: double-counting a payment as both an expense and a transfer; allowing a client to set an arbitrary debt balance; letting a deleted ledger leg silently desynchronize a debt.

## Approaches considered

1. **Debt-only payment** — reduce `current_balance_cents`, no ledger rows. Smallest change, but the user explicitly rejected it.
2. **Two-leg transfer + debt update, with a payment link table** (chosen) — reuse the existing transfer semantics, record the linkage so deleting the ledger transfer reverses the debt. Atomic, auditable, no double counting.
3. **Single negative transaction + debt update** — fewer rows, but reports would count the payment as spending and the liability's ledger balance would stay wrong.

## ADR — payment linkage table

- Context: a transfer group has no field tying it to a debt. Without one, deleting the ledger legs cannot restore the debt balance, and a user could delete the same payment's legs repeatedly.
- Options: (a) convention in `description` (fragile, user-editable); (b) new nullable column on `transactions` (duplicates the link on two rows); (c) `debt_payments` table keyed by `transfer_group_id`.
- Decision: **(c)**. Add `debt_payments (id, user_id, debt_id, amount_cents, transfer_group_id, occurred_at, created_at, deleted_at)` with a unique key on `transfer_group_id`.
- Trade-offs: one new table and migration, plus a delete hook. In exchange, reversal is deterministic and idempotent.
- Consequences: debt deletion must be blocked while an active payment exists (mirror the existing account-in-use check); deleting a transfer leg restores the debt instead of silently diverging.
- Builder-check calls (mine): archived liability accounts still count toward remaining, but Pay requires an active liability account; schema bootstrap is an idempotent `ensureDebtPaymentsSchema()` helper in `migrate.js` (tests assume local migrations were applied, as with `limit_cents`); the mock seed links one demo debt to the liability card and old localStorage state defaults `debt_payments` to `[]`.

## Contract and backward compatibility

- `GET /api/debts` unchanged. New: `POST /api/debts/:id/payments` with `{ amount_cents, from_account_id, occurred_at? }` → `{ debt, legs }` (201). `amount_cents` is a positive integer and must not exceed the debt's current balance (400 with `amount_cents` field error otherwise); no client-supplied balance.
- `DELETE /api/transactions/:id` on a payment leg: in one DB transaction, soft-delete both legs, soft-delete the payment row, and restore `debt.current_balance_cents` by the payment amount (capped at `principal_cents`). Returns 204.
- Existing debts without linked accounts remain valid; Pay is disabled for them with a hint to link a liability account. Existing manual Edit still works.
- Mock API gains the same endpoint with equivalent behavior.

## Threat model and mitigations

- Assets: account balances, debt balances, transaction history.
- Entry points: new payment endpoint, transaction delete, direct API calls.
- Trust boundary: the browser is untrusted. Mitigations: server recomputes the new debt balance; verifies the debt and both accounts belong to the authenticated user; requires source = active asset and destination = active liability; parameterized queries; atomic DB transaction with rollback.
- Residual risk: concurrent duplicate submissions can create two payments. Mitigation: cap each update at zero and clamp restored balance at principal; a short-lived client-side busy state reduces accidental double submits. Full idempotency keys are out of scope.

## Failure modes and recovery

- Missing/deleted account or debt → 400/404 before any write.
- Failure between writes → DB transaction rollback; no partial payment.
- Reversal of a payment whose debt was deleted → payment deletion is blocked while debts reference it; debt delete returns 409.
- Retrying the migration → `CREATE TABLE IF NOT EXISTS` plus a unique key is safe; rollback file drops the table.
- Timeouts: no new background jobs; each request is a single transaction.

## Step-by-step plan and file scope

1. **Schema** — new `db/migrations/002_debt_payments.sql` (`CREATE TABLE IF NOT EXISTS debt_payments ...`, unique key on `transfer_group_id`, index on `debt_id`); new rollback `db/migrations/rollbacks/005_debt_payments.down.sql`. Apply only to the local DB for verification.
2. **Server payment** — `server/src/routes/debts.js`: new `POST /:id/payments`; require the debt, its linked active liability account, and an active asset source belonging to the user; in one DB transaction insert the two transfer legs (reusing the transfer category resolver, exported from `transactions.js`), insert the payment row, and decrement debt balance with `GREATEST(0, current − amount)`.
3. **Server reversal + deletion guard** — `server/src/routes/transactions.js`: on delete of a payment leg, reverse via the payment link; `server/src/routes/debts.js`: block deleting a debt with active payments.
4. **Client API + validation + mocks** — `client/src/api.js` (`debts.pay`), `client/src/lib/validation.js` (`validatePayment`), `client/src/mocks.js` (pay and reversal parity).
5. **Limits from debts** — `client/src/pages/Accounts.jsx`: load accounts and debts together; group active debts by `account_id`; remaining = `limit − sum(current_balance)` per liability (full limit when no debts are linked, negative shown when over the limit), `—` when limit is unset.
6. **Pay UI** — `client/src/pages/Debts.jsx`: Pay button on linked debts; modal with amount, "Pay from" asset select, optional date; show a clear error when no source account exists.
7. **Tests** — extend `Accounts.test.jsx` (debts change remaining), `Debts.test.jsx` (Pay payload and option filtering), add `validation.test.js` payment cases; server tests in `ledger.test.js` for pay, reversal, asset/source validation, and debt-delete guard; client `mocks.test.js` parity if needed.

**Acceptance criteria:** remaining changes when a linked debt is added or paid; paying creates exactly two transfer legs and reduces debt balance; deleting the transfer restores the debt; direct API calls cannot pay from another user's account or from an asset into an asset; no existing test weakened.

**Verification:** `npm test --prefix client`, `npm test --prefix server`, `npm run lint --prefix server`, `npm run build --prefix client`.

**Security implications:** all new endpoints require an authenticated session and server-side ownership/type checks; no client-computed balances are trusted; no secrets or live resources touched.

**Rollback:** drop `debt_payments` with the rollback SQL; revert code via git. No migration will be run against a non-local database.
