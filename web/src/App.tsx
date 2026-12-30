// The app shell: theme, language, bottom navigation and routes. Feature screens load on demand.
import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { runAlerts } from './app/alerts'
import { syncAccountQuietly } from './app/account'
import { syncOnOpen } from './app/sync'
import { useData, isStorageOk } from './data/store'
import type { ModuleId } from './data/types'
import { SCommon, SNav } from './i18n/appStrings'
import { SWeb } from './i18n/webStrings'
import { Onboarding } from './screens/Onboarding'
import { Today } from './screens/Today'
import { Modules } from './screens/Modules'
import { Button, Empty, Page, SnackbarHost, Spinner, TopBar } from './ui/components'
import { guessLang, useT } from './ui/i18n'
import { Icon, type IconName } from './ui/icons'
import { go, useRoute } from './ui/router'
import { applyTheme } from './ui/theme'
import { InstallBanner, UpdateBanner } from './app/pwa'

const Settings = lazy(() => import('./screens/settings/SettingsRoutes'))
const Limits = lazy(() => import('./screens/limits/LimitsRoutes'))
const Bills = lazy(() => import('./screens/bills/BillsRoutes'))
const Budget = lazy(() => import('./screens/budget/BudgetRoutes'))
const Urdu = lazy(() => import('./screens/urdu/UrduRoutes'))
const Shopping = lazy(() => import('./screens/shopping/ShoppingRoutes'))
const Scan = lazy(() => import('./screens/scan/ScanRoutes'))
const Share = lazy(() => import('./screens/Share'))

export default function App() {
  const d = useData()
  const p = d.prefs
  const lang = p.language ?? guessLang()

  useEffect(() => {
    applyTheme(p, lang)
    if (p.themeMode !== 'SYSTEM') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => applyTheme(p, lang)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.themeMode, p.palette, p.textSize, p.urduFont, lang])

  // Alerts and uploads run when the site is opened or comes back to the front (websites cannot run in the background).
  useEffect(() => {
    if (!p.onboardingDone) return
    const run = () => {
      void syncAccountQuietly()
      if (document.visibilityState !== 'visible') return
      runAlerts()
      void syncOnOpen()
    }
    run()
    document.addEventListener('visibilitychange', run)
    return () => document.removeEventListener('visibilitychange', run)
  }, [p.onboardingDone])

  if (!p.onboardingDone) {
    return (
      <>
        <Onboarding />
        <SnackbarHost />
      </>
    )
  }
  return (
    <div className="app">
      <SkipLink />
      {!isStorageOk() && <StorageBanner />}
      <Suspense fallback={<Loading />}>
        <Routes />
      </Suspense>
      <BottomNav />
      <UpdateBanner />
      <InstallBanner />
      <SnackbarHost />
    </div>
  )
}

function SkipLink() {
  const { t } = useT()
  return <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }}>{t(SCommon.skip)}</a>
}

function StorageBanner() {
  const { t } = useT()
  return (
    <div className="banner error" role="alert" style={{ borderRadius: 0 }}>
      <Icon name="warning" />
      <span>{t(SWeb.storageFailed)}</span>
    </div>
  )
}

function Loading() {
  return (
    <div className="page" style={{ alignItems: 'center', justifyContent: 'center', minHeight: '50vh' }}>
      <Spinner />
    </div>
  )
}

/** Hides a module the user turned off, with a way to turn it back on. */
function ModuleGate({ module, children }: { module: ModuleId; children: ReactNode }) {
  const d = useData()
  const { t } = useT()
  if (d.prefs.enabledModules.includes(module)) return <>{children}</>
  return (
    <>
      <TopBar title={t(SNav.modules)} />
      <Page>
        <Empty icon="tune" title={t(SWeb.pageMissingModule)}>
          <Button onClick={() => go('/settings')}>{t(SNav.settings)}</Button>
        </Empty>
      </Page>
    </>
  )
}

function Routes() {
  const seg = useRoute()
  const rest = seg.slice(1)
  switch (seg[0] ?? 'today') {
    case 'today':
      return <Today />
    case 'modules':
      return <Modules />
    case 'settings':
      return <Settings seg={rest} />
    case 'scan':
      return <Scan seg={rest} />
    case 'share':
      return <Share />
    case 'limits':
      return <ModuleGate module="LIMITS"><Limits seg={rest} /></ModuleGate>
    case 'bills':
      return <ModuleGate module="BILLS"><Bills seg={rest} /></ModuleGate>
    case 'budget':
      return <ModuleGate module="BUDGET"><Budget seg={rest} /></ModuleGate>
    case 'urdu':
      return <ModuleGate module="URDU"><Urdu seg={rest} /></ModuleGate>
    case 'shopping':
      return <ModuleGate module="SHOPPING"><Shopping seg={rest} /></ModuleGate>
    default:
      return <NotFound />
  }
}

export function NotFound() {
  const { t } = useT()
  return (
    <>
      <TopBar title={t(SCommon.appName)} noBack />
      <Page>
        <Empty icon="info" title={t(SWeb.notFound)}>
          <Button onClick={() => go('/today', true)}>{t(SWeb.goToday)}</Button>
        </Empty>
      </Page>
    </>
  )
}

function BottomNav() {
  const { t } = useT()
  const top = useRoute()[0] ?? 'today'
  const item = (path: string, icon: IconName, label: string, scan = false) => {
    const current = top === path || (path === 'modules' && ['limits', 'bills', 'budget', 'urdu', 'shopping'].includes(top))
    return (
      <a
        key={path}
        href={`#/${path}`}
        className={`navitem${scan ? ' scan' : ''}`}
        aria-current={current ? 'page' : undefined}
        onClick={(e) => {
          e.preventDefault()
          go('/' + path, top === path)
        }}
      >
        <span className="pill"><Icon name={icon} size={scan ? 28 : 24} /></span>
        <span>{label}</span>
      </a>
    )
  }
  return (
    <nav className="bottomnav" aria-label={t(SCommon.appName)}>
      <div className="inner">
        {item('today', 'today', t(SNav.today))}
        {item('modules', 'modules', t(SNav.modules))}
        {item('scan', 'camera', t(SNav.scan), true)}
        {item('settings', 'settings', t(SNav.settings))}
      </div>
    </nav>
  )
}
