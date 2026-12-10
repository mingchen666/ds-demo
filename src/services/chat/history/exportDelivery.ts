import { Capacitor } from '@capacitor/core'

const NATIVE_EXPORT_FILE = 'deepseek_history_export.zip'

const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Unable to read history export'))
        return
      }
      const separator = reader.result.indexOf(',')
      if (separator < 0) {
        reject(new Error('Unable to encode history export'))
        return
      }
      resolve(reader.result.slice(separator + 1))
    }
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read history export'))
    reader.readAsDataURL(blob)
  })

const shareHistoryArchive = async (blob: Blob, title: string): Promise<void> => {
  const [{ Directory, Filesystem }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ])
  const { uri } = await Filesystem.writeFile({
    path: NATIVE_EXPORT_FILE,
    data: await blobToBase64(blob),
    directory: Directory.Cache,
  })

  try {
    await Share.share({
      title,
      files: [uri],
      dialogTitle: title,
    })
  } catch (error) {
    // Android's share plugin rejects when the user dismisses the chooser with Back.
    if (error instanceof Error && /share (?:cancelled|canceled)/i.test(error.message)) {
      return
    }
    throw error
  }
}

const downloadInBrowser = (name: string, blob: Blob): void => {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Deliver an exported archive using Android's native share sheet or the browser download flow. */
export const deliverHistoryArchive = async (name: string, blob: Blob): Promise<void> => {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    await shareHistoryArchive(blob, name)
    return
  }
  downloadInBrowser(name, blob)
}
