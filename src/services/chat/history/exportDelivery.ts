import { Capacitor } from '@capacitor/core'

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

const shareHistoryArchive = async (name: string, blob: Blob): Promise<void> => {
  const [{ Directory, Filesystem }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ])
  const chunkSize = 3 * 256 * 1024
  let uri: string | undefined
  try {
    for (let offset = 0, first = true; first || offset < blob.size; offset += chunkSize) {
      const data = await blobToBase64(blob.slice(offset, Math.min(offset + chunkSize, blob.size)))
      if (first) {
        const file = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache })
        uri = file.uri
        first = false
      } else {
        await Filesystem.appendFile({ path: name, data, directory: Directory.Cache })
      }
    }
  } catch (error) {
    await Filesystem.deleteFile({ path: name, directory: Directory.Cache }).catch(() => {})
    throw error
  }
  if (!uri) {
    throw new Error('Unable to prepare history export for sharing')
  }

  try {
    await Share.share({
      title: name,
      files: [uri],
      dialogTitle: name,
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
    await shareHistoryArchive(name, blob)
    return
  }
  downloadInBrowser(name, blob)
}
