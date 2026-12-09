import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL) {
      const candidate = new URL(specifier.slice(0, -3) + '.ts', context.parentURL)
      if (existsSync(fileURLToPath(candidate))) return { url: candidate.href, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

const values = new Map([['chat-demo:theme-preference', 'dark']])
globalThis.localStorage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: (key) => values.delete(key),
}

const classes = new Set()
const attributes = new Set()
const style = new Map()
const listeners = new Map()
globalThis.document = {
  readyState: 'loading',
  body: {
    classList: {
      add: (...names) => names.forEach((name) => classes.add(name)),
      toggle: (name, enabled) => (enabled ? classes.add(name) : classes.delete(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
    },
    dataset: {},
    style: {
      setProperty: (name, value) => style.set(name, value),
      removeProperty: (name) => style.delete(name),
    },
    setAttribute: (name) => attributes.add(name),
    removeAttribute: (name) => attributes.delete(name),
    toggleAttribute: (name, enabled) => (enabled ? attributes.add(name) : attributes.delete(name)),
  },
  documentElement: { style: {} },
  querySelector: () => null,
}

let systemIsDark = false
const mediaQuery = {
  get matches() {
    return systemIsDark
  },
  addEventListener: (name, listener) => listeners.set(`media:${name}`, listener),
  removeEventListener: () => {},
}
globalThis.window = {
  matchMedia: () => mediaQuery,
  addEventListener: (name, listener) => listeners.set(`window:${name}`, listener),
}

const {
  useSettings,
  setThemeAccentColor,
  setThemePreference,
  setThemePreset,
  THEME_PRESET_ACCENTS,
} = await import('../src/services/settings.ts')
const { setupTheme } = await import('../src/app/theme.ts')

const color = (value) =>
  [1, 3, 5].map((index) => Number.parseInt(value.slice(index, index + 2), 16) / 255)
const luminance = (value) =>
  color(value)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index], 0)
const contrast = (foreground, background) => {
  const values = [luminance(foreground), luminance(background)].sort((left, right) => right - left)
  return (values[0] + 0.05) / (values[1] + 0.05)
}

test('legacy appearance is kept and new themes start with their recommended accent', () => {
  assert.equal(useSettings.getState().themePreference, 'dark')
  assert.equal(useSettings.getState().themePreset, 'deepseek')
  assert.equal(useSettings.getState().themeAccentColor, null)

  setupTheme()
  assert.equal(attributes.has('data-theme-accent-enabled'), false)

  setThemeAccentColor('#d94678')
  assert.equal(values.get('chat-demo:theme-accent-color'), '#d94678')
  setThemePreset('forest')
  assert.equal(useSettings.getState().themeAccentColor, null)
  assert.equal(values.has('chat-demo:theme-accent-color'), false)
  assert.equal(document.body.dataset.themePreset, 'forest')
  assert.equal(attributes.has('data-theme-accent-enabled'), true)
  assert.equal(style.get('--personal-accent-500'), '#33865f')

  assert.equal(Object.keys(THEME_PRESET_ACCENTS).length, 6)
  for (const [themePreset, accent] of Object.entries(THEME_PRESET_ACCENTS)) {
    setThemePreset(themePreset)
    assert.equal(useSettings.getState().themePreset, themePreset)
    assert.equal(values.get('chat-demo:theme-preset'), themePreset)
    if (themePreset === 'deepseek') {
      assert.equal(attributes.has('data-theme-accent-enabled'), false)
      assert.equal(style.has('--personal-accent-500'), false)
    } else {
      assert.equal(style.get('--personal-accent-500'), accent)
    }
  }
})

test('custom accent preserves readable link text in light and dark appearance', () => {
  setThemePreset('deepseek')
  setThemePreference('light')
  setThemeAccentColor('#eeeeee')

  const lightText = style.get('--personal-accent-text')
  assert.notEqual(lightText, '#eeeeee')
  assert.ok(contrast(lightText, '#ffffff') >= 4.5)

  setThemePreference('dark')
  const darkText = style.get('--personal-accent-text')
  assert.ok(contrast(darkText, '#151517') >= 4.5)
  assert.equal(style.get('--personal-accent-contrast'), '#000000')
})
