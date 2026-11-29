import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { api, resetDemoData } from '../api.js'
import { currentMonthKey } from '../lib/dates.js'
import { App } from '../App.jsx'

function renderBudgets() {
  localStorage.setItem('ft_mock_session', '1')
  return render(
    <MemoryRouter initialEntries={['/budgets']}>
      <App />
    </MemoryRouter>,
  )
}

async function categoryOptions() {
  const user = userEvent.setup()
  renderBudgets()
  await user.click(await screen.findByRole('button', { name: 'New budget' }))
  const select = await screen.findByLabelText('Category')
  return within(select)
    .getAllByRole('option')
    .map((option) => ({
      label: option.textContent,
      value: option.value,
      disabled: option.disabled,
    }))
}

describe('budgets category picker', () => {
  beforeEach(async () => {
    await resetDemoData()
  })

  it('shows every budgetable category, including ones already budgeted', async () => {
    const options = await categoryOptions()

    expect(options.find((option) => option.label === 'Rent')).toMatchObject({
      value: '1',
      disabled: false,
    })
    expect(options.find((option) => option.label === 'Groceries (already budgeted)')).toMatchObject({
      value: '2',
      disabled: true,
    })
  })

  it('offers categories of the newly added types', async () => {
    localStorage.setItem('ft_mock_session', '1')
    await api.categories.create({ name: 'Internet bill', type: 'utilities' })
    await api.categories.create({ name: 'Car repair', type: 'maintenance' })
    await api.categories.create({ name: 'Misc', type: 'others' })

    const options = await categoryOptions()
    for (const name of ['Internet bill', 'Car repair', 'Misc']) {
      expect(options.find((option) => option.label === name)?.disabled).toBe(false)
    }
  })

  it('explains the empty picker when every category is budgeted', async () => {
    localStorage.setItem('ft_mock_session', '1')
    for (const categoryId of [1, 4, 7, 8, 9]) {
      await api.budgets.create({
        category_id: categoryId,
        month: currentMonthKey(),
        limit_cents: 100000,
      })
    }

    await categoryOptions()
    expect(screen.getByText(/Every category already has a budget this month/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Set budget' }).disabled).toBe(true)
  })
})
