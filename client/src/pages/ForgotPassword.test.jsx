import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App.jsx'
import { DEMO_EMAIL, DEMO_RESET_OTP } from '../lib/demo.js'
import { resetDemo } from '../mocks.js'

function renderApp(entry = '/forgot-password') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <App />
    </MemoryRouter>,
  )
}

const resetHeading = /^(Check your email|Reset your password)$/i

describe('forgot password', () => {
  beforeEach(() => resetDemo())

  it('is reachable from the sign-in screen', async () => {
    const user = userEvent.setup()
    renderApp('/login')

    expect(await screen.findByRole('heading', { name: 'Sign in to your ledger' })).toBeTruthy()
    await user.click(screen.getByRole('link', { name: 'Forgot password?' }))

    expect(await screen.findByRole('heading', { name: 'Forgot your password?' })).toBeTruthy()
  })

  it('shows a generic confirmation and a demo code for the demo account', async () => {
    const user = userEvent.setup()
    renderApp()

    await user.type(await screen.findByLabelText('Email'), DEMO_EMAIL)
    await user.click(screen.getByRole('button', { name: /send reset code/i }))

    expect(await screen.findByRole('heading', { name: resetHeading })).toBeTruthy()
    expect(screen.getByText(new RegExp(`Demo code:?\\s*${DEMO_RESET_OTP}`, 'i'))).toBeTruthy()
  })

  it('keeps the confirmation generic for an unknown address', async () => {
    const user = userEvent.setup()
    renderApp()

    await user.type(await screen.findByLabelText('Email'), 'nobody@example.test')
    await user.click(screen.getByRole('button', { name: /send reset code/i }))

    expect(await screen.findByRole('heading', { name: resetHeading })).toBeTruthy()
    expect(screen.getByText(/check the inbox|we've emailed/i)).toBeTruthy()
    expect(screen.queryByText(/demo code/i)).toBeNull()
  })
})