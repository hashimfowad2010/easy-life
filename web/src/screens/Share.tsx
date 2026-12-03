// Something was shared into the installed website (Android "Share → Easy Life"): a bank SMS, other text or photos.
// Same choices as the app's share sheet; the shared copy is removed from the browser's cache as soon as it is read.
import { useEffect, useState } from 'react'
import { router } from '../app/ai'
import { createFromImages, createFromText } from '../app/scan'
import { SHARE_CACHE, SHARE_META, shareFile, type SharedMeta } from '../app/shareTarget'
import { PastedSms } from '../core/budget/budgetCore'
import { parseShoppingList } from '../core/parse/shoppingList'
import { nowLdt } from '../core/time'
import { createList, ingestPasted, type PasteSummary } from '../data/repo'
import { act } from '../data/store'
import { SCommon, SShop } from '../i18n/appStrings'
import { SWeb } from '../i18n/webStrings'
import { Button, Card, Empty, Page, Spinner, TopBar } from '../ui/components'
import { useT } from '../ui/i18n'
import { Icon } from '../ui/icons'
import { go } from '../ui/router'
import { PasteResult } from './budget/BudgetRoutes'

interface Shared {
  text: string
  files: File[]
}

/** Reads what the service worker stored, then deletes it. */
async function takeShared(): Promise<Shared | null> {
  if (typeof caches === 'undefined') return null
  try {
    const cache = await caches.open(SHARE_CACHE)
    const base = document.baseURI
    const metaRes = await cache.match(new URL(SHARE_META, base).href)
    if (!metaRes) return null
    const meta = (await metaRes.json()) as SharedMeta
    const files: File[] = []
    for (let i = 0; i < meta.files; i++) {
      const r = await cache.match(new URL(shareFile(i), base).href)
      if (r) files.push(new File([await r.blob()], `shared-${i}`, { type: meta.types[i] || 'image/jpeg' }))
    }
    await caches.delete(SHARE_CACHE)
    const text = [meta.title, meta.text, meta.url].map((s) => (s ?? '').trim()).filter(Boolean).join('\n')
    return { text, files }
  } catch {
    return null
  }
}

export default function Share() {
  const { t } = useT()
  const [shared, setShared] = useState<Shared | null | undefined>(undefined)
  const [result, setResult] = useState<PasteSummary | null>(null)

  useEffect(() => {
    void takeShared().then((s) => {
      // Photos go straight to Scan, like the app.
      const images = s?.files.filter((f) => f.type.startsWith('image/')) ?? []
      if (s && images.length) {
        go(`/scan/${createFromImages(images).id}`, true)
        return
      }
      setShared(s && s.text ? s : null)
    })
  }, [])

  if (shared === undefined) {
    return (
      <Page>
        <div className="row" style={{ gap: 10 }}><Spinner /><span>{t(SCommon.loading)}</span></div>
      </Page>
    )
  }
  if (shared === null) {
    return (
      <>
        <TopBar title={t(SWeb.sharedTitle)} backTo="/today" />
        <Page>
          <Empty icon="share" title={t(SCommon.nothingHereYet)}>
            <Button onClick={() => go('/today', true)}>{t(SWeb.goToday)}</Button>
          </Empty>
        </Page>
      </>
    )
  }

  const text = shared.text
  const bank = PastedSms.isBankAlert(text)
  const toBudget = () => setResult(act((x) => ingestPasted(x, text, nowLdt(), 'SHARE')))
  const toUrdu = () => go(`/urdu?tab=1&draft=${createFromText(text, null).id}`, true)
  const toShopping = async () => {
    const r = await router.run('list_normalize', { text })
    const items = r.value?.items ?? parseShoppingList(text).items
    const id = act((x) => createList(x, t(SShop.defaultName), items))
    go(`/shopping/${id}`, true)
  }

  return (
    <>
      <TopBar title={t(SWeb.sharedTitle)} backTo="/today" />
      <Page>
        <Card>
          <pre className="pre" style={{ maxHeight: 220, overflow: 'auto', margin: 0, whiteSpace: 'pre-wrap' }} dir="auto">{text.slice(0, 800)}</pre>
        </Card>
        {result ? (
          <>
            <PasteResult r={result} />
            <Button block icon="wallet" onClick={() => go('/budget', true)}>{t(SCommon.continueText)}</Button>
          </>
        ) : (
          <>
            {bank && <div className="banner info"><Icon name="wallet" /><span>{t(SWeb.sharedBankAlert)}</span></div>}
            {!bank && <p style={{ margin: 0 }}>{t(SWeb.sharedOther)}</p>}
            <Button block variant={bank ? 'filled' : 'outline'} icon="wallet" onClick={toBudget}>{t(SWeb.sendToBudget)}</Button>
            <Button block variant={bank ? 'outline' : 'filled'} icon="translate" onClick={toUrdu}>{t(SWeb.sendToUrdu)}</Button>
            <Button block variant="outline" icon="cart" onClick={() => void toShopping()}>{t(SWeb.sendToShopping)}</Button>
          </>
        )}
      </Page>
    </>
  )
}
