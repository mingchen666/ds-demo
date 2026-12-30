# DS Chat 官网

官网由普通 HTML、CSS 和少量浏览器原生 JavaScript 组成。发布文件位于 public/，其中包含首页、下载页、版本页、帮助文档、截图、响应式样式和 Android 更新清单。

## 本地预览

进入 public/ 目录后运行 Python 标准库的本地 HTTP 服务器：

    python -m http.server 8090

在浏览器打开 http://localhost:8090 。服务器用于让根路径导航、页面资源和 update.json 按线上路径工作。该操作无需安装网站框架或项目依赖。

## Cloudflare Pages 手动发布

Cloudflare Pages 项目使用 Direct Upload。GitHub Actions 的「Deploy DS Chat website」工作流只有 workflow_dispatch 触发器，提交代码不会自动部署。

在 GitHub 仓库 Actions 设置中添加以下配置：

| 名称 | 类型 | 内容 |
| --- | --- | --- |
| CLOUDFLARE_API_TOKEN | Repository secret | Cloudflare Pages Edit 权限的 API Token |
| CLOUDFLARE_ACCOUNT_ID | Repository secret | Cloudflare 账户 ID |
| CLOUDFLARE_PAGES_PROJECT | Repository variable | Pages Direct Upload 项目名称 |

从 GitHub Actions 手动运行「Deploy DS Chat website」。工作流检查 HTML、链接、图片、Android 版本清单和响应式 CSS，然后将 public/ 上传到 main production branch。Cloudflare 不需要配置构建命令和依赖安装。

在托管应用搜索代理的 Cloudflare Pages 项目中配置 CAPACITOR_ALLOWED_ORIGINS Worker 环境变量，值为 https://localhost。该变量保留在承载搜索代理的 Pages Worker 项目配置中，官网是独立的纯静态 Pages 项目。

## 发布 Android 更新

v1.2.0 的应用版本为 1.2.0，Android versionCode 为 3。本版更新说明已同步到 [更新日志](public/changelog/index.html) 和 [Android 更新清单](public/update.json)，内容与仓库根目录的 [CHANGELOG.md](../CHANGELOG.md) 保持一致。APK 分享地址和提取码仍为空，取得并核验 v1.2.0 APK 后再填写，不能沿用旧版本下载链接。

提交和推送不会发布官网。由于官网会展示更新清单中的版本，Android 应用也会据此提示可用更新，只有填入对应版本的真实 APK 下载地址后，才手动运行 “Deploy DS Chat website” 工作流。

发布新版本前确认 package.json 的版本名称与 android/app/build.gradle 中的 versionName、递增后的 versionCode 一致，再同步修改 update.json 的版本、更新说明和正式下载资料。应用以整数版本代码判断更新。Android APK 工作流会将 https://ds-chat.examind.top/update.json 编译进应用，手动本机构建时可通过 UPDATE_JSON_URL 环境变量覆盖该地址。

Cloudflare Pages 的更新清单使用官网自定义域名。Android 搜索代理属于应用原有的 Pages Worker 项目，两者分别管理。
