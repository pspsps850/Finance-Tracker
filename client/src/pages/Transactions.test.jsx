import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { api } from '../api.js'
import { ToastProvider } from '../components/Toast.jsx'
import { todayKey } from '../lib/dates.js'
import { Transactions } from './Transactions.jsx'

describe('transaction badges', () => {
  afterEach(() => vi.restoreAllMocks())

  it('labels debt payment legs instead of generic transfers', async () => {
    vi.spyOn(api.transactions, 'list').mockResolvedValue({
      items: [
        {
          id: 1,
          account_id: 1,
          category_id: 1,
          amount_cents: -10000,
          currency: 'PHP',
          occurred_at: `${todayKey()}T10:00:00+08:00`,
          description: 'Debt payment to Card',
          transfer_group_id: 'group-1',
          account_name: 'Bank',
          category_name: 'Debt payment',
          is_debt_payment: true,
        },
      ],
      total: 1,
      page: 1,
      page_size: 20,
    })
    vi.spyOn(api.accounts, 'list').mockResolvedValue([])
    vi.spyOn(api.categories, 'list').mockResolvedValue([])

    render(
      <ToastProvider>
        <Transactions />
      </ToastProvider>,
    )

    expect(await screen.findByText('Debt payment to Card')).toBeTruthy()
    expect(document.querySelector('.badge')?.textContent).toBe('Debt payment')
  })
})
