import clsx from 'clsx'
import { Button } from '../base/Button.js'
import {
  IconCheckOutline16,
  IconInfoOutline16,
  IconRightUpOutline14,
  IconWarningOutline16,
} from '../base/icons.js'
import type { HelpArticleBase, HelpArticleId, HelpCopy, HelpLink, HelpStep } from './helpCopy.js'
import { HELP_IMAGES } from './helpImages.js'
import { closeHelp, setHelpArticle } from './helpCenterState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { DEFAULT_PROVIDER_ID } from '../../services/providers/types.js'
import { newChat } from '../../services/chat/store.js'
import styles from './HelpCenter.module.css'

/** 按文章 id 选择正文；所有文章共用页头、步骤和提示样式。 */
export const HelpArticle = ({ id, copy }: { id: HelpArticleId; copy: HelpCopy }) => {
  switch (id) {
    case 'start':
      return <StartArticle copy={copy} />
    case 'export':
      return <StepArticle article={copy.export} copy={copy} />
    case 'import':
      return <StepArticle article={copy.import} copy={copy} />
    case 'api-key':
      return <StepArticle article={copy['api-key']} copy={copy} />
    case 'first-chat':
      return <StepArticle article={copy['first-chat']} copy={copy} />
    case 'faq':
      return <FaqArticle copy={copy} />
    default:
      return null
  }
}

const ArticleHeader = ({ article, copy }: { article: HelpArticleBase; copy: HelpCopy }) => (
  <header className={styles.articleHeader}>
    <div className={styles.kicker}>{article.category}</div>
    <h1 className={styles.articleTitle}>{article.title}</h1>
    <p className={styles.lead}>{article.lead}</p>
    <div className={styles.metaRow}>
      <span className={styles.metaItem}>
        <span className={styles.metaLabel}>{copy.chrome.timeLabel}</span>
        <span className={styles.metaValue}>{article.time}</span>
      </span>
      {article.requires ? (
        <span className={styles.metaItem}>
          <span className={styles.metaLabel}>{copy.chrome.requireLabel}</span>
          <span className={styles.metaValue}>{article.requires}</span>
        </span>
      ) : null}
    </div>
  </header>
)

const StepArticle = ({
  article,
  copy,
}: {
  article: HelpArticleBase & {
    steps: HelpStep[]
    afterTitle: string
    after: string[]
    warning?: string
  }
  copy: HelpCopy
}) => (
  <>
    <ArticleHeader article={article} copy={copy} />
    <StepList steps={article.steps} copy={copy} />
    <AfterSection title={article.afterTitle} items={article.after} />
    {article.warning ? (
      <Callout tone="warning" title={copy.chrome.warning} text={article.warning} />
    ) : null}
  </>
)

const StepList = ({ steps, copy }: { steps: HelpStep[]; copy: HelpCopy }) => (
  <ol className={styles.steps}>
    {steps.map((step, index) => {
      const action = step.action
      return (
        <li key={step.title} className={styles.step}>
          <span className={styles.stepMarker} aria-hidden="true">
            {index + 1}
          </span>
          <div className={styles.stepContent}>
            <h2 className={styles.stepTitle}>{step.title}</h2>
            <p className={styles.stepBody}>{step.body}</p>
            {step.links?.length ? (
              <div className={styles.inlineLinks}>
                {step.links.map((link) => (
                  <ExternalLink key={link.href} link={link} />
                ))}
              </div>
            ) : null}
            {step.note ? <Callout tone="note" title={copy.chrome.tip} text={step.note} /> : null}
            {step.warning ? (
              <Callout tone="warning" title={copy.chrome.warning} text={step.warning} />
            ) : null}
            {action ? (
              <div className={styles.stepAction}>
                <Button variant="outlined" size="m" onClick={() => runStepAction(action.target)}>
                  {action.label}
                </Button>
              </div>
            ) : null}
            {step.image ? <Screenshot image={step.image} copy={copy} /> : null}
          </div>
        </li>
      )
    })}
  </ol>
)

const runStepAction = (target: 'data-settings' | 'provider-settings' | 'new-chat') => {
  closeHelp()
  if (target === 'data-settings') {
    openSettings('data')
  } else if (target === 'provider-settings') {
    openSettings('providers', DEFAULT_PROVIDER_ID)
  } else {
    newChat()
  }
}

const ExternalLink = ({ link }: { link: HelpLink }) => (
  <a className={styles.externalLink} href={link.href} target="_blank" rel="noreferrer noopener">
    {link.label}
    <IconRightUpOutline14 />
  </a>
)

const Callout = ({
  tone,
  title,
  text,
}: {
  tone: 'note' | 'warning'
  title: string
  text: string
}) => (
  <div className={tone === 'warning' ? styles.warning : styles.note} role="note">
    <span className={styles.calloutIcon} aria-hidden="true">
      {tone === 'warning' ? <IconWarningOutline16 /> : <IconInfoOutline16 />}
    </span>
    <div>
      <div className={styles.calloutTitle}>{title}</div>
      <p className={styles.calloutText}>{text}</p>
    </div>
  </div>
)

const Screenshot = ({
  image,
  copy,
}: {
  image: { id: keyof typeof HELP_IMAGES; label: string; device?: 'mobile' | 'desktop' }
  copy: HelpCopy
}) => {
  const src = HELP_IMAGES[image.id]
  return (
    <figure className={clsx(styles.shot, image.device !== 'desktop' && styles.shotPhone)}>
      {src ? (
        <img className={styles.shotImage} src={src} alt={image.label} loading="lazy" />
      ) : (
        <div
          className={styles.shotPlaceholder}
          role="img"
          aria-label={`${copy.chrome.screenshot}: ${image.label}`}
        >
          <span className={styles.shotIcon} aria-hidden="true">
            <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="6" y="8" width="36" height="27" rx="4" />
              <path d="m6 29 10-8 8 6 6-5 12 9" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="32" cy="17" r="3" />
              <path d="M16 41h16" strokeLinecap="round" />
            </svg>
          </span>
          <span className={styles.shotTitle}>{image.label}</span>
          <span className={styles.shotHint}>{copy.chrome.screenshotHint}</span>
        </div>
      )}
      {src ? <figcaption className={styles.shotCaption}>{image.label}</figcaption> : null}
    </figure>
  )
}

const AfterSection = ({ title, items }: { title: string; items: string[] }) => (
  <section className={styles.afterSection}>
    <h2 className={styles.sectionTitle}>{title}</h2>
    <ul className={styles.checklist}>
      {items.map((item) => (
        <li key={item} className={styles.checkItem}>
          <span className={styles.checkIcon} aria-hidden="true">
            <IconCheckOutline16 />
          </span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  </section>
)

const StartArticle = ({ copy }: { copy: HelpCopy }) => {
  const c = copy.start
  return (
    <>
      <ArticleHeader article={c} copy={copy} />
      <Callout tone="note" title={c.plainTitle} text={c.plainText} />

      <section className={styles.hero}>
        <div className={styles.heroCopy}>
          <div className={styles.heroKicker}>{c.heroTitle}</div>
          <p className={styles.heroBody}>{c.heroBody}</p>
        </div>
        <div className={styles.heroActions}>
          <Button onClick={() => setHelpArticle('export')}>{c.primaryCta}</Button>
          <Button variant="outlined" onClick={() => setHelpArticle('api-key')}>
            {c.secondaryCta}
          </Button>
        </div>
      </section>

      <section className={styles.journeySection}>
        <h2 className={styles.sectionTitle}>{c.journeyTitle}</h2>
        <div className={styles.journeyList}>
          {c.journey.map((item) => (
            <button
              key={item.step}
              type="button"
              className={styles.journeyItem}
              onClick={() => setHelpArticle(item.target)}
            >
              <span className={styles.journeyStep}>{item.step}</span>
              <span className={styles.journeyText}>
                <span className={styles.journeyTitle}>{item.title}</span>
                <span className={styles.journeyBody}>{item.body}</span>
              </span>
              <span className={styles.journeyTime}>{item.time}</span>
              <span className={styles.journeyChevron} aria-hidden="true">
                ›
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className={styles.altPanel}>
        <div>
          <h2 className={styles.altTitle}>{c.altTitle}</h2>
          <p className={styles.altBody}>{c.altBody}</p>
        </div>
        <Button variant="outlined" onClick={() => setHelpArticle('api-key')}>
          {c.altCta}
        </Button>
      </section>

      <section className={styles.infoGrid}>
        <div className={styles.infoCard}>
          <h2 className={styles.sectionTitle}>{c.prepareTitle}</h2>
          <ul className={styles.plainList}>
            {c.prepare.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div className={styles.infoCard}>
          <h2 className={styles.sectionTitle}>{c.privacyTitle}</h2>
          <ul className={styles.plainList}>
            {c.privacy.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </section>

      <Callout tone="warning" title={copy.chrome.warning} text={c.note} />
    </>
  )
}

const FaqArticle = ({ copy }: { copy: HelpCopy }) => (
  <>
    <ArticleHeader article={copy.faq} copy={copy} />
    <div className={styles.faqList}>
      {copy.faq.items.map((item) => (
        <details key={item.q} className={styles.faqItem}>
          <summary className={styles.faqQuestion}>
            <span>{item.q}</span>
            <span className={styles.faqPlus} aria-hidden="true">
              +
            </span>
          </summary>
          <p className={styles.faqAnswer}>{item.a}</p>
        </details>
      ))}
    </div>
    <Callout tone="note" title={copy.chrome.tip} text={copy.faq.footerNote} />
  </>
)
