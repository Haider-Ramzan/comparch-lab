import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import Home from './pages/Home.tsx'
import { BASE_PROFILE, EXT_PROFILE } from './lib/profiles.ts'
const SingleCycle = lazy(() => import('./pages/SingleCycle.tsx'))
const Assembler = lazy(() => import('./pages/Assembler.tsx'))
const Translator = lazy(() => import('./pages/Translator.tsx'))
const Adder = lazy(() => import('./pages/Adder.tsx'))
const Multicycle = lazy(() => import('./pages/Multicycle.tsx'))
const Pipelined = lazy(() => import('./pages/Pipelined.tsx'))
const DatapathBuilder = lazy(() => import('./pages/DatapathBuilder.tsx'))

/** Routes are kept in the URL hash so the app works as a plain static site. */
export type Route = 'home' | 'single-cycle' | 'single-cycle-extended' | 'multicycle' | 'pipelined' | 'assembler' | 'translator' | 'adder' | 'builder'

const ROUTES: Record<string, Route> = {
  '': 'home',
  '#/': 'home',
  '#/single-cycle': 'single-cycle',
  '#/single-cycle-extended': 'single-cycle-extended',
  '#/multicycle': 'multicycle',
  '#/pipelined': 'pipelined',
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
  pipelined: 'Pipelined Processor — CompArch Lab',
  assembler: 'RISC-V Assembler & Simulator — CompArch Lab',
  translator: 'Machine Code Translator — CompArch Lab',
  adder: 'Carry-Lookahead Adder — CompArch Lab',
  builder: 'Datapath Builder — CompArch Lab',
}

const routeFromHash = (): Route => ROUTES[window.location.hash] ?? 'home'

export default function App() {
  const [route, setRoute] = useState<Route>(routeFromHash)

  useEffect(() => {
    const onHash = () => {
      setRoute(routeFromHash())
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    document.title = TITLES[route]
  }, [route])

  const navigate = useCallback((r: Route) => {
    window.location.hash = r === 'home' ? '#/' : `#/${r}`
  }, [])


  return (
    <Suspense fallback={<div className="page-loading" role="status">Loading…</div>}>
      <Page route={route} navigate={navigate} />
    </Suspense>
  )
}

/** The page for a route. Every tool except the home page is downloaded only when it is first opened. */
function Page({ route, navigate }: { route: Route; navigate: (r: Route) => void }) {
  const home = () => navigate('home')
  if (route === 'single-cycle' || route === 'single-cycle-extended') {
    const profile = route === 'single-cycle' ? BASE_PROFILE : EXT_PROFILE
    // key: switching processors starts a fresh page with that processor's saved program
    return <SingleCycle key={route} profile={profile} onHome={home} />
  }
  if (route === 'multicycle') return <Multicycle onHome={home} />
  if (route === 'pipelined') return <Pipelined onHome={home} />
  if (route === 'builder') return <DatapathBuilder onHome={home} />
  if (route === 'adder') return <Adder onHome={home} />
  if (route === 'translator') return <Translator onHome={home} />
  if (route === 'assembler') return <Assembler onHome={home} />
  return <Home navigate={navigate} />
}
