export const normalizeWebUrl = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || value.length > 8192) {
    return undefined
  }
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase().replace(/\.$/, '')
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      !host.includes('.') ||
      /(?:^|\.)(localhost|local|internal|invalid|test)$/.test(host)
    ) {
      return undefined
    }
    if (host.startsWith('[')) {
      return undefined
    }
    if (/^\d+(?:\.\d+){3}$/.test(host)) {
      const [first, second] = host.split('.').map(Number)
      if (
        first === 0 ||
        first === 10 ||
        first === 127 ||
        first >= 224 ||
        (first === 169 && second === 254) ||
        (first === 172 && second >= 16 && second <= 31) ||
        (first === 192 && (second === 168 || second === 0)) ||
        (first === 100 && second >= 64 && second <= 127) ||
        (first === 198 && (second === 18 || second === 19))
      ) {
        return undefined
      }
    }
    url.hash = ''
    return url.href
  } catch {
    return undefined
  }
}
