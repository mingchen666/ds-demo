import { createRoot } from 'react-dom/client'
import { App } from './app/App.js'
import { setupTheme } from './app/theme.js'
import { ensureKatex } from './services/markdown/katex.js'
import { initializePlatformStorage } from './services/storage/platform.js'
import { recoverInterruptedAppBackup } from './services/chat/appBackup.js'
import './app/theme.css'
import './app/global.css'

ensureKatex()
setupTheme()

const root = createRoot(document.getElementById('root') as HTMLElement)

const bootstrap = async () => {
  root.render(
    <main role="status" aria-live="polite" style={{ padding: 24 }}>
      正在初始化本地数据…
    </main>
  )
  try {
    await initializePlatformStorage()
    await recoverInterruptedAppBackup()
    root.render(<App />)
  } catch {
    // Keep the app closed over an unavailable native database instead of silently opening IndexedDB.
    root.render(
      <main role="alert" style={{ display: 'grid', gap: 12, padding: 24 }}>
        <span>本地数据库初始化失败</span>
        <button type="button" onClick={() => void bootstrap()}>
          重试
        </button>
      </main>
    )
  }
}

void bootstrap()
