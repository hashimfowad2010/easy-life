// Shared building blocks. Every visible string comes from a Txt (appStrings/webStrings) via useT().
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Provenance } from '../data/types'
import { SCommon, SProvenance } from '../i18n/appStrings'
import { SWeb } from '../i18n/webStrings'
import type { Txt } from '../i18n/txt'
import { useT } from './i18n'
import { Icon, type IconName } from './icons'
import { back } from './router'

export function TopBar({ title, backTo, actions, noBack }: { title: ReactNode; backTo?: string; actions?: ReactNode; noBack?: boolean }) {
  const { t } = useT()
  return (
    <header className="topbar">
      {!noBack && (
        <button className="iconbtn" onClick={() => back(backTo)} aria-label={t(SCommon.back)}>
          <Icon name="back" />
        </button>
      )}
      <h1 style={noBack ? { paddingInlineStart: 6 } : undefined}>{title}</h1>
      {actions}
    </header>
  )
}

export function Page({ children, noNav, className }: { children: ReactNode; noNav?: boolean; className?: string }) {
  return <main id="main" className={`page${noNav ? ' no-nav' : ''}${className ? ' ' + className : ''}`}>{children}</main>
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'filled' | 'tonal' | 'outline' | 'text' | 'danger' | 'accent'; icon?: IconName; small?: boolean; block?: boolean }

export function Button({ variant = 'filled', icon, small, block, className, children, ...rest }: BtnProps) {
  const cls = ['btn', variant !== 'filled' ? variant : '', small ? 'small' : '', block ? 'block' : '', className ?? ''].filter(Boolean).join(' ')
  return (
    <button type="button" className={cls} {...rest}>
      {icon && <Icon name={icon} size={small ? 18 : 20} />}
      {children}
    </button>
  )
}

export function IconButton({ icon, label, onClick, disabled }: { icon: IconName; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="iconbtn" onClick={onClick} aria-label={label} title={label} disabled={disabled}>
      <Icon name={icon} />
    </button>
  )
}

export function Card({ children, className, onClick, mod, style }: { children: ReactNode; className?: string; onClick?: () => void; mod?: string; style?: React.CSSProperties }) {
  const cls = ['card', mod ? `mod-${mod} module` : '', onClick ? 'clickable' : '', className ?? ''].filter(Boolean).join(' ')
  if (onClick) {
    return (
      <button type="button" className={cls} onClick={onClick} style={style}>
        {children}
      </button>
    )
  }
  return <section className={cls} style={style}>{children}</section>
}

export function CardHead({ icon, title, sub, right, mod }: { icon?: IconName; title: ReactNode; sub?: ReactNode; right?: ReactNode; mod?: string }) {
  return (
    <div className={`head${mod ? ` mod-${mod}` : ''}`}>
      {icon && (
        <span className="icon-bubble">
          <Icon name={icon} />
        </span>
      )}
      <div className="grow">
        <h3>{title}</h3>
        {sub && <div className="muted small">{sub}</div>}
      </div>
      {right}
    </div>
  )
}

export function Chip({ children, kind, icon }: { children: ReactNode; kind?: 'demo' | 'ai' | 'ok' | 'warn' | 'bad'; icon?: IconName }) {
  return (
    <span className={`chip${kind ? ' ' + kind : ''}`}>
      {icon && <Icon name={icon} size={14} />}
      {children}
    </span>
  )
}

export function provenanceLabel(p: Provenance | string | null | undefined): Txt {
  switch (p) {
    case 'GEMINI_FREE': return SProvenance.gemini
    case 'CLAUDE': return SProvenance.claude
    case 'DEMO': return SProvenance.demo
    case 'MANUAL': return SProvenance.manual
    case 'IMPORTED': return SProvenance.imported
    case 'COMMUNITY': return SProvenance.community
    default: return SWeb.onDevice
  }
}

/** Where a value came from (spec rule 7). Demo rows are always labelled "Demo data". */
export function SourceChip({ source, isDemo }: { source: Provenance | string | null | undefined; isDemo?: boolean }) {
  const { t } = useT()
  if (isDemo || source === 'DEMO') return <Chip kind="demo" icon="flask">{t(SProvenance.demo)}</Chip>
  const ai = source === 'GEMINI_FREE' || source === 'CLAUDE'
  return <Chip kind={ai ? 'ai' : undefined} icon={ai ? 'sparkle' : source === 'MANUAL' ? 'edit' : 'device'}>{t(provenanceLabel(source))}</Chip>
}

export function DemoChip() {
  const { t } = useT()
  return <Chip kind="demo" icon="flask">{t(SProvenance.demo)}</Chip>
}

type FieldProps = {
  label: ReactNode
  value: string
  onChange: (v: string) => void
  type?: string
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode']
  uncertain?: boolean
  help?: ReactNode
  error?: ReactNode
  placeholder?: string
  multiline?: boolean
  rows?: number
  autoFocus?: boolean
  maxLength?: number
  dir?: 'ltr' | 'rtl' | 'auto'
  list?: string
}

export function Field({ label, value, onChange, type = 'text', inputMode, uncertain, help, error, placeholder, multiline, rows, autoFocus, maxLength, dir, list }: FieldProps) {
  const id = useId()
  const { t } = useT()
  return (
    <div className={`field${uncertain ? ' uncertain' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} rows={rows} autoFocus={autoFocus} maxLength={maxLength} dir={dir ?? 'auto'} />
      ) : (
        <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} inputMode={inputMode} placeholder={placeholder} autoFocus={autoFocus} maxLength={maxLength} dir={dir} list={list} />
      )}
      {uncertain && <span className="check">{t(SCommon.checkThis)}</span>}
      {error && <span className="err">{error}</span>}
      {help && <span className="help">{help}</span>}
    </div>
  )
}

export function Select<V extends string>({ label, value, onChange, options, uncertain }: { label: ReactNode; value: V; onChange: (v: V) => void; options: [V, string][]; uncertain?: boolean }) {
  const id = useId()
  const { t } = useT()
  return (
    <div className={`field${uncertain ? ' uncertain' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as V)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
      {uncertain && <span className="check">{t(SCommon.checkThis)}</span>}
    </div>
  )
}

export function Toggle({ label, sub, checked, onChange, disabled }: { label: ReactNode; sub?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <label className="toggle" htmlFor={id}>
      <span className="main">
        <span style={{ fontWeight: 600 }}>{label}</span>
        {sub && <span className="muted small" style={{ display: 'block' }}>{sub}</span>}
      </span>
      <input id={id} type="checkbox" role="switch" className="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

export function Segmented<V extends string>({ value, onChange, options, label }: { value: V; onChange: (v: V) => void; options: [V, ReactNode][]; label?: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  )
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    ref.current?.querySelector<HTMLElement>('input, textarea, select, button')?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="scrim" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" ref={ref} onClick={(e) => e.stopPropagation()}>
        {title && <h2>{title}</h2>}
        {children}
      </div>
    </div>
  )
}

export function ConfirmSheet({ open, title, body, confirmLabel, danger, onConfirm, onClose }: { open: boolean; title: ReactNode; body?: ReactNode; confirmLabel: ReactNode; danger?: boolean; onConfirm: () => void; onClose: () => void }) {
  const { t } = useT()
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {body && <p className="muted">{body}</p>}
      <div className="btnrow">
        <Button variant="text" onClick={onClose}>{t(SCommon.cancel)}</Button>
        <Button variant={danger ? 'danger' : 'filled'} onClick={() => { onConfirm(); onClose() }}>{confirmLabel}</Button>
      </div>
    </Sheet>
  )
}

// ------------------------------------------------------------------ snackbar

interface Snack {
  id: number
  text: string
  action?: { label: string; run: () => void }
}
let snack: Snack | null = null
let snackSeq = 0
const snackListeners = new Set<() => void>()
let snackTimer: ReturnType<typeof setTimeout> | null = null

export function toast(text: string, action?: { label: string; run: () => void }, ms = action ? 6000 : 3000) {
  snack = { id: ++snackSeq, text, action }
  snackListeners.forEach((l) => l())
  if (snackTimer) clearTimeout(snackTimer)
  snackTimer = setTimeout(() => {
    snack = null
    snackListeners.forEach((l) => l())
  }, ms)
}

export function SnackbarHost() {
  const s = useSyncExternalStore((cb) => { snackListeners.add(cb); return () => snackListeners.delete(cb) }, () => snack)
  if (!s) return null
  return (
    <div className="snackbar" role="status" aria-live="polite">
      <span className="grow">{s.text}</span>
      {s.action && (
        <button className="btn text small" onClick={() => { s.action!.run(); snack = null; snackListeners.forEach((l) => l()) }}>
          {s.action.label}
        </button>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ charts

export function ProgressRing({ fraction, size = 132, stroke = 12, color = 'var(--primary)', children, label }: { fraction: number; size?: number; stroke?: number; color?: string; children?: ReactNode; label?: string }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const f = Math.max(0, Math.min(1, fraction))
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-highest)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${c * f} ${c}`} />
      </svg>
      <div className="label">{children}</div>
    </div>
  )
}

export function BarChart({ bars, limit, height = 140, label }: { bars: { label: string; value: number; over?: boolean; title?: string }[]; limit?: number | null; height?: number; label?: string }) {
  const max = Math.max(1, limit ?? 0, ...bars.map((b) => b.value)) * 1.08
  return (
    <div className="bars" style={{ height }} role="img" aria-label={label}>
      {limit != null && <div className="limit-line" style={{ bottom: `calc(${(limit / max) * 100}% * (${height - 36} / ${height}) + 18px)` }} />}
      {bars.map((b, i) => (
        <div className="b" key={i} title={b.title}>
          <div className={`v${b.over ? ' over' : ''}`} style={{ height: `${(b.value / max) * (height - 36)}px` }} />
          <span className="lbl">{b.label}</span>
        </div>
      ))}
    </div>
  )
}

export function LinearBar({ fraction, risk }: { fraction: number; risk?: string }) {
  return (
    <div className={`bar-track${risk ? ` risk-${risk}` : ''}`}>
      <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(1, fraction)) * 100}%` }} />
    </div>
  )
}

export function Empty({ icon, title, body, children }: { icon: IconName; title: ReactNode; body?: ReactNode; children?: ReactNode }) {
  return (
    <div className="col center" style={{ padding: '28px 8px', alignItems: 'center' }}>
      <span className="icon-bubble" style={{ width: 64, height: 64, borderRadius: 20 }}>
        <Icon name={icon} size={34} />
      </span>
      <h2>{title}</h2>
      {body && <p className="muted" style={{ maxWidth: 440 }}>{body}</p>}
      {children}
    </div>
  )
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />
}

export function Progress({ value }: { value: number | null }) {
  return (
    <div className={`progress${value == null ? ' indeterminate' : ''}`} role="progressbar" aria-valuenow={value == null ? undefined : Math.round(value * 100)}>
      <div style={value == null ? undefined : { width: `${Math.round(value * 100)}%` }} />
    </div>
  )
}

/** Reads text aloud in the current language (speechSynthesis, on the device). */
export function ReadAloud({ text, lang }: { text: string; lang: 'en' | 'ur' }) {
  const { t } = useT()
  const [on, setOn] = useState(false)
  useEffect(() => () => { if (on) speechSynthesis.cancel() }, [on])
  if (typeof speechSynthesis === 'undefined') return null
  return (
    <Button
      variant="tonal"
      small
      icon={on ? 'stop' : 'speaker'}
      onClick={async () => {
        const { speak, stopSpeaking, voicesReady } = await import('../core/speech')
        if (on) {
          stopSpeaking()
          setOn(false)
          return
        }
        await voicesReady()
        setOn(true)
        speak(text, lang, 0.95, () => setOn(false))
      }}
    >
      {t(on ? SCommon.stopReading : SCommon.readAloud)}
    </Button>
  )
}

export function Money({ amount, className }: { amount: number; className?: string }) {
  return <span className={`num${className ? ' ' + className : ''}`}>{`Rs ${Math.round(Math.abs(amount)).toLocaleString('en-US')}`}</span>
}
