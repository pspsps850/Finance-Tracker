import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api.js'
import { AuthShell } from '../components/AuthShell.jsx'
import { Button } from '../components/Button.jsx'
import { Field, FormError, Input } from '../components/Form.jsx'
import { errorMessage } from '../lib/errors.js'

export function ForgotPassword() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const onSubmit = async (event) => {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await api.forgotPassword({ email: email.trim() })
      navigate(`/reset-password?email=${encodeURIComponent(email.trim())}&sent=1`, { replace: true })
    } catch (caught) {
      setError(caught)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell
      eyebrow="Account recovery"
      title="Forgot your password?"
      description="Enter the email on your account and we'll send a 6-digit code."
      footer={
        <p>
          Remembered it? <Link to="/login">Back to sign in</Link>
        </p>
      }
    >
      <form className="form" onSubmit={onSubmit} noValidate>
        <Field label="Email" htmlFor="forgot-email">
          <Input
            id="forgot-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            required
          />
        </Field>

        <FormError>{error ? errorMessage(error) : null}</FormError>

        <Button type="submit" loading={busy} className="btn--block">
          Send reset code
        </Button>
      </form>
    </AuthShell>
  )
}
