import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, isMock } from '../api.js'
import { AuthShell } from '../components/AuthShell.jsx'
import { Button } from '../components/Button.jsx'
import { Field, FormError, Input } from '../components/Form.jsx'
import { DEMO_EMAIL, DEMO_RESET_OTP } from '../lib/demo.js'
import { errorMessage, fieldErrors } from '../lib/errors.js'
import { validateOtp, validateResetPassword } from '../lib/validation.js'

export function ResetPassword() {
  const [params] = useSearchParams()
  const email = params.get('email') || ''
  const justSent = params.get('sent') === '1'
  const navigate = useNavigate()
  const [form, setForm] = useState({ code: '', password: '', confirm: '' })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(justSent ? 'Code sent. Check the inbox for that address.' : '')
  const [busy, setBusy] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  useEffect(() => {
    if (cooldown <= 0) return undefined
    const timer = setTimeout(() => setCooldown((value) => value - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  const update = (key) => (event) => {
    const value = key === 'code' ? event.target.value.replace(/\D/g, '').slice(0, 6) : event.target.value
    setForm((current) => ({ ...current, [key]: value }))
  }

  const onSubmit = async (event) => {
    event.preventDefault()
    setError(null)
    const nextErrors = { ...validateOtp(form.code), ...validateResetPassword(form) }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return

    setBusy(true)
    try {
      await api.resetPassword({ email, code: form.code.trim(), password: form.password })
      navigate('/login?reset=1', { replace: true })
    } catch (caught) {
      setErrors(fieldErrors(caught))
      setError(caught)
    } finally {
      setBusy(false)
    }
  }

  const resend = async () => {
    setError(null)
    try {
      await api.forgotPassword({ email })
      setNotice('A fresh code is on its way.')
      setCooldown(60)
    } catch (caught) {
      setError(caught)
    }
  }

  if (!email) {
    return (
      <AuthShell
        eyebrow="Account recovery"
        title="Reset link incomplete"
        description="We need the address the code was sent to."
        footer={
          <p>
            Back to <Link to="/login">sign in</Link>
          </p>
        }
      >
        <Link className="btn btn--primary btn--md btn--block" to="/forgot-password">
          Request a new link
        </Link>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      eyebrow="Choose a new password"
      title="Reset your password"
      description={`Enter the 6-digit code sent to ${email}.`}
      footer={
        <p>
          Back to <Link to="/login">sign in</Link>
        </p>
      }
    >
      <form className="form" onSubmit={onSubmit} noValidate>
        <Field label="Reset code" htmlFor="reset-code" error={errors.code}>
          <Input
            id="reset-code"
            className="otp-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={form.code}
            onChange={update('code')}
            placeholder="000000"
          />
        </Field>
        <p className="form-note">
          Codes expire after 10 minutes.
          {isMock && email.trim().toLowerCase() === DEMO_EMAIL.toLowerCase()
            ? ` Demo code: ${DEMO_RESET_OTP}.`
            : ''}
        </p>
        <Field label="New password" htmlFor="reset-password" error={errors.password}>
          <Input
            id="reset-password"
            type="password"
            autoComplete="new-password"
            value={form.password}
            onChange={update('password')}
          />
        </Field>
        <Field label="Confirm password" htmlFor="reset-confirm" error={errors.confirm}>
          <Input
            id="reset-confirm"
            type="password"
            autoComplete="new-password"
            value={form.confirm}
            onChange={update('confirm')}
          />
        </Field>

        {notice ? <p className="form-notice">{notice}</p> : null}
        <FormError>{error ? errorMessage(error) : null}</FormError>

        <Button type="submit" loading={busy} className="btn--block">
          Reset password
        </Button>
        <Button variant="ghost" onClick={resend} disabled={cooldown > 0} className="btn--block">
          {cooldown > 0 ? `Send a new code in ${cooldown}s` : 'Send a new code'}
        </Button>
      </form>
    </AuthShell>
  )
}
