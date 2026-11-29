import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThemeProvider, useTheme } from './ThemeContext.jsx'
import { chartPalette } from './palette.js'

function Probe() {
  const { theme, toggleTheme } = useTheme()
  return (
    <>
      <span data-testid="theme">{theme}</span>
      <button type="button" onClick={toggleTheme}>
        Toggle theme
      </button>
    </>
  )
}

function setSystemTheme(dark) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn().mockReturnValue({
      matches: dark,
      addEventListener() {},
      removeEventListener() {},
    }),
  })
}

describe('ThemeProvider', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme')
    setSystemTheme(false)
  })

  it('follows the system preference without persisting it', () => {
    setSystemTheme(true)

    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )

    expect(screen.getByTestId('theme').textContent).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('ft_theme')).toBeNull()
  })

  it('lets a stored choice override the system preference', () => {
    localStorage.setItem('ft_theme', 'light')
    setSystemTheme(true)

    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )

    expect(screen.getByTestId('theme').textContent).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('ignores stored values outside the allowlist', () => {
    localStorage.setItem('ft_theme', 'neon')

    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )

    expect(screen.getByTestId('theme').textContent).toBe('light')
  })

  it('persists a toggle and applies it to the document', async () => {
    const user = userEvent.setup()
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'Toggle theme' }))

    expect(screen.getByTestId('theme').textContent).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('ft_theme')).toBe('dark')

    await user.click(screen.getByRole('button', { name: 'Toggle theme' }))

    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem('ft_theme')).toBe('light')
  })

  it('survives storage failures', async () => {
    const user = userEvent.setup()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage denied')
    })

    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'Toggle theme' }))

    expect(document.documentElement.dataset.theme).toBe('dark')
    vi.restoreAllMocks()
  })

  it('provides a distinct palette for charts in each theme', () => {
    expect(chartPalette.dark.ink).not.toBe(chartPalette.light.ink)
    expect(chartPalette.dark.credit).not.toBe(chartPalette.light.credit)
    expect(chartPalette.dark.debit).not.toBe(chartPalette.light.debit)
  })
})
