# Android APK

Android 包使用 Capacitor WebView 加载 `dist`。聊天、Provider/模型档案和全局记忆保存到原生 SQLite。普通浏览器和手机 H5 继续使用原有 IndexedDB。两端的数据库相互独立，设置继续保存在各自运行环境的 `localStorage`。

## GitHub Actions 构建

Android APK 工作流仅在 GitHub Actions 中手动运行时构建已签名的 release APK，并将 APK 上传为 Actions artifact。如果仓库还没有 `android/` 工程，工作流会使用锁定的 Capacitor 版本生成工程再构建。应用标识为 `com.dschat.mobile`。这会作为新应用安装，旧包名的安装和本地数据不会自动迁移。

### 配置稳定的发布签名

首次打包前生成一把长期使用的密钥。电脑安装 JDK 即可生成，不需要 Android SDK。保存好密钥库文件和密码，并妥善备份。丢失密钥后，已发布 APK 无法用新密钥覆盖更新。创建时别名使用 `dschat`，询问密钥密码时直接按回车，沿用密钥库密码。

```powershell
keytool -genkeypair -v -keystore ds-chat-release.jks -storetype JKS -keyalg RSA -keysize 2048 -validity 10000 -alias dschat -dname "CN=DS Chat, O=DS Chat, C=CN"
```

在 GitHub 仓库 Settings → Secrets and variables → Actions 中新增以下两个 Repository secrets：

| Secret | 内容 |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | 将 `ds-chat-release.jks` 转换为 Base64 后的完整字符串 |
| `ANDROID_KEYSTORE_PASSWORD` | 创建密钥库时设置的密码 |

PowerShell 转 Base64 命令为 `[Convert]::ToBase64String([IO.File]::ReadAllBytes(".\ds-chat-release.jks"))`。密钥文件不应提交到 Git。此后所有 release APK 都使用这把密钥签名，保证同一应用可以原位升级。

在 GitHub 仓库 Variables 中设置 `SEARCH_PROXY_ORIGIN`，值为 Cloudflare Pages 站点 origin。在 Pages 项目的 Worker Variables 中设置 `CAPACITOR_ALLOWED_ORIGINS` 为 `https://localhost`。该 origin 与 `capacitor.config.json` 中的 Android HTTPS scheme 对应。代理只接受配置的应用来源。

Android APK 工作流会将官网更新清单地址 `https://ds-chat.examind.top/update.json` 编译进应用。清单的版本代码高于已安装版本时，应用启动后会提示可用更新，用户可以暂不更新或前往夸克下载。手动本机构建时，在运行 `pnpm build` 前将 `UPDATE_JSON_URL` 环境变量设置为同一完整 HTTPS 地址。

Actions 产物为 release APK。可在 Actions 对应运行记录的 Artifacts 中下载 `ds-chat-release-apk`，安装文件名为 `app-release.apk`。密钥 secrets 未配置时，工作流会在构建前停止。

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

之后每次构建先运行 `pnpm build` 和 `pnpm exec cap sync android`，再从 `android` 目录运行 Gradle Wrapper。APK 输出到 `android/app/build/outputs/apk/debug/app-debug.apk`。

构建 APK 时可通过环境变量 `SEARCH_PROXY_ORIGIN` 写入 Pages 代理 origin。未设置时，H5 搜索仍使用同源代理，Android 搜索会尝试直连其上游服务。

## 数据迁移

H5 和 APK 使用不同本地数据库。聊天历史通过现有 ZIP 导入导出功能迁移，全局记忆通过 JSON 迁移。Provider API Key、自定义 Provider/模型和 `localStorage` 设置需在 APK 中重新配置。

Android 附件原件按 SQLite BLOB 保存。当前附件大小限制仍由应用校验，接近 64 MB 图片和 100 MB 文档的读写、导入和导出需要在目标设备上验收。
