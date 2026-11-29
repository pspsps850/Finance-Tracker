import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App.jsx'
import { api } from '../api.js'
import { DEMO_EMAIL, DEMO_RESET_OTP } from '../lib/demo.js'
import { mockRequest, resetDemo } from '../mocks.js'

function renderApp(entry) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <App />
    </MemoryRouter>,
  )
}

const resetEntry = `/reset-password?email=${encodeURIComponent(DEMO_EMAIL)}&sent=1`
const resetHeading = /^(Check your email|Reset your password)$/i
const submitButton = /^(Verify and reset|Reset password)$/i

describe('reset password', () => {
  beforeEach(() => resetDemo())
  afterEach(() => vi.restoreAllMocks())

  it('shows an error state when the email is missing', async () => {
    renderApp('/reset-password')

    expect(
      await screen.findByRole('heading', { name: /^(Start with your email|Reset link incomplete)$/i }),
    ).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Request a new link' })).toBeTruthy()
  })

  it('resets the password with the emailed code and signs in with the new one', async () => {
    const user = userEvent.setup()
    await mockRequest('POST', '/auth/forgot-password', { email: DEMO_EMAIL })
    renderApp(resetEntry)

    await screen.findByRole('heading', { name: resetHeading })
    await user.type(screen.getByLabelText('Reset code'), DEMO_RESET_OTP)
    await user.type(screen.getByLabelText('New password'), 'brand-new-pass')
    await user.type(screen.getByLabelText('Confirm password'), 'brand-new-pass')
    await user.click(screen.getByRole('button', { name: submitButton }))

    expect(await screen.findByRole('heading', { name: 'Sign in to your ledger' })).toBeTruthy()
    expect(screen.getByText(/password updated/i)).toBeTruthy()

    await user.type(screen.getByLabelText('Email'), DEMO_EMAIL)
    await user.type(screen.getByLabelText('Password'), 'brand-new-pass')
    await user.click(screen.getByRole('button', { name: /^sign in$/i }))

    expect(await screen.findByRole('heading', { name: 'Net position' })).toBeTruthy()
  })

  it('reports a code that does not match', async () => {
    const user = userEvent.setup()
    await mockRequest('POST', '/auth/forgot-password', { email: DEMO_EMAIL })
    renderApp(resetEntry)

    await screen.findByRole('heading', { name: resetHeading })
    await user.type(screen.getByLabelText('Reset code'), '000000')
    await user.type(screen.getByLabelText('New password'), 'brand-new-pass')
    await user.type(screen.getByLabelText('Confirm password'), 'brand-new-pass')
    await user.click(screen.getByRole('button', { name: submitButton }))

    expect(await screen.findByText('That code does not match. Try again.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: resetHeading })).toBeTruthy()
  })

  it('rejects mismatched passwords before calling the API', async () => {
    const user = userEvent.setup()
    await mockRequest('POST', '/auth/forgot-password', { email: DEMO_EMAIL })
    const resetSpy = vi.spyOn(api, 'resetPassword')
    renderApp(resetEntry)

    await screen.findByRole('heading', { name: resetHeading })
    await user.type(screen.getByLabelText('Reset code'), DEMO_RESET_OTP)
    await user.type(screen.getByLabelText('New password'), 'brand-new-pass')
    await user.type(screen.getByLabelText('Confirm password'), 'different-pass')
    await user.click(screen.getByRole('button', { name: submitButton }))

    expect(await screen.findByText('The passwords do not match.')).toBeTruthy()
    expect(resetSpy).not.toHaveBeenCalled()
  })
})