# Android APK

DS Chat Android 包使用 Capacitor WebView 加载 `dist`。聊天、Provider/模型档案和全局记忆保存到原生 SQLite。普通浏览器和手机 H5 继续使用原有 IndexedDB。两端的数据库相互独立，设置继续保存在各自运行环境的 `localStorage`。

## GitHub Actions 构建

Android APK 工作流会在手动运行或相关文件更新时构建调试版 APK，并将 APK 上传为 Actions artifact。如果仓库还没有 `android/` 工程，工作流会使用锁定的 Capacitor 版本生成工程再构建。

在 GitHub 仓库 Variables 中设置 `SEARCH_PROXY_ORIGIN`，值为 Cloudflare Pages 站点 origin，例如 `https://project.pages.dev`。在 Pages 项目的 Worker Variables 中设置 `CAPACITOR_ALLOWED_ORIGINS` 为 `https://localhost`。该 origin 与 `capacitor.config.json` 中的 Android HTTPS scheme 对应。代理只接受配置的应用来源。

Actions 产物为调试 APK。可在 Actions 对应运行记录的 Artifacts 中下载 `ds-chat-apk`，安装文件名为 `ds-chat.apk`。

## 本机环境

- Node.js 22
- pnpm 9
- JDK 21
- Android SDK Platform 36、Build Tools 36.0.0 和 Platform Tools

Android Studio 可用于管理 SDK、模拟器和原生工程。本机构建需要设置 `ANDROID_HOME` 或 `ANDROID_SDK_ROOT` 指向 SDK 目录。

首次生成 Android 工程并构建调试 APK：

```powershell
pnpm install
pnpm build
pnpm exec cap add android
pnpm exec cap sync android
Set-Location android
.\gradlew.bat assembleDebug
```

之后每次构建先运行 `pnpm build` 和 `pnpm exec cap sync android`，再从 `android` 目录运行 Gradle Wrapper。Gradle 原始输出为 `android/app/build/outputs/apk/debug/app-debug.apk`，GitHub Actions 会将下载文件重命名为 `ds-chat.apk`。

构建 APK 时可通过环境变量 `SEARCH_PROXY_ORIGIN` 写入 Pages 代理 origin。未设置时，H5 搜索仍使用同源代理，Android 搜索会尝试直连其上游服务。

## 数据迁移

H5 和 APK 使用不同本地数据库。聊天历史通过现有 ZIP 导入导出功能迁移，全局记忆通过 JSON 迁移。Provider API Key、自定义 Provider/模型和 `localStorage` 设置需在 APK 中重新配置。

Android 附件原件按 SQLite BLOB 保存。当前附件大小限制仍由应用校验，接近 64 MB 图片和 100 MB 文档的读写、导入和导出需要在目标设备上验收。
