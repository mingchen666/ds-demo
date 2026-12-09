import { useSyncExternalStore } from 'react'
import {
  THEME_PRESET_ACCENTS,
  useSettings,
  type ThemePreference,
  type ThemePreset,
} from '../services/settings.js'

export type Theme = 'light' | 'dark'

const query = window.matchMedia('(prefers-color-scheme: dark)')

const subscribeOsTheme = (listener: () => void) => {
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

const getOsTheme = (): Theme => (query.matches ? 'dark' : 'light')

const resolveTheme = (preference: ThemePreference, osTheme: Theme): Theme =>
  preference === 'system' ? osTheme : preference

/** 当前实际生效的深浅色：手动选择优先，「跟随系统」时取系统设置 */
export const useTheme = (): Theme => {
  const preference = useSettings((state) => state.themePreference)
  const osTheme = useSyncExternalStore(subscribeOsTheme, getOsTheme)
  return resolveTheme(preference, osTheme)
}

const syncPageBackground = () => {
  const backgroundColor = getComputedStyle(document.body).backgroundColor
  document.documentElement.style.backgroundColor = backgroundColor
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', backgroundColor)
}

/** 同步页面主题、根画布背景和支持 theme-color 的浏览器栏。 */
const applyTheme = (theme: Theme) => {
  const body = document.body
  // 主题切换帧禁用过渡，使页面颜色同步更新
  body.classList.add('change-theme')
  body.classList.toggle('dark', theme === 'dark')
  body.classList.toggle('light', theme === 'light')
  if (theme === 'dark') {
    body.setAttribute('data-ds-dark-theme', 'dark')
  } else {
    body.removeAttribute('data-ds-dark-theme')
  }
  document.documentElement.style.colorScheme = theme
  // 首次背景色同步在样式表加载完成后执行，适配 WebKit 的 defer 脚本执行顺序。
  if (document.readyState === 'complete') {
    syncPageBackground()
  }
  setTimeout(() => {
    body.classList.remove('change-theme')
  }, 0)
}

let appliedTheme: Theme | null = null

const syncTheme = () => {
  const settings = useSettings.getState()
  const theme = resolveTheme(settings.themePreference, getOsTheme())
  const nextAccent = settings.themeAccentColor ?? accentForPreset(settings.themePreset)
  if (theme !== appliedTheme) {
    appliedTheme = theme
    applyTheme(theme)
  }
  applyPersonalization(settings.themePreset, settings.themeAccentColor, nextAccent, theme)
}

const accentForPreset = (preset: ThemePreset) => THEME_PRESET_ACCENTS[preset]

type RGB = readonly [number, number, number]

const parseColor = (value: string): RGB => {
  const color = value.slice(1)
  return [0, 2, 4].map((index) =>
    Number.parseInt(color.slice(index, index + 2), 16)
  ) as unknown as RGB
}

const toHex = ([red, green, blue]: RGB) =>
  `#${[red, green, blue].map((value) => value.toString(16).padStart(2, '0')).join('')}`

const mixColor = (foreground: RGB, background: RGB, amount: number): RGB =>
  foreground.map((value, index) =>
    Math.round(value * (1 - amount) + background[index] * amount)
  ) as unknown as RGB

const luminance = (color: RGB) => {
  const linear = color.map((value) => {
    const channel = value / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

const contrastRatio = (first: RGB, second: RGB) => {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

/** Keep accent text legible in either appearance, even for very light custom colors. */
const accessibleTextAccent = (accent: RGB, dark: boolean) => {
  const background: RGB = dark ? [21, 21, 23] : [255, 255, 255]
  const target: RGB = dark ? [255, 255, 255] : [0, 0, 0]
  if (contrastRatio(accent, background) >= 4.5) {
    return accent
  }

  for (let amount = 0.02; amount <= 1; amount += 0.02) {
    const adjusted = mixColor(accent, target, amount)
    if (contrastRatio(adjusted, background) >= 4.5) {
      return adjusted
    }
  }
  return target
}

const buttonForeground = (accent: RGB) => {
  const white: RGB = [255, 255, 255]
  const black: RGB = [0, 0, 0]
  return contrastRatio(accent, white) >= contrastRatio(accent, black) ? white : black
}

const setBodyColor = (property: string, value: RGB) =>
  document.body.style.setProperty(property, toHex(value))

const personalColorProperties = [
  '--personal-accent',
  '--personal-accent-text',
  '--personal-accent-contrast',
  '--personal-accent-hover',
  '--personal-accent-soft',
  '--personal-accent-soft-hover',
  '--personal-accent-border',
  '--personal-accent-50',
  '--personal-accent-100',
  '--personal-accent-200',
  '--personal-accent-300',
  '--personal-accent-400',
  '--personal-accent-450',
  '--personal-accent-500',
  '--personal-accent-600',
  '--personal-accent-800',
  '--personal-accent-900',
] as const

let appliedPersonalization = ''

const applyPersonalization = (
  preset: ThemePreset,
  customAccent: string | null,
  accent: string,
  appearance: Theme
) => {
  const configKey = [preset, customAccent ?? '', appearance].join('|')
  if (configKey === appliedPersonalization) {
    return
  }
  appliedPersonalization = configKey

  const body = document.body
  body.classList.add('change-theme')
  body.dataset.themePreset = preset
  body.toggleAttribute('data-theme-accent-enabled', customAccent !== null || preset !== 'deepseek')
  const isDark = appearance === 'dark'
  if (preset === 'deepseek' && customAccent === null) {
    for (const property of personalColorProperties) {
      body.style.removeProperty(property)
    }
    if (document.readyState === 'complete') {
      syncPageBackground()
    }
    setTimeout(() => {
      body.classList.remove('change-theme')
    }, 0)
    return
  }

  const primary = parseColor(accent)
  const safeText = accessibleTextAccent(primary, isDark)
  const contrast = buttonForeground(primary)
  const black: RGB = [0, 0, 0]
  const white: RGB = [255, 255, 255]

  setBodyColor('--personal-accent', primary)
  setBodyColor('--personal-accent-text', safeText)
  setBodyColor('--personal-accent-contrast', contrast)
  setBodyColor('--personal-accent-hover', mixColor(primary, isDark ? white : black, 0.1))
  setBodyColor(
    '--personal-accent-soft',
    mixColor(primary, isDark ? black : white, isDark ? 0.8 : 0.92)
  )
  setBodyColor(
    '--personal-accent-soft-hover',
    mixColor(primary, isDark ? black : white, isDark ? 0.68 : 0.85)
  )
  setBodyColor(
    '--personal-accent-border',
    mixColor(primary, isDark ? white : black, isDark ? 0.3 : 0.32)
  )

  const darkScale = isDark
  setBodyColor(
    '--personal-accent-50',
    mixColor(primary, darkScale ? black : white, darkScale ? 0.85 : 0.94)
  )
  setBodyColor(
    '--personal-accent-100',
    mixColor(primary, darkScale ? black : white, darkScale ? 0.72 : 0.88)
  )
  setBodyColor(
    '--personal-accent-200',
    mixColor(primary, darkScale ? black : white, darkScale ? 0.5 : 0.76)
  )
  setBodyColor(
    '--personal-accent-300',
    mixColor(primary, darkScale ? white : black, darkScale ? 0.25 : 0.25)
  )
  setBodyColor('--personal-accent-400', safeText)
  setBodyColor('--personal-accent-450', mixColor(primary, isDark ? white : black, 0.1))
  setBodyColor('--personal-accent-500', primary)
  setBodyColor('--personal-accent-600', mixColor(primary, isDark ? white : black, 0.18))
  setBodyColor('--personal-accent-800', mixColor(primary, isDark ? white : black, 0.4))
  setBodyColor('--personal-accent-900', mixColor(primary, isDark ? white : black, 0.58))
  if (document.readyState === 'complete') {
    syncPageBackground()
  }
  setTimeout(() => {
    body.classList.remove('change-theme')
  }, 0)
}

/** 首屏渲染前同步应用一次，之后随主题设置与系统深浅色变化更新 */
export const setupTheme = () => {
  syncTheme()
  if (document.readyState !== 'complete') {
    window.addEventListener('load', syncPageBackground, { once: true })
  }
  query.addEventListener('change', syncTheme)
  useSettings.subscribe(syncTheme)
}
