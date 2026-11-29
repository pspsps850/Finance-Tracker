import { useState } from 'react'
import { api, isMock, resetDemoData } from '../api.js'
import { Button } from '../components/Button.jsx'
import { Card } from '../components/Card.jsx'
import { ConfirmDialog } from '../components/ConfirmDialog.jsx'
import { EmptyState } from '../components/EmptyState.jsx'
import { ErrorState } from '../components/ErrorState.jsx'
import { Field, FormError, Input, MoneyInput, Select } from '../components/Form.jsx'
import { LoadingPage } from '../components/Loading.jsx'
import { Modal } from '../components/Modal.jsx'
import { Money } from '../components/Money.jsx'
import { PageHeader } from '../components/PageHeader.jsx'
import { useToast } from '../components/Toast.jsx'
import { ACCOUNT_SUBTYPES, ACCOUNT_TYPES } from '../lib/constants.js'
import { centsToInput, parseMoney } from '../lib/money.js'
import { errorMessage, fieldErrors } from '../lib/errors.js'
import { useResource } from '../lib/useResource.js'
import { hasErrors, validateAccount } from '../lib/validation.js'

const INTEREST_FREQUENCIES = [
  { value: 'daily', label: 'Daily' },
  { value: 'monthly', label: 'Monthly' },
]

function AccountEditor({ account, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: account?.name ?? '',
    type: account?.type ?? 'asset',
    subtype: account?.subtype ?? 'bank',
    opening_balance: centsToInput(account?.opening_balance_cents ?? 0),
    limit: account?.limit_cents != null ? centsToInput(account.limit_cents) : '',
    rate: account?.interest_rate_bps ? (account.interest_rate_bps / 100).toString() : '',
    accrual_frequency: account?.accrual_frequency ?? 'daily',
  })
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState(null)
  const [busy, setBusy] = useState(false)

  const update = (key) => (event) => {
    const value = event?.target ? event.target.value : event
    setForm((current) => {
      if (key === 'type') {
        return { ...current, type: value, subtype: ACCOUNT_SUBTYPES[value][0].value }
      }
      return { ...current, [key]: value }
    })
  }

  const submit = async (event) => {
    event.preventDefault()
    setFormError(null)
    const nextErrors = validateAccount(form)
    setErrors(nextErrors)
    if (hasErrors(nextErrors)) return

    const payload = {
      name: form.name.trim(),
      type: form.type,
      subtype: form.subtype,
      opening_balance_cents: parseMoney(form.opening_balance),
    }
    if (form.type === 'asset') {
      payload.interest_rate_bps = form.rate === '' ? 0 : Math.round(Number(form.rate) * 100)
      payload.accrual_frequency = form.accrual_frequency
    }
    if (form.type === 'liability') {
      payload.limit_cents = parseMoney(form.limit)
    }

    setBusy(true)
    try {
      if (account) await api.accounts.update(account.id, payload)
      else await api.accounts.create(payload)
      onSaved()
    } catch (caught) {
      setErrors(fieldErrors(caught))
      setFormError(caught)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={account ? 'Edit account' : 'New account'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy}>
            {account ? 'Save changes' : 'Create account'}
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={submit} noValidate>
        <Field label="Name" htmlFor="account-name" error={errors.name}>
          <Input
            id="account-name"
            value={form.name}
            onChange={update('name')}
            placeholder="BPI Savings"
          />
        </Field>
        <div className="form-row">
          <Field label="Type" htmlFor="account-type" error={errors.type}>
            <Select
              id="account-type"
              value={form.type}
              onChange={update('type')}
              options={ACCOUNT_TYPES}
            />
          </Field>
          <Field label="Subtype" htmlFor="account-subtype" error={errors.subtype}>
            <Select
              id="account-subtype"
              value={form.subtype}
              onChange={update('subtype')}
              options={ACCOUNT_SUBTYPES[form.type]}
            />
          </Field>
        </div>
        <Field
          label={form.type === 'liability' ? 'Opening balance owed' : 'Opening balance'}
          htmlFor="account-opening"
          error={errors.opening_balance}
          hint="Amount already in the account before you started tracking. Currency is PHP."
        >
          <MoneyInput
            id="account-opening"
            value={form.opening_balance}
            onChange={update('opening_balance')}
          />
        </Field>
        {form.type === 'liability' ? (
          <Field
            label="Credit limit"
            htmlFor="account-limit"
            error={errors.limit}
            hint="Total borrowing limit for this account."
          >
            <MoneyInput id="account-limit" value={form.limit} onChange={update('limit')} />
          </Field>
        ) : null}
        {form.type === 'asset' ? (
          <>
            <Field
              label="Interest rate %"
              htmlFor="account-rate"
              error={errors.rate}
              hint="Leave blank for no interest, e.g. 3.25"
            >
              <Input
                id="account-rate"
                type="number"
                min={0}
                max={100}
                step={0.01}
                inputMode="decimal"
                value={form.rate}
                onChange={update('rate')}
                placeholder="0.00"
              />
            </Field>
            <Field label="Accrual frequency" htmlFor="account-frequency">
              <Select
                id="account-frequency"
                value={form.accrual_frequency}
                onChange={update('accrual_frequency')}
                options={INTEREST_FREQUENCIES}
              />
            </Field>
          </>
        ) : null}
        <FormError>{formError ? errorMessage(formError) : null}</FormError>
      </form>
    </Modal>
  )
}

function remainingLimit(account, debtBalances) {
  if (account.limit_cents == null) return null
  if (!debtBalances.has(account.id)) return account.limit_cents
  return account.limit_cents - debtBalances.get(account.id)
}

export function Accounts() {
  const notify = useToast()
  const { data, loading, error, reload } = useResource(async () => {
    const [accounts, debts] = await Promise.all([api.accounts.list(), api.debts.list()])
    return { accounts, debts }
  }, [])
  const [editor, setEditor] = useState(null)
  const [pendingDelete, setPendingDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [resetting, setResetting] = useState(false)

  const toggleActive = async (account) => {
    try {
      await api.accounts.update(account.id, { is_active: account.is_active ? 0 : 1 })
      notify(account.is_active ? 'Account archived.' : 'Account restored.')
      reload()
    } catch (caught) {
      notify(errorMessage(caught), 'error')
    }
  }

  const confirmDelete = async () => {
    if (!pendingDelete) return
    setDeleting(true)
    try {
      await api.accounts.remove(pendingDelete.id)
      notify('Account deleted.')
      setPendingDelete(null)
      reload()
    } catch (caught) {
      setPendingDelete(null)
      notify(errorMessage(caught), 'error')
    } finally {
      setDeleting(false)
    }
  }

  const resetDemo = async () => {
    setResetting(true)
    await resetDemoData()
    window.location.assign('/login')
  }

  if (loading && !data) {
    return (
      <div className="page">
        <PageHeader eyebrow="Ledger" title="Accounts" />
        <LoadingPage label="Loading accounts" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="page">
        <PageHeader eyebrow="Ledger" title="Accounts" />
        <ErrorState error={error} onRetry={reload} />
      </div>
    )
  }

  const { accounts, debts } = data
  const debtBalances = new Map()
  for (const debt of debts) {
    if (debt.deleted_at || !debt.account_id) continue
    debtBalances.set(
      debt.account_id,
      (debtBalances.get(debt.account_id) ?? 0) + debt.current_balance_cents,
    )
  }

  const assets = accounts.filter((account) => account.type === 'asset')
  const liabilities = accounts.filter((account) => account.type === 'liability')
  const totalAssets = assets.reduce((total, account) => total + account.balance_cents, 0)
  const totalOwed = debts.reduce(
    (total, debt) => total + (debt.deleted_at ? 0 : debt.current_balance_cents),
    0,
  )

  return (
    <div className="page">
      <PageHeader
        eyebrow="Ledger"
        title="Accounts"
        description="Where the money sits, and what is still owed."
        actions={
          <>
            {isMock ? (
              <Button variant="ghost" onClick={resetDemo} loading={resetting}>
                Reset demo data
              </Button>
            ) : null}
            <Button onClick={() => setEditor({ account: null })}>New account</Button>
          </>
        }
      />

      <div className="account-totals">
        <div>
          <p className="stat-label">Total assets</p>
          <p className="stat-value stat-value--lg">
            <Money value={totalAssets} />
          </p>
        </div>
        <div>
          <p className="stat-label">Total owed</p>
          <p className="stat-value stat-value--lg">
            <Money value={totalOwed} />
          </p>
        </div>
      </div>

      {accounts.length === 0 ? (
        <Card>
          <EmptyState
            icon="wallet"
            title="No accounts yet"
            description="Add the bank account, wallet or card you actually use."
            action={<Button onClick={() => setEditor({ account: null })}>New account</Button>}
          />
        </Card>
      ) : null}

      {[
        { key: 'asset', title: 'Assets', items: assets },
        { key: 'liability', title: 'Liabilities', items: liabilities },
      ].map((group) =>
        group.items.length ? (
          <section key={group.key} className="account-section">
            <h2 className="section-title">{group.title}</h2>
            <div className="account-grid">
              {group.items.map((account) => {
                const remaining = remainingLimit(account, debtBalances)
                return (
                <article
                  key={account.id}
                  className={`account-card ${account.is_active ? '' : 'is-archived'}`.trim()}
                >
                  <div className="account-card__head">
                    <div>
                      <h3>{account.name}</h3>
                      <p className="account-card__meta">
                        {ACCOUNT_SUBTYPES[account.type]?.find((item) => item.value === account.subtype)?.label
                          ?? account.subtype} · {account.currency}
                      </p>
                    </div>
                    {account.is_active ? null : <span className="badge">Archived</span>}
                  </div>
                  {account.type === 'liability' ? (
                    <>
                      <p className="account-card__label">Total limit</p>
                      <p className="account-card__balance">
                        {account.limit_cents != null ? <Money value={account.limit_cents} /> : '—'}
                      </p>
                      <p className="account-card__label account-card__label--sub">Remaining limit</p>
                      <p className="account-card__balance account-card__balance--sub">
                        {remaining != null ? <Money value={remaining} /> : '—'}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="account-card__label">Balance</p>
                      <p className="account-card__balance">
                        <Money value={account.balance_cents} />
                      </p>
                    </>
                  )}
                  <div className="account-card__actions">
                    <Button variant="ghost" size="sm" onClick={() => setEditor({ account })}>
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => toggleActive(account)}>
                      {account.is_active ? 'Archive' : 'Restore'}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setPendingDelete(account)}>
                      Delete
                    </Button>
                  </div>
                </article>
                )
              })}
            </div>
          </section>
        ) : null,
      )}

      {editor ? (
        <AccountEditor
          account={editor.account}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null)
            notify(editor.account ? 'Account updated.' : 'Account created.')
            reload()
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete this account?"
        body={`${pendingDelete?.name || 'The account'} will leave the ledger. If entries still reference it, archive it instead.`}
        busy={deleting}
        onConfirm={confirmDelete}
        onClose={() => setPendingDelete(null)}
      />
    </div>
  )
}
