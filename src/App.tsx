import { useCallback, useEffect, useState } from 'react'
import type { Theme } from './lib/theme.ts'
import { loadTheme, saveTheme } from './lib/theme.ts'
import Home from './pages/Home.tsx'
import SingleCycle from './pages/SingleCycle.tsx'
import Assembler from './pages/Assembler.tsx'
import Translator from './pages/Translator.tsx'
import Adder from './pages/Adder.tsx'
import Multicycle from './pages/Multicycle.tsx'
import DatapathBuilder from './pages/DatapathBuilder.tsx'
import { BASE_PROFILE, EXT_PROFILE } from './lib/profiles.ts'

/** Routes are kept in the URL hash so the app works as a plain static site. */
export type Route = 'home' | 'single-cycle' | 'single-cycle-extended' | 'multicycle' | 'assembler' | 'translator' | 'adder' | 'builder'

const ROUTES: Record<string, Route> = {
  '': 'home',
  '#/': 'home',
  '#/single-cycle': 'single-cycle',
  '#/single-cycle-extended': 'single-cycle-extended',
  '#/multicycle': 'multicycle',
  '#/assembler': 'assembler',
  '#/translator': 'translator',
  '#/adder': 'adder',
  '#/builder': 'builder',
}

const TITLES: Record<Route, string> = {
  home: 'CompArch Lab — interactive RISC-V computer architecture',
  'single-cycle': 'Single-Cycle Processor — CompArch Lab',
  'single-cycle-extended': 'Extended Single-Cycle Processor — CompArch Lab',
  multicycle: 'Multicycle Processor — CompArch Lab',
  assembler: 'RISC-V Assembler & Simulator — CompArch Lab',
  translator: 'Machine Code Translator — CompArch Lab',
  adder: 'Carry-Lookahead Adder — CompArch Lab',
  builder: 'Datapath Builder — CompArch Lab',
}

const routeFromHash = (): Route => ROUTES[window.location.hash] ?? 'home'

export default function App() {
  const [route, setRoute] = useState<Route>(routeFromHash)
  const [theme, setTheme] = useState<Theme>(loadTheme)

  useEffect(() => {
    const onHash = () => {
      setRoute(routeFromHash())
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    saveTheme(theme)
  }, [theme])

  useEffect(() => {
    document.title = TITLES[route]
  }, [route])

  const navigate = useCallback((r: Route) => {
    window.location.hash = r === 'home' ? '#/' : `#/${r}`
  }, [])

  const toggleTheme = useCallback(() => setTheme(t => (t === 'dark' ? 'light' : 'dark')), [])

  if (route === 'single-cycle' || route === 'single-cycle-extended') {
    const profile = route === 'single-cycle' ? BASE_PROFILE : EXT_PROFILE
    // key: switching processors starts a fresh page with that processor's saved program
    return <SingleCycle key={route} profile={profile} theme={theme} toggleTheme={toggleTheme} onHome={() => navigate('home')} />
  }
  if (route === 'multicycle') return <Multicycle theme={theme} toggleTheme={toggleTheme} onHome={() => navigate('home')} />
  if (route === 'builder') return <DatapathBuilder theme={theme} toggleTheme={toggleTheme} onHome={() => navigate('home')} />
  if (route === 'adder') return <Adder theme={theme} toggleTheme={toggleTheme} onHome={() => navigate('home')} />
  if (route === 'translator') return <Translator theme={theme} toggleTheme={toggleTheme} onHome={() => navigate('home')} />
  if (route === 'assembler') return <Assembler theme={theme} toggleTheme={toggleTheme} onHome={() => navigate('home')} />
  return <Home theme={theme} toggleTheme={toggleTheme} navigate={navigate} />
}
