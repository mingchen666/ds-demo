import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import type { PublishedAppUpdate } from '../../services/appUpdate.js'
import { Button } from '../base/Button.js'
import buttonStyles from '../base/Button.module.css'
import { Modal } from '../base/Modal.js'
import styles from './UpdatePromptDialog.module.css'

export const UpdatePromptDialog = ({
  manifest,
  onDismiss,
}: {
  manifest: PublishedAppUpdate
  onDismiss: () => void
}) => {
  const t = useTranslate()
  const shareUrl = manifest.download.shareUrl

  return (
    <Modal
      title={t('aboutUpdatesTitle')}
      closable
      className={styles.dialog}
      onClose={onDismiss}
      footer={
        <>
          <Button variant="outlined" size="m" onClick={onDismiss}>
            {t('aboutUpdateLater')}
          </Button>
          <a
            className={clsx(
              buttonStyles.button,
              buttonStyles.primary,
              buttonStyles.m,
              styles.downloadButton
            )}
            href={shareUrl}
            target="_blank"
            rel="noreferrer noopener"
            onClick={onDismiss}
          >
            {t('aboutDownloadUpdate')}
          </a>
        </>
      }
    >
      <div className={styles.details}>
        <p className={styles.available}>
          {t('aboutUpdateAvailable', { version: manifest.versionName })}
        </p>
        {manifest.changelog.length > 0 ? (
          <ul className={styles.changelog}>
            {manifest.changelog.map((entry) => (
              <li key={entry}>{entry}</li>
            ))}
          </ul>
        ) : null}
        {manifest.download.extractionCode ? (
          <p className={styles.extractionCode}>
            {t('aboutExtractionCode', { code: manifest.download.extractionCode })}
          </p>
        ) : null}
      </div>
    </Modal>
  )
}
