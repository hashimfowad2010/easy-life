// Colours, dark mode, text size and Urdu font, applied as CSS variables. Same palettes as Palettes.kt/Theme.kt.
import type { Lang } from '../i18n/txt'
import type { Palette, Prefs, ThemeMode } from '../data/types'

type Scheme = Record<string, string>

const hsl = (h: number, s: number, l: number) => `hsl(${h} ${Math.round(Math.min(1, Math.max(0, s)) * 1000) / 10}% ${Math.round(l * 1000) / 10}%)`

const TEAL_LIGHT: Scheme = {
  primary: '#00796B', onPrimary: '#FFFFFF', primaryContainer: '#B2E5DD', onPrimaryContainer: '#00201C',
  secondary: '#4A635F', secondaryContainer: '#CCE8E2', onSecondaryContainer: '#05201C',
  tertiary: '#A65200', tertiaryContainer: '#FFDCC2', onTertiaryContainer: '#341100',
  error: '#BA1A1A', errorContainer: '#FFDAD6', onErrorContainer: '#410002',
  background: '#F6FAF9', onBackground: '#171D1C', surface: '#F6FAF9', onSurface: '#171D1C',
  surfaceVariant: '#DAE5E1', onSurfaceVariant: '#3F4947', outline: '#6F7977', outlineVariant: '#BEC9C6',
  surfaceLowest: '#FFFFFF', surfaceLow: '#F0F5F3', surfaceContainer: '#EAEFED', surfaceHigh: '#E4EAE8', surfaceHighest: '#DEE4E2',
}

const TEAL_DARK: Scheme = {
  primary: '#80CBC0', onPrimary: '#003731', primaryContainer: '#005048', onPrimaryContainer: '#A0F2E6',
  secondary: '#B1CCC6', secondaryContainer: '#334B47', onSecondaryContainer: '#CCE8E2',
  tertiary: '#FFB77C', tertiaryContainer: '#793100', onTertiaryContainer: '#FFDCC2',
  error: '#FFB4AB', errorContainer: '#93000A', onErrorContainer: '#FFDAD6',
  background: '#0F1514', onBackground: '#DEE4E2', surface: '#0F1514', onSurface: '#DEE4E2',
  surfaceVariant: '#3F4947', onSurfaceVariant: '#BEC9C6', outline: '#899390', outlineVariant: '#3F4947',
  surfaceLowest: '#0A0F0E', surfaceLow: '#171D1C', surfaceContainer: '#1B2120', surfaceHigh: '#252B2A', surfaceHighest: '#303635',
}

const SPECS: Record<Exclude<Palette, 'TEAL'>, [number, number, number, number, number]> = {
  BLUE: [215, 0.7, 280, 0.35, 0.36],
  GREEN: [140, 0.55, 45, 0.6, 0.3],
  PURPLE: [270, 0.5, 330, 0.45, 0.4],
  ORANGE: [25, 0.85, 200, 0.4, 0.34],
  ROSE: [345, 0.65, 25, 0.6, 0.38],
}

function light(p: Palette): Scheme {
  if (p === 'TEAL') return TEAL_LIGHT
  const [h, s, th, ts, tone] = SPECS[p]
  return {
    primary: hsl(h, s, tone), onPrimary: '#FFFFFF', primaryContainer: hsl(h, s * 0.9, 0.9), onPrimaryContainer: hsl(h, s, 0.12),
    secondary: hsl(h, 0.18, 0.38), secondaryContainer: hsl(h, 0.3, 0.9), onSecondaryContainer: hsl(h, 0.3, 0.12),
    tertiary: hsl(th, ts, tone), tertiaryContainer: hsl(th, ts, 0.9), onTertiaryContainer: hsl(th, ts, 0.12),
    error: '#BA1A1A', errorContainer: '#FFDAD6', onErrorContainer: '#410002',
    background: hsl(h, 0.2, 0.975), onBackground: hsl(h, 0.08, 0.1), surface: hsl(h, 0.2, 0.975), onSurface: hsl(h, 0.08, 0.1),
    surfaceVariant: hsl(h, 0.15, 0.88), onSurfaceVariant: hsl(h, 0.08, 0.28), outline: hsl(h, 0.06, 0.46), outlineVariant: hsl(h, 0.1, 0.77),
    surfaceLowest: '#FFFFFF', surfaceLow: hsl(h, 0.18, 0.955), surfaceContainer: hsl(h, 0.16, 0.935), surfaceHigh: hsl(h, 0.14, 0.915), surfaceHighest: hsl(h, 0.12, 0.895),
  }
}

function dark(p: Palette): Scheme {
  if (p === 'TEAL') return TEAL_DARK
  const [h, s, th, ts] = SPECS[p]
  return {
    primary: hsl(h, s * 0.7, 0.75), onPrimary: hsl(h, s, 0.15), primaryContainer: hsl(h, s * 0.8, 0.28), onPrimaryContainer: hsl(h, s * 0.7, 0.9),
    secondary: hsl(h, 0.2, 0.75), secondaryContainer: hsl(h, 0.18, 0.28), onSecondaryContainer: hsl(h, 0.3, 0.9),
    tertiary: hsl(th, ts * 0.8, 0.75), tertiaryContainer: hsl(th, ts * 0.7, 0.28), onTertiaryContainer: hsl(th, ts * 0.6, 0.9),
    error: '#FFB4AB', errorContainer: '#93000A', onErrorContainer: '#FFDAD6',
    background: hsl(h, 0.12, 0.065), onBackground: hsl(h, 0.08, 0.9), surface: hsl(h, 0.12, 0.065), onSurface: hsl(h, 0.08, 0.9),
    surfaceVariant: hsl(h, 0.08, 0.27), onSurfaceVariant: hsl(h, 0.1, 0.78), outline: hsl(h, 0.06, 0.57), outlineVariant: hsl(h, 0.08, 0.27),
    surfaceLowest: hsl(h, 0.1, 0.04), surfaceLow: hsl(h, 0.1, 0.1), surfaceContainer: hsl(h, 0.1, 0.12), surfaceHigh: hsl(h, 0.1, 0.165), surfaceHighest: hsl(h, 0.1, 0.21),
  }
}

const EXTRA_LIGHT: Scheme = {
  limits: '#B45309', limitsContainer: '#FFF1D6', onLimitsContainer: '#4A2800',
  bills: '#1E5FBF', billsContainer: '#DCE9FF', onBillsContainer: '#0B2350',
  budget: '#2E7D32', budgetContainer: '#DDF2DE', onBudgetContainer: '#0D3311',
  urdu: '#7B3FA0', urduContainer: '#F1E3FA', onUrduContainer: '#331045',
  shopping: '#C2185B', shoppingContainer: '#FCE4EC', onShoppingContainer: '#4A0A24',
  safe: '#2E7D32', watch: '#B26A00', danger: '#D84315', crossed: '#B71C1C',
  demo: '#6D4C41', demoContainer: '#FFE0B2', onDemoContainer: '#3E2723',
  smartAi: '#3949AB', smartAiContainer: '#E3E7FF', onSmartAiContainer: '#121A5C',
  uncertain: '#FFE08A',
}

const EXTRA_DARK: Scheme = {
  limits: '#FBBF24', limitsContainer: '#3D2B0A', onLimitsContainer: '#FFE6B0',
  bills: '#8AB4F8', billsContainer: '#0F2A4D', onBillsContainer: '#D6E4FF',
  budget: '#81C784', budgetContainer: '#12301A', onBudgetContainer: '#CDEFD0',
  urdu: '#CE93D8', urduContainer: '#2F1A3A', onUrduContainer: '#F3DDF8',
  shopping: '#F48FB1', shoppingContainer: '#3D1225', onShoppingContainer: '#FFD9E4',
  safe: '#81C784', watch: '#FFCA28', danger: '#FF8A65', crossed: '#EF9A9A',
  demo: '#FFCC80', demoContainer: '#3E2C1C', onDemoContainer: '#FFE0B2',
  smartAi: '#9FA8DA', smartAiContainer: '#1C2250', onSmartAiContainer: '#DDE1FF',
  uncertain: '#6B5200',
}

export const paletteSwatch = (p: Palette) => light(p).primary

const kebab = (k: string) => k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())

export function isDark(mode: ThemeMode): boolean {
  if (mode === 'DARK') return true
  if (mode === 'LIGHT') return false
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches
}

export function applyTheme(p: Prefs, lang: Lang): void {
  const darkMode = isDark(p.themeMode)
  const scheme = { ...(darkMode ? dark(p.palette) : light(p.palette)), ...(darkMode ? EXTRA_DARK : EXTRA_LIGHT) }
  const root = document.documentElement
  for (const [k, v] of Object.entries(scheme)) root.style.setProperty(`--${kebab(k)}`, v)
  root.style.setProperty('--scale', String(p.textSize === 'LARGER' ? 1.3 : p.textSize === 'LARGE' ? 1.15 : 1))
  root.style.colorScheme = darkMode ? 'dark' : 'light'
  root.lang = lang === 'ur' ? 'ur' : 'en'
  root.dir = lang === 'ur' ? 'rtl' : 'ltr'
  root.dataset.urduFont = p.urduFont === 'NASKH' ? 'naskh' : 'nastaliq'
  root.dataset.lang = lang
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', scheme.surface)
}
