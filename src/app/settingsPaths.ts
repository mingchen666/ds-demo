const sections = [
  'general',
  'personalization',
  'providers',
  'context',
  'memory',
  'search',
  'data',
  'about',
] as const

export type SettingsSection = (typeof sections)[number]

export const settingsPath = (section: SettingsSection | null) =>
  section === null ? '/settings' : '/settings/' + section

/** null 表示分类首页，undefined 表示应用的其他页面。 */
export const settingsSectionFromPath = (path: string): SettingsSection | null | undefined => {
  if (path === '/settings' || path === '/settings/') {
    return null
  }
  const match = /^\/settings\/([^/]+)\/?$/.exec(path)
  return match ? sections.find((section) => section === match[1]) : undefined
}
