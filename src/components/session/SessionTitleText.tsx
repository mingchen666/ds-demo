import { useSessionTitleMotion } from '../../services/chat/sessionTitleMotion.js'
import styles from './SessionTitleText.module.css'

export const SessionTitleText = ({ id, title }: { id: string; title: string }) => {
  const preview = useSessionTitleMotion((state) =>
    Object.hasOwn(state, id) ? state[id] : undefined
  )
  if (!preview) {
    return title
  }

  return (
    <>
      <span className={styles.full}>{title}</span>
      <span className={styles.typing} data-finishing={preview.finishing} aria-hidden="true">
        {preview.text}
      </span>
    </>
  )
}
