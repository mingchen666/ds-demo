# 使用指南（帮助中心）

面向第一次使用的用户，覆盖「从 DeepSeek 官网导出对话 → 导入本站 → 创建并填写 API Key → 开始第一次对话」的完整路径。页面入口：

- 侧边栏底部「使用指南」
- 新对话欢迎页的「新手引导 / 从官网迁移对话」
- 设置 → 数据管理 → 导入历史对话旁的「查看图文教程」
- 设置 → 模型服务商 → DeepSeek → API Key 旁的「如何获取 Key？」

## 文件结构

| 文件                 | 作用                                           |
| -------------------- | ---------------------------------------------- |
| `HelpCenter.tsx`     | 全屏指南页面：目录、文章切换、前后篇、焦点管理 |
| `HelpArticles.tsx`   | 文章排版：步骤、提示、检查清单、FAQ、截图占位  |
| `helpCopy.ts`        | 中英文教程文案（尽量只改这里）                 |
| `helpImages.ts`      | 截图登记表                                     |
| `helpCenterState.ts` | 打开/关闭与当前文章状态                        |

## 补截图

1. 把截图放进 `src/assets/help/`。默认按手机截图展示，建议宽度 1080px、比例 9:19.5；电脑截图可在文章数据里加 `device: 'desktop'`。
2. 在 `helpImages.ts` 顶部 import 图片。
3. 在 `HELP_IMAGES` 中按已有键名登记，例如：

```ts
import exportDownload from '../../assets/help/export-download.png'

export const HELP_IMAGES: Partial<Record<HelpImageId, string>> = {
  'export-download': exportDownload,
}
```

未登记的截图会显示占位框，不会报错。当前预留的截图键：

| 键名                                                        | 位置                |
| ----------------------------------------------------------- | ------------------- |
| `export-download`                                           | 从网页版或 App 导出 |
| `import-settings`                                           | 导入本站            |
| `key-balance` / `key-platform` / `key-create` / `key-paste` | 配置 API Key        |

只保留以上 6 张关键截图。导出入口、导出确认、选择文件、覆盖确认弹窗、导入进度、导入完成、复制 Key、测试、第一次对话界面等步骤，全部用 `helpCopy.ts` 里的文字说明，不占位、不配图。完整清单见 `docs/教程截图清单.md`。

## 改文案

教程正文在 `helpCopy.ts` 的 `zh` / `en` 两个对象里，按文章分节。`chrome` 是页面通用文案，`navGroups` 决定左侧目录顺序。

新增文章时需要同时改：

1. `HelpArticleId` 增加 id；
2. `HelpCopy` 增加对应字段，并在 `zh` / `en` 中补齐；
3. `HelpArticles.tsx` 的 `HelpArticle` 增加分支；
4. `HelpCenter.tsx` 的 `navIcons` 增加图标（可选）；
5. 在 `chrome.navGroups` 中安排目录位置。

## 文案口径

- 本站是独立第三方客户端，不说成 DeepSeek 官方产品。
- 导入是覆盖而非合并；导入前提醒备份。
- 网页版聊天权益与开放平台 API 余额是两套计费。
- 对话、附件和 Key 都存在浏览器本地，换设备/清站点数据会丢失。
- 官方界面可能改版，教程里保留「以实际界面为准」的提示。
