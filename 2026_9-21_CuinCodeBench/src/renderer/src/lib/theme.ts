import { createContext } from 'react'

export type ColorTheme = 'light' | 'dark'
export const ThemeContext = createContext<ColorTheme>('dark')
export function readTheme(): ColorTheme {
  try { return localStorage.getItem('ccbench.theme') === 'light' ? 'light' : 'dark' }
  catch { return 'dark' }
}
