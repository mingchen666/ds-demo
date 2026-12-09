import { create } from 'zustand'

type TitlePreview = { text: string; finishing: boolean }
type Playback = {
  target: string[]
  offset: number
  complete: boolean
  timer?: ReturnType<typeof setTimeout>
}

const playbacks = new Map<string, Playback>()
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : undefined

export const useSessionTitleMotion = create<Record<string, TitlePreview>>(() => ({}))

export const clearSessionTitleMotion = (id?: string) => {
  if (id === undefined) {
    for (const playback of playbacks.values()) {
      clearTimeout(playback.timer)
    }
    playbacks.clear()
    useSessionTitleMotion.setState({}, true)
  } else if (playbacks.has(id)) {
    clearTimeout(playbacks.get(id)?.timer)
    playbacks.delete(id)
    const previews = { ...useSessionTitleMotion.getState() }
    useSessionTitleMotion.setState(
      Object.fromEntries(Object.entries(previews).filter(([key]) => key !== id)),
      true
    )
  }
}

const tick = (id: string, playback: Playback) => {
  playback.timer = undefined
  const remaining = playback.target.length - playback.offset
  if (remaining > 0) {
    playback.offset += 1
  }
  const finishing = playback.complete && playback.offset >= playback.target.length
  useSessionTitleMotion.setState({
    [id]: { text: playback.target.slice(0, playback.offset).join(''), finishing },
  })
  if (finishing) {
    playback.timer = setTimeout(() => clearSessionTitleMotion(id), 240)
  } else if (playback.offset < playback.target.length) {
    const delay = Math.min(40, 800 / Math.max(1, remaining))
    playback.timer = setTimeout(() => tick(id, playback), delay)
  }
}

/** Streams and one-frame native titles share a paced reveal, without touching the saved title. */
export const showSessionTitleMotion = (id: string, text: string, complete = false) => {
  if (
    !text ||
    typeof document === 'undefined' ||
    document.visibilityState === 'hidden' ||
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ) {
    clearSessionTitleMotion(id)
    return
  }
  const playback = playbacks.get(id) ?? { target: [], offset: 0, complete: false }
  playbacks.set(id, playback)
  const target = segmenter
    ? Array.from(segmenter.segment(text), ({ segment }) => segment)
    : [...text]
  const commonLength = Math.min(playback.offset, target.length)
  let commonOffset = 0
  while (commonOffset < commonLength && playback.target[commonOffset] === target[commonOffset]) {
    commonOffset += 1
  }
  playback.offset = commonOffset
  playback.target = target
  playback.complete = complete
  if (playback.timer === undefined) {
    tick(id, playback)
  }
}
