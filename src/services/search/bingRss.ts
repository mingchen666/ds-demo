import type { ExternalSearchResult } from './webSearch.js'

const XML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

const decodeXmlText = (value: string) => {
  const text = value.trim()
  if (text.startsWith('<![CDATA[') && text.endsWith(']]>')) {
    return text.slice(9, -3).trim()
  }
  return text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, name: string) => {
    if (!name.startsWith('#')) {
      return XML_ENTITIES[name] ?? entity
    }
    const hexadecimal = name[1]?.toLowerCase() === 'x'
    const point = Number.parseInt(name.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10)
    return point > 0 && point <= 0x10ffff && (point < 0xd800 || point > 0xdfff)
      ? String.fromCodePoint(point)
      : '\uFFFD'
  })
}

const readTag = (item: string, tag: 'title' | 'link' | 'description') =>
  decodeXmlText(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i').exec(item)?.[1] ?? '')

export const readBingRss = (xml: string): ExternalSearchResult[] | null => {
  if (!/<rss(?:\s[^>]*)?>[\s\S]*<channel(?:\s[^>]*)?>[\s\S]*<\/channel>\s*<\/rss>/i.test(xml)) {
    return null
  }
  return [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].flatMap((match) => {
    const item = match[1] ?? ''
    const title = readTag(item, 'title')
    const url = readTag(item, 'link')
    try {
      if (!title || !['http:', 'https:'].includes(new URL(url).protocol)) {
        return []
      }
    } catch {
      return []
    }
    return [{ title, url, snippet: readTag(item, 'description').slice(0, 1800) }]
  })
}
