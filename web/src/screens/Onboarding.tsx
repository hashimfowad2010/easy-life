// Language -> modules -> city + pilot code -> anonymous impact opt-in. No permissions are asked here
// (same flow as the app's OnboardingScreen.kt).
import { useState } from 'react'
import { nowLdt } from '../core/time'
import { act } from '../data/store'
import { ensureInstallInfo } from '../data/repo'
import { MODULES, type ModuleId } from '../data/types'
import { SCommon, SOnboarding } from '../i18n/appStrings'
import { SWeb } from '../i18n/webStrings'
import type { Lang } from '../i18n/txt'
import { Button, Card, Field, Progress } from '../ui/components'
import { useT } from '../ui/i18n'
import { Icon } from '../ui/icons'
import { MODULE_INFO, ModuleIcon } from '../ui/shared'

/** City names are proper nouns and stay in English, as in the app. */
export const PAKISTAN_CITIES = ['Lahore', 'Karachi', 'Islamabad', 'Rawalpindi', 'Faisalabad', 'Multan', 'Peshawar', 'Quetta', 'Gujranwala', 'Sialkot', 'Hyderabad', 'Other']

export function Onboarding() {
  const { t } = useT()
  const [step, setStep] = useState(0)
  const [modules, setModules] = useState<ModuleId[]>([...MODULES])
  const [city, setCity] = useState('Lahore')
  const [pilot, setPilot] = useState('')
  const total = 4

  const chooseLanguage = (lang: Lang) => {
    act((d) => { d.prefs.language = lang })
    setStep(1)
  }

  const finish = (impact: boolean) =>
    act((d) => {
      d.prefs.enabledModules = MODULES.filter((m) => modules.includes(m))
      d.prefs.city = city
      d.prefs.pilotCode = pilot.trim() || null
      d.prefs.impactOptIn = impact
      d.prefs.impactOptInAt = impact ? nowLdt() : null
      d.prefs.onboardingDone = true
      ensureInstallInfo(d)
    })

  return (
    <div className="app">
      <main id="main" className="page no-nav" style={{ minHeight: '100dvh', paddingTop: 20 }}>
        <Progress value={(step + 1) / total} />
        <span className="small muted">{t(SOnboarding.step, step + 1, total)}</span>

        <div className="col" style={{ flex: 1, gap: 14, padding: '10px 0' }}>
          {step === 0 && (
            <>
              <div className="row" style={{ gap: 14, marginTop: 8 }}>
                <img src="./icon.svg" alt="" width={56} height={56} style={{ borderRadius: 16 }} />
                <h1 style={{ margin: 0 }}>{t(SOnboarding.welcome)}</h1>
              </div>
              <p style={{ fontSize: '1.1rem', margin: 0 }}>{t(SOnboarding.tagline)}</p>
              <h2 style={{ marginBottom: 0 }}>{t(SOnboarding.chooseLanguageBoth)}</h2>
              {/* Both buttons are shown in their own language, so anyone can pick. */}
              <Button block onClick={() => chooseLanguage('ur')} lang="ur" dir="rtl" style={{ fontFamily: 'var(--font-urdu)', fontSize: '1.25rem', minHeight: 58 }}>
                اردو
              </Button>
              <Button block variant="outline" onClick={() => chooseLanguage('en')} lang="en" style={{ fontSize: '1.15rem', minHeight: 58 }}>
                English
              </Button>
              <p className="small muted">{t(SOnboarding.languageNote)}</p>
              <div className="banner info" style={{ marginTop: 8 }}>
                <Icon name="lock" />
                <span>{t(SWeb.privacyPromise)}</span>
              </div>
              <p className="small muted">{t(SWeb.websiteNote)}</p>
            </>
          )}

          {step === 1 && (
            <>
              <h2>{t(SOnboarding.pickModules)}</h2>
              <p className="muted" style={{ margin: 0 }}>{t(SOnboarding.pickModulesNote)}</p>
              {MODULES.map((m) => {
                const on = modules.includes(m)
                return (
                  <label key={m} className="card" style={{ display: 'flex', alignItems: 'center', gap: 14, cursor: 'pointer' }}>
                    <ModuleIcon module={m} />
                    <span className="grow">
                      <strong style={{ display: 'block' }}>{t(MODULE_INFO[m].title)}</strong>
                      <span className="small muted">{t(MODULE_INFO[m].desc)}</span>
                    </span>
                    <input
                      type="checkbox"
                      className="checkbox"
                      checked={on}
                      onChange={(e) => setModules(e.target.checked ? [...modules, m] : modules.filter((x) => x !== m))}
                    />
                  </label>
                )
              })}
            </>
          )}

          {step === 2 && (
            <>
              <h2>{t(SOnboarding.city)}</h2>
              <div className="chips" role="group" aria-label={t(SOnboarding.city)}>
                {PAKISTAN_CITIES.map((c) => (
                  <button key={c} type="button" className="chip select en" aria-pressed={city === c} onClick={() => setCity(c)}>{c}</button>
                ))}
              </div>
              <Field label={t(SOnboarding.pilotCode)} value={pilot} onChange={(v) => setPilot(v.slice(0, 20))} help={t(SOnboarding.pilotCodeHelp)} dir="ltr" maxLength={20} />
            </>
          )}

          {step === 3 && (
            <>
              <h2>{t(SOnboarding.impactTitle)}</h2>
              <Card>
                <p style={{ margin: 0, fontSize: '1.05rem' }}>{t(SOnboarding.impactBody)}</p>
              </Card>
              <p className="small muted">{t(SOnboarding.languageNote)}</p>
            </>
          )}
        </div>

        {step === 3 ? (
          <div className="col" style={{ gap: 8 }}>
            <Button block onClick={() => finish(true)}>{t(SOnboarding.impactYes)}</Button>
            <Button block variant="outline" onClick={() => finish(false)}>{t(SOnboarding.impactNo)}</Button>
          </div>
        ) : step > 0 ? (
          <div className="row" style={{ gap: 12 }}>
            <Button variant="outline" className="grow" onClick={() => setStep(step - 1)}>{t(SCommon.back)}</Button>
            <Button className="grow" disabled={step === 1 && modules.length === 0} onClick={() => setStep(step + 1)}>{t(SCommon.next)}</Button>
          </div>
        ) : null}
      </main>
    </div>
  )
}
