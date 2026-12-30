// Settings → My account (port of AccountScreen.kt).
import { useEffect, useState } from 'react'
import { passBudgetLock } from '../../app/lock'
import { deleteAccount, logIn, logOut, syncAccountQuietly, syncNow, useAccount } from '../../app/account'
import { useData } from '../../data/store'
import { SAccount, SBudget } from '../../i18n/appStrings'
import { Button, Card, ConfirmSheet, Page, TopBar } from '../../ui/components'
import { useT } from '../../ui/i18n'

const ERR = { LOGIN: SAccount.errLogin, EXISTS: SAccount.errExists, INPUT: SAccount.errInput, OFFLINE: SAccount.errOffline, OFF: SAccount.errOff, OTHER: SAccount.errOther }

export function Account() {
  const { t } = useT()
  const s = useAccount()
  const { prefs } = useData()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [asking, setAsking] = useState(false)
  const [open, setOpen] = useState(!prefs.budgetLock)
  useEffect(() => { void syncAccountQuietly() }, [])
  return (
    <>
      <TopBar title={t(SAccount.title)} backTo="/settings" />
      <Page>
        {!open ? <Button block onClick={() => void passBudgetLock(prefs).then(setOpen)}>{t(SBudget.unlock)}</Button> : <>
          {s.error && <div className="banner warn" role="alert"><span>{t(ERR[s.error])}</span></div>}
          {s.email == null ? (
            <form className="stack" onSubmit={(e) => { e.preventDefault(); void logIn(email, password, false) }}>
              <p>{t(SAccount.intro)}</p>
              <label className="field"><span>{t(SAccount.email)}</span><input type="email" dir="ltr" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
              <label className="field"><span>{t(SAccount.password)}</span><input type="password" dir="ltr" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
              <div className="banner warn"><span>{t(SAccount.noReset)}</span></div>
              <Button block disabled={s.busy} onClick={() => void logIn(email, password, false)}>{t(s.busy ? SAccount.working : SAccount.logIn)}</Button>
              <Button block variant="outline" disabled={s.busy} onClick={() => void logIn(email, password, true)}>{t(SAccount.signUp)}</Button>
              <p className="muted small">{t(SAccount.sent)}</p>
            </form>
          ) : (
            <div className="stack">
              <h2 dir="ltr">{s.email}</h2>
              {s.synced && <div className="banner info"><span>{t(SAccount.synced)}</span></div>}
              {s.conflict && (
                <Card>
                  <h3>{t(SAccount.conflictTitle)}</h3>
                  <p>{t(SAccount.conflictBody)}</p>
                  <Button block disabled={s.busy} onClick={() => void syncNow(false)}>{t(SAccount.keepAccount)}</Button>
                  <Button block variant="outline" disabled={s.busy} onClick={() => void syncNow(true)}>{t(SAccount.keepDevice)}</Button>
                </Card>
              )}
              <Button block disabled={s.busy} onClick={() => void syncNow()}>{t(s.busy ? SAccount.working : SAccount.syncNow)}</Button>
              <Button block variant="outline" disabled={s.busy} onClick={() => void logOut()}>{t(SAccount.logOut)}</Button>
              <p className="muted small">{t(SAccount.logOutNote)} {t(SAccount.sent)}</p>
              <Button block variant="outline" onClick={() => setAsking(true)}>{t(SAccount.delete)}</Button>
            </div>
          )}
        </>}
      </Page>
      <ConfirmSheet open={asking} danger title={t(SAccount.delete)} body={t(SAccount.deleteBody)} confirmLabel={t(SAccount.delete)} onClose={() => setAsking(false)} onConfirm={() => void deleteAccount()} />
    </>
  )
}
