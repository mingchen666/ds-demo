import { useState } from 'react'
import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { checkForUpdate as checkAppForUpdate, type AppUpdateManifest } from '../../services/appUpdate.js'
import buttonStyles from '../base/Button.module.css'
import { IconRightUpOutline14 } from '../base/icons.js'
import styles from './AboutPanel.module.css'

const XIAOHONGSHU_PROFILE_URL = 'https://xhslink.cn/o/4KV3y3ot3zR'

type UpdateState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'current' }
  | { status: 'available'; manifest: AppUpdateManifest }
  | { status: 'error' }

/** The displayed version and version code are injected from the shipped Android build. */
export const AboutPanel = () => {
  const t = useTranslate()
  const version = document.querySelector<HTMLMetaElement>(
    'meta[name="application-version"]'
  )?.content
  const [updateState, setUpdateState] = useState<UpdateState>({ status: 'idle' })

  const checkForUpdate = async () => {
    setUpdateState({ status: 'checking' })

    try {
      const manifest = await checkAppForUpdate()
      if (!manifest) {
        setUpdateState({ status: 'current' })
        return
      }
      setUpdateState({ status: 'available', manifest })
    } catch {
      setUpdateState({ status: 'error' })
    }
  }

  return (
    <div className={styles.panel}>
      <header className={styles.header}>
        <div>
          <h2 className={styles.name}>{t('appName')}</h2>
          <p className={styles.tagline}>{t('aboutTagline')}</p>
        </div>
        {version ? (
          <span className={styles.version} aria-label={t('aboutVersion', { version })}>
            v{version}
          </span>
        ) : null}
      </header>
      <div className={styles.summary}>
        <p>{t('aboutProjectDescription')}</p>
        <p>{t('aboutDataSummary')}</p>
      </div>
      {__UPDATE_JSON_URL__ ? (
        <section className={styles.update} aria-label={t('aboutUpdatesTitle')}>
          <div className={styles.updateHeading}>
            <div>
              <h3 className={styles.updateTitle}>{t('aboutUpdatesTitle')}</h3>
              <p className={styles.updateVersion}>
                {t('aboutCurrentVersion', {
                  version: version ?? '—',
                  versionCode: __ANDROID_VERSION_CODE__,
                })}
              </p>
            </div>
            <button
              className={clsx(buttonStyles.button, buttonStyles.m, styles.updateButton)}
              type="button"
              disabled={updateState.status === 'checking'}
              onClick={() => void checkForUpdate()}
            >
              {t(updateState.status === 'checking' ? 'aboutUpdateChecking' : 'aboutCheckUpdate')}
            </button>
          </div>
          <div className={styles.updateResult} aria-live="polite">
            {updateState.status === 'current' ? <p>{t('aboutAlreadyUpToDate')}</p> : null}
            {updateState.status === 'error' ? <p>{t('aboutUpdateCheckFailed')}</p> : null}
            {updateState.status === 'available' ? (
              <div className={styles.updateDetails}>
                <p>{t('aboutUpdateAvailable', { version: updateState.manifest.versionName })}</p>
                {updateState.manifest.changelog.length > 0 ? (
                  <ul>
                    {updateState.manifest.changelog.map((entry) => (
                      <li key={entry}>{entry}</li>
                    ))}
                  </ul>
                ) : null}
                {updateState.manifest.download.shareUrl ? (
                  <>
                    <a
                      className={clsx(buttonStyles.button, buttonStyles.primary, buttonStyles.m)}
                      href={updateState.manifest.download.shareUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      {t('aboutDownloadUpdate')}
                    </a>
                    {updateState.manifest.download.extractionCode ? (
                      <p>
                        {t('aboutExtractionCode', {
                          code: updateState.manifest.download.extractionCode,
                        })}
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p>{t('aboutUpdateDownloadUnavailable')}</p>
                )}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}
      <section className={styles.contact} aria-label={t('aboutContactTitle')}>
        <p>{t('aboutContactDescription')}</p>
        <a
          className={clsx(
            buttonStyles.button,
            buttonStyles.primary,
            buttonStyles.m,
            styles.contactButton
          )}
          href={XIAOHONGSHU_PROFILE_URL}
          target="_blank"
          rel="noreferrer noopener"
        >
          <IconRightUpOutline14 />
          {t('aboutXiaohongshuLink')}
        </a>
      </section>
    </div>
  )
}
