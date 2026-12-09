import { useTranslate } from '../../i18n/index.js'
import buttonStyles from '../base/Button.module.css'
import { IconRightUpOutline14 } from '../base/icons.js'
import clsx from 'clsx'
import styles from './AboutPanel.module.css'

const XIAOHONGSHU_PROFILE_URL = 'https://xhslink.cn/o/4KV3y3ot3zR'

/** 构建从 package.json 写入版本号，关于页与实际分发产物保持一致。 */
export const AboutPanel = () => {
  const t = useTranslate()
  const version = document.querySelector<HTMLMetaElement>(
    'meta[name="application-version"]'
  )?.content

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
