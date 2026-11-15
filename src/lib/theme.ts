export type Theme = 'dark' | 'light'

const KEY = 'comparch-lab-theme'
const LEGACY_KEY = 'riscv-visualizer-v1'

export function loadTheme(): Theme {
  try {
    const t = localStorage.getItem(KEY)
    if (t === 'dark' || t === 'light') return t
    const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) ?? '{}') as { theme?: unknown }
    if (legacy.theme === 'dark' || legacy.theme === 'light') return legacy.theme
  } catch {
    /* storage unavailable */
  }
  return 'light' // the default for new visitors
}

export function saveTheme(t: Theme) {
  try {
    localStorage.setItem(KEY, t)
  } catch {
    /* storage unavailable */
  }
}
