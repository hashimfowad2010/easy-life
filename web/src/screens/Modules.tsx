// The five modules as tiles with a one-line status (port of ModulesScreen.kt).
import { budgetHidden } from '../app/lock'
import { selectedBundle, monthTx, unpaidBills } from '../data/derived'
import { billState } from '../data/repo'
import { useData } from '../data/store'
import { MODULES, type ModuleId } from '../data/types'
import { Fmt } from '../i18n/fmt'
import { SBudget, SCommon, SNav } from '../i18n/appStrings'
import { T } from '../i18n/txt'
import { Page } from '../ui/components'
import { useT } from '../ui/i18n'
import { Icon } from '../ui/icons'
import { go } from '../ui/router'
import { MODULE_INFO } from '../ui/shared'

const S = {
  billsDue: T('%1$s bills due', '%1$s بل باقی'),
  noBillsDue: T('No bills due', 'کوئی بل باقی نہیں'),
  setUp: T('Tap to set up', 'ترتیب دینے کے لیے دبائیں'),
  shopReady: T('Lists, prices, budget check', 'فہرست، قیمتیں، بجٹ'),
  spent: T('%1$s spent this month', 'اس مہینے %1$s خرچ'),
  urduReady: T('Translate, scan, listen', 'ترجمہ، اسکین، سنیں'),
}

export function Modules() {
  const d = useData()
  const { t, lang } = useT()
  const meter = selectedBundle(d)
  const due = unpaidBills(d).filter((b) => billState(b) !== 'PAID').length
  const spent = monthTx(d).filter((x) => x.direction === 'DEBIT' && !x.excluded).reduce((s, x) => s + x.amount, 0)

  const status = (m: ModuleId): string => {
    switch (m) {
      case 'LIMITS': {
        const s = meter?.dashboard.status
        return s ? `${Fmt.fraction(s.usedSoFar, meter!.dashboard.limit, lang)} ${t(SCommon.units)}` : t(S.setUp)
      }
      case 'BILLS':
        return due > 0 ? t(S.billsDue, Fmt.ltr(String(due), lang)) : t(S.noBillsDue)
      case 'BUDGET':
        if (budgetHidden(d.prefs)) return t(SBudget.locked)
        return spent > 0 ? t(S.spent, Fmt.rupees(spent, lang)) : t(S.setUp)
      case 'URDU':
        return t(S.urduReady)
      default:
        return t(S.shopReady)
    }
  }

  return (
    <Page>
      <h1>{t(SNav.modules)}</h1>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 12 }}>
        {MODULES.map((m) => {
          const enabled = d.prefs.enabledModules.includes(m)
          const info = MODULE_INFO[m]
          return (
            <button
              key={m}
              type="button"
              className={`card clickable mod-${m}`}
              onClick={() => go(info.route)}
              style={{
                minHeight: 170,
                opacity: enabled ? 1 : 0.5,
                background: 'linear-gradient(135deg, var(--accent-container), color-mix(in srgb, var(--accent) 16%, var(--accent-container)))',
                color: 'var(--on-accent-container)',
                borderColor: 'transparent',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 4,
              }}
            >
              <span className="icon-bubble" style={{ width: 48, height: 48, background: 'color-mix(in srgb, var(--surface) 80%, transparent)', color: 'var(--accent)' }}>
                <Icon name={info.icon} size={28} />
              </span>
              <strong style={{ marginTop: 6, fontSize: '1.05rem' }}>{t(info.title)}</strong>
              <span className="small" style={{ opacity: 0.8 }}>{t(info.desc)}</span>
              <span className="small" style={{ marginTop: 'auto', paddingTop: 6, color: 'var(--accent)', fontWeight: 650 }}>
                {enabled ? status(m) : t(SNav.moduleOff)}
              </span>
            </button>
          )
        })}
      </div>
    </Page>
  )
}
