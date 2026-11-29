import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

const STORAGE_KEY = 'ft_theme'

const ThemeContext = createContext(null)

function storedTheme() {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'dark' || value === 'light' ? value : null
  } catch {
    return null
  }
}

function systemTheme() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function ThemeProvider({ children }) {
  const [state, setState] = useState(() => {
    const stored = storedTheme()
    return { theme: stored ?? systemTheme(), explicit: stored !== null }
  })

  const toggleTheme = useCallback(() => {
    setState((current) => ({
      theme: current.theme === 'dark' ? 'light' : 'dark',
      explicit: true,
    }))
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = state.theme
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.content = state.theme === 'dark' ? '#101a14' : '#ffffff'
    if (state.explicit) {
      try {
        localStorage.setItem(STORAGE_KEY, state.theme)
      } catch {
        // Storage can be unavailable in private browsing; the theme still applies.
      }
    }
  }, [state])

  const value = useMemo(() => ({ theme: state.theme, toggleTheme }), [state.theme, toggleTheme])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used inside ThemeProvider')
  return context
}
