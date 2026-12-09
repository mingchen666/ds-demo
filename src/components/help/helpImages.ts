/**
 * 教程截图登记表。
 *
 * 使用方法：
 * 1. 把截图放进 `src/assets/help/`；
 * 2. 在文件顶部 import 图片；
 * 3. 在 HELP_IMAGES 里按下面的键名填入变量。
 *
 * 未登记的键会显示设计好的占位框，不影响页面使用。
 * 默认按手机截图展示：建议宽度 1080px、比例 9:19.5，内容清晰、浅色/深色界面均可。
 * 如果以后换成电脑截图，可在文章数据里给 image 增加 device: 'desktop'。
 */
import exportDownload from '../../assets/help/export-download.png'
import importSettings from '../../assets/help/import-settings.png'
import keyBalance from '../../assets/help/key-balance.png'
import keyCreate from '../../assets/help/key-create.png'
import keyPaste from '../../assets/help/key-paste.png'
import keyPlatform from '../../assets/help/key-platform.png'

export type HelpImageId =
  | 'export-download'
  | 'import-settings'
  | 'key-balance'
  | 'key-create'
  | 'key-platform'
  | 'key-paste'

export const HELP_IMAGES: Partial<Record<HelpImageId, string>> = {
  'export-download': exportDownload,
  'import-settings': importSettings,
  'key-balance': keyBalance,
  'key-create': keyCreate,
  'key-paste': keyPaste,
  'key-platform': keyPlatform,
}
