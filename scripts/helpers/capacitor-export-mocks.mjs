export const Directory = { Cache: 'CACHE' }
export const writtenChunks = []
let fileBytes = new Uint8Array()

export const Filesystem = {
  async writeFile({ data }) {
    const bytes = Buffer.from(data, 'base64')
    writtenChunks.push(bytes.length)
    fileBytes = bytes
    return { uri: 'file:///cache/archive.zip' }
  },
  async appendFile({ data }) {
    const bytes = Buffer.from(data, 'base64')
    writtenChunks.push(bytes.length)
    fileBytes = Buffer.concat([fileBytes, bytes])
  },
  async deleteFile() {
    fileBytes = new Uint8Array()
  },
  getFileBytes: () => fileBytes,
}

export const shareCalls = []
export const Share = {
  async share(options) {
    shareCalls.push(options)
  },
}

export const Capacitor = {
  isNativePlatform: () => true,
  getPlatform: () => 'android',
}
