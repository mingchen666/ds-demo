import clsx from 'clsx'
import type { CSSProperties, ReactNode } from 'react'
import { IconDarkOutline16, IconFollowsystemOutline16, IconLightOutline16 } from '../base/icons.js'
import { Select } from '../base/Select.js'
import {
  setThemeAccentColor,
  setThemePreference,
  setThemePreset,
  THEME_ACCENT_OPTIONS,
  THEME_PRESET_ACCENTS,
  useSettings,
  type ThemePreset,
  type ThemePreference,
} from '../../services/settings.js'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import styles from './Settings.module.css'

const appearances: { value: ThemePreference; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'light',
    label: 'personalizationAppearanceLight',
    icon: <IconLightOutline16 />,
  },
  {
    value: 'dark',
    label: 'personalizationAppearanceDark',
    icon: <IconDarkOutline16 />,
  },
  {
    value: 'system',
    label: 'personalizationAppearanceSystem',
    icon: <IconFollowsystemOutline16 />,
  },
]

const presets: {
  value: ThemePreset
  label: TranslationKey
  description: TranslationKey
  swatches: string[]
}[] = [
  {
    value: 'deepseek',
    label: 'personalizationPresetDeepseek',
    description: 'personalizationPresetDeepseekDescription',
    swatches: ['#f8faff', '#3964fe', '#e5edff'],
  },
  {
    value: 'graphite',
    label: 'personalizationPresetGraphite',
    description: 'personalizationPresetGraphiteDescription',
    swatches: ['#f5f6f8', '#596575', '#e9edf2'],
  },
  {
    value: 'forest',
    label: 'personalizationPresetForest',
    description: 'personalizationPresetForestDescription',
    swatches: ['#f4f8f5', '#33865f', '#e6f2e9'],
  },
  {
    value: 'lavender',
    label: 'personalizationPresetLavender',
    description: 'personalizationPresetLavenderDescription',
    swatches: ['#f6f5fa', '#8b5cf6', '#eeeafe'],
  },
  {
    value: 'amber',
    label: 'personalizationPresetAmber',
    description: 'personalizationPresetAmberDescription',
    swatches: ['#fbf7ef', '#d97728', '#f5ead8'],
  },
  {
    value: 'rose',
    label: 'personalizationPresetRose',
    description: 'personalizationPresetRoseDescription',
    swatches: ['#fbf4f5', '#d94678', '#f6e7eb'],
  },
]

export const PersonalizationPanel = () => {
  const t = useTranslate()
  const appearance = useSettings((state) => state.themePreference)
  const preset = useSettings((state) => state.themePreset)
  const accentColor = useSettings((state) => state.themeAccentColor)
  const recommendedColor = THEME_PRESET_ACCENTS[preset]
  const selectedColor = accentColor ?? recommendedColor
  const currentPreset = presets.find((option) => option.value === preset) ?? presets[0]
  const presetOptions = presets.map((option) => ({ value: option.value, label: t(option.label) }))

  return (
    <div className={styles.personalization}>
      <section
        className={styles.personalizationSection}
        aria-labelledby="personalization-appearance"
      >
        <h2 id="personalization-appearance" className={styles.personalizationHeading}>
          {t('personalizationAppearanceHeading')}
        </h2>
        <div
          role="radiogroup"
          aria-label={t('personalizationAppearanceHeading')}
          className={styles.themeOptions}
        >
          {appearances.map((option) => (
            <button
              key={option.value}
              className={clsx(
                styles.themeOption,
                appearance === option.value && styles.themeOptionSelected
              )}
              type="button"
              role="radio"
              aria-checked={appearance === option.value}
              onClick={() => setThemePreference(option.value)}
            >
              {option.icon}
              {t(option.label)}
            </button>
          ))}
        </div>
      </section>

      <section className={styles.personalizationSection} aria-labelledby="personalization-preset">
        <div className={styles.themePresetHeader}>
          <h2 id="personalization-preset" className={styles.personalizationHeading}>
            {t('personalizationPresetHeading')}
          </h2>
          <div className={styles.themePresetControl}>
            <span className={styles.presetSwatches} aria-hidden="true">
              {currentPreset.swatches.map((color) => (
                <span
                  key={color}
                  className={styles.presetSwatch}
                  style={{ '--swatch-color': color } as CSSProperties}
                />
              ))}
            </span>
            <Select
              className={styles.themeSelect}
              value={preset}
              options={presetOptions}
              ariaLabel={t('personalizationPresetHeading')}
              onChange={setThemePreset}
            />
          </div>
        </div>
        <p className={styles.themePresetSummary}>{t(currentPreset.description)}</p>
      </section>

      <section className={styles.personalizationSection} aria-labelledby="personalization-accent">
        <div className={styles.accentHeadingRow}>
          <h2 id="personalization-accent" className={styles.personalizationHeading}>
            {t('personalizationAccentHeading')}
          </h2>
          <button
            className={styles.resetAccent}
            type="button"
            onClick={() => setThemeAccentColor(null)}
          >
            {t('personalizationResetAccent')}
          </button>
        </div>
        <div
          className={styles.accentOptions}
          role="radiogroup"
          aria-label={t('personalizationAccentHeading')}
        >
          {THEME_ACCENT_OPTIONS.map((color) => (
            <button
              key={color}
              type="button"
              role="radio"
              aria-label={color}
              aria-checked={selectedColor.toLowerCase() === color}
              className={clsx(
                styles.accentSwatch,
                selectedColor.toLowerCase() === color && styles.accentSwatchSelected
              )}
              style={{ '--swatch-color': color } as CSSProperties}
              onClick={() => setThemeAccentColor(color)}
            />
          ))}
          <label className={styles.customAccent}>
            <span>{t('personalizationCustomAccent')}</span>
            <input
              aria-label={t('personalizationCustomAccent')}
              type="color"
              value={selectedColor}
              onChange={(event) => setThemeAccentColor(event.target.value)}
            />
          </label>
        </div>
        <p className={styles.personalizationHint}>{t('personalizationAccentHint')}</p>
      </section>
    </div>
  )
}
