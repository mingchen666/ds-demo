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

export type PublishedAppUpdate = Omit<AppUpdateManifest, 'download'> & {
  download: Omit<AppUpdateManifest['download'], 'shareUrl'> & { shareUrl: string }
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

/** Returns a downloadable Android update, or null when the installed app is current or a release is pending. */
export const checkForUpdate = async (): Promise<PublishedAppUpdate | null> => {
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

    const shareUrl = value.download.shareUrl
    if (shareUrl === null) {
      return null
    }

    const downloadUrl = new URL(shareUrl)
    if (downloadUrl.protocol !== 'https:') {
      throw new Error('The update URL must use HTTPS.')
    }

    return { ...value, download: { ...value.download, shareUrl } }
  } finally {
    window.clearTimeout(timeout)
  }
}
