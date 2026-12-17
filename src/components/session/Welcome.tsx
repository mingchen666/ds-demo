import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import GuideIcon from '../../assets/icons/guide.svg'
import MigrateIcon from '../../assets/icons/migrate.svg'
import DeepseekIcon from '../../assets/icons/deepseek.svg'
import { ChatInput } from '../chatInput/ChatInput.js'
import { openHelp } from '../help/helpCenterState.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './Welcome.module.css'

/** 新对话：问候语 + 输入框。桌面端居中；移动端输入框吸底 */
export const Welcome = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  return (
    <div className={styles.container}>
      {isMobile ? <MobileHeader /> : null}
      <div className={styles.welcome}>
        <div className={styles.intro}>
          {isMobile ? (
            <div className={styles.mobileGreeting}>
              <DeepseekIcon aria-hidden="true" focusable="false" />
              <span>{t('welcomeMobileBrandMessage')}</span>
            </div>
          ) : (
            <div className={styles.greeting}>{t('welcomeMessageChat250808')}</div>
          )}
          <div className={styles.quickActions}>
            <button type="button" className={styles.quickAction} onClick={() => openHelp('start')}>
              <span className={styles.quickActionIcon} aria-hidden="true">
                <GuideIcon />
              </span>
              <span className={styles.quickActionText}>
                <span className={styles.quickActionTitle}>{t('welcomeGuide')}</span>
                <span className={styles.quickActionDescription}>
                  {t('welcomeGuideDescription')}
                </span>
              </span>
            </button>
            <span className={styles.quickActionDivider} aria-hidden="true" />
            <button type="button" className={styles.quickAction} onClick={() => openHelp('export')}>
              <span className={styles.quickActionIcon} aria-hidden="true">
                <MigrateIcon />
              </span>
              <span className={styles.quickActionText}>
                <span className={styles.quickActionTitle}>{t('welcomeMigrate')}</span>
                <span className={styles.quickActionDescription}>
                  {t('welcomeMigrateDescription')}
                </span>
              </span>
            </button>
          </div>
        </div>
        <ChatInput sessionId={null} />
        {isMobile ? <div className={styles.caveat}>{t('contentCaveat')}</div> : null}
      </div>
    </div>
  )
}
