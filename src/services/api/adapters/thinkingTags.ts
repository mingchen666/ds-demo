export type ReplyFragment = { type: 'text' | 'thinking'; text: string }

const tags = [
  ['<think>', '</think>'],
  ['<thinking>', '</thinking>'],
  ['<mm:think>', '</mm:think>'],
] as const
const openingTags = tags.map(([opening]) => opening)

/** Buffer only a possible delimiter suffix, so the enclosed text streams immediately. */
export const createThinkingTagParser = () => {
  let pending = ''
  let closing: string | undefined
  return (fragment: string, final = false): ReplyFragment[] => {
    let text = pending + fragment
    pending = ''
    const parts: ReplyFragment[] = []
    const emit = (value: string) => {
      if (value) {
        parts.push({ type: closing ? 'thinking' : 'text', text: value })
      }
    }
    while (text) {
      const markers = closing ? [closing] : openingTags
      let match: { index: number; marker: string } | undefined
      for (const marker of markers) {
        const index = text.indexOf(marker)
        if (index !== -1 && (!match || index < match.index)) {
          match = { index, marker }
        }
      }
      if (match) {
        emit(text.slice(0, match.index))
        text = text.slice(match.index + match.marker.length)
        closing = closing ? undefined : tags.find(([opening]) => opening === match.marker)?.[1]
        continue
      }
      if (!final) {
        let length = 0
        for (const marker of markers) {
          for (let n = Math.min(text.length, marker.length - 1); n > length; n--) {
            if (text.endsWith(marker.slice(0, n))) {
              length = n
              break
            }
          }
        }
        if (length) {
          pending = text.slice(-length)
          text = text.slice(0, -length)
        }
      }
      emit(text)
      break
    }
    return parts
  }
}
