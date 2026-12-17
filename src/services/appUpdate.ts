export type AppUpdateManifest = {
  schemaVersion: number
  platform: string
  appId: string
  versionName: string
  versionCode: number
  changelog: string[]
  download: {
    shareUrl: string | null
    extractionCode: string | null
  }
}

const isAppUpdateManifest = (value: unknown): value is AppUpdateManifest => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }

  const manifest = value as Partial<AppUpdateManifest>
  const download = manifest.download
  return (
    manifest.schemaVersion === 1 &&
    manifest.platform === 'android' &&
    manifest.appId === __ANDROID_APP_ID__ &&
    typeof manifest.versionName === 'string' &&
    manifest.versionName.trim().length > 0 &&
    typeof manifest.versionCode === 'number' &&
    Number.isSafeInteger(manifest.versionCode) &&
    manifest.versionCode > 0 &&
    Array.isArray(manifest.changelog) &&
    manifest.changelog.every((entry) => typeof entry === 'string' && entry.trim().length > 0) &&
    download !== null &&
    typeof download === 'object' &&
    (download.shareUrl === null ||
      (typeof download.shareUrl === 'string' && download.shareUrl.trim().length > 0)) &&
    (download.extractionCode === null || typeof download.extractionCode === 'string')
  )
}

/** Returns a newer Android release, or null when the installed build is current. */
export const checkForUpdate = async (): Promise<AppUpdateManifest | null> => {
  const url = new URL(__UPDATE_JSON_URL__)
  if (url.protocol !== 'https:') {
    throw new Error('The update metadata URL must use HTTPS.')
  }

  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 15_000)

  try {
    const response = await fetch(url, {
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal,
    })
    if (!response.ok) {
      throw new Error('Update check failed.')
    }

    const value: unknown = await response.json()
    if (!isAppUpdateManifest(value)) {
      throw new Error('Update metadata is invalid.')
    }

    if (value.versionCode <= __ANDROID_VERSION_CODE__) {
      return null
    }

    if (value.download.shareUrl !== null) {
      const downloadUrl = new URL(value.download.shareUrl)
      if (downloadUrl.protocol !== 'https:') {
        throw new Error('The update URL must use HTTPS.')
      }
    }

    return value
  } finally {
    window.clearTimeout(timeout)
  }
}
