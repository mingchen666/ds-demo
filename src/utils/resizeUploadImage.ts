export const MAX_UPLOAD_IMAGE_EDGE = 4096

const readUploadImage = async (blob: Blob) => {
  const image = new Image()
  const url = URL.createObjectURL(blob)
  try {
    image.src = url
    await image.decode()
    return { image, longestEdge: Math.max(image.naturalWidth, image.naturalHeight) }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export const isUploadImageOversized = async (blob: Blob): Promise<boolean> =>
  (await readUploadImage(blob)).longestEdge > MAX_UPLOAD_IMAGE_EDGE

export const resizeUploadImage = async (file: File, signal?: AbortSignal): Promise<File> => {
  signal?.throwIfAborted()
  const { image, longestEdge } = await readUploadImage(file)
  signal?.throwIfAborted()
  if (longestEdge <= MAX_UPLOAD_IMAGE_EDGE) {
    return file
  }

  const scale = MAX_UPLOAD_IMAGE_EDGE / longestEdge
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  try {
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('Cannot resize image')
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const type = file.type === 'image/jpeg' || file.type === 'image/webp' ? file.type : 'image/png'
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error('Cannot encode image'))),
        type,
        1
      )
    })
    signal?.throwIfAborted()
    const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type.slice('image/'.length)
    const baseName = file.name.replace(/\.[^.]*$/, '')
    const name = `${baseName}.${extension}`
    return new File([blob], name, { type: blob.type, lastModified: file.lastModified })
  } finally {
    canvas.width = canvas.height = 0
  }
}
