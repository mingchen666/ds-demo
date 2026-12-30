# chat-demo

[English](README.md) | 简体中文

基于多服务商 API 的聊天示例。聊天模型由浏览器直连；Bing 搜索及 AnySearch 搜索、网页抓取支持通过 Cloudflare Pages Functions 转发。

点击 [在线体验](https://deepseek-ai.github.io/chat-demo/) 即可使用，也可以前往 [Releases](https://github.com/deepseek-ai/deepseek-chat-demo/releases) 下载压缩包，解压后双击 `index.html` 在本地使用，无需安装或构建。首次使用时，请在设置中填写 API Key。

## 运行

准备 Node.js 22.12+ 和 pnpm：

```sh
git clone https://github.com/deepseek-ai/chat-demo.git
cd chat-demo
pnpm install
pnpm dev
```

打开 http://localhost:8090 。

生成静态产物：

```sh
pnpm build
```

产物位于 `dist/`，可部署到静态服务器，也可直接打开 `dist/index.html`。直接打开时，浏览器和 API 服务需允许 `file://` 页面的存储与跨域请求。

## 部署到 Cloudflare Pages

执行 `pnpm build` 后，可以把整个 `dist` 文件夹直接拖入 Cloudflare Pages 上传，也可以把 `dist` 内的文件打成 ZIP 后上传。确保 ZIP 解压后的根目录直接包含 `index.html` 和 `_worker.js`。构建已将搜索转发编译进 `dist/_worker.js`，不需要单独上传 `functions/`，也不需要配置搜索服务端 Key。

- 仅 Bing 和 AnySearch 请求本站的 `/api/search/bing`、`/api/search/anysearch`，再由 Function 转发到固定搜索服务。
- Exa、Firecrawl 和聊天模型继续由浏览器直连。
- `_worker.js` 使用 Pages 高级模式：只处理两个搜索路径，其余请求全部交给 `env.ASSETS`。不要再放 `_routes.json`，高级模式下 Pages 会拒绝该文件。
- AnySearch 的可选 Key 仍由用户在本机设置，搜索时经本站转发，仅发送给 AnySearch，不写入服务器存储。
- AnySearch 网页抓取复用 `/api/search/anysearch`，仅转发至其固定 `/v1/extract`，不需要额外部署路径。
- `pnpm dev` 已配置这两个路径的本地开发代理。若部署在普通静态服务器上，需要自行提供相同路径的代理；仅上传静态文件不能解决这两个服务的跨域问题。

也支持 Git 仓库部署：构建命令设为 `pnpm build`，输出目录设为 `dist`，项目根目录保持仓库根目录。或者在构建后运行 `pnpm dlx wrangler pages deploy dist --project-name 你的项目名`；本地验证完整部署产物可运行 `pnpm dlx wrangler pages dev dist`。这些方式都使用同一个 `_worker.js` 产物。

转发能解决浏览器跨域读取，但搜索服务的验证码、匿名额度和访问限制仍然适用。

## 部署到自己的云服务器（Nginx）

同一份 `dist/` 也可以直接托管在云服务器上：Nginx 提供静态文件，并额外代理 Bing 与 AnySearch
（搜索和网页抓取各一条路径）。这种部署不需要 Node 常驻进程，全部搜索能力可用。
完整步骤、宝塔设置和 Nginx 配置见
[docs/部署-云服务器.md](docs/部署-云服务器.md)，配置模板见 `deploy/nginx-server.conf`。

## 功能

- 多会话、自动标题、重命名与删除；编辑提问、重新生成和切换消息分支，每条消息最多保留 10 个版本（含初始版本）。
- 流式回答、深度思考、智能搜索、链接阅读与来源引用；支持停止和符合条件的继续生成。
- 联网开启后由模型按需搜索、读取网页原文，也可以直接回答。DeepSeek 内置使用官方服务端浏览；Exa、AnySearch、Firecrawl 提供 `read_url`，Bing RSS 仅搜索。外部每轮最多搜索 5 次、读网页 5 次，读取按 URL 去重并受上下文预算限制；外部抓取的免费额度与费用由上游服务决定。
- 附件上传、粘贴与拖拽，语音输入和回复朗读；移动端录音时输入框首行显示实时频谱。
- Markdown、代码高亮、KaTeX 公式和 Mermaid 图表。
- 简体中文与英文、跟随系统/浅色/深色外观、六种内置主题和自定义强调色、移动端布局、位置设置、历史导入导出。

主题配置保存在当前运行环境的 `localStorage`。实现结构和扩展约定见[主题系统模块说明](docs/主题系统.md)。

## 数据

H5 在浏览器本地保存服务商配置、模型配置和应用设置，会话及附件原件保存在 IndexedDB。Android APK 将服务商、模型、会话、附件原件和全局记忆保存在设备的 SQLite 数据库。应用设置继续使用 `localStorage`。H5 与 APK 的本地数据相互独立。发送对话、上传附件和使用语音功能时，相应内容会提交给配置的 API 服务。

## Android APK

仓库包含 Capacitor Android 调试 APK 的 GitHub Actions 工作流。本机环境、Pages 搜索代理设置和构建步骤见 [Android APK 指南](docs/Android%20APK.md)。

设置中的历史导入导出使用 ZIP 格式。导入会在确认并校验成功后替换全部本地会话和附件；导出包含会话与本地可用的图片原件，不包含 API Key、设置或非图片附件原件。格式与保留范围见[历史导入导出](src/services/chat/history/README.md)。

设置 → 数据管理 → 删除所有对话，会在确认后清空全部本地会话、附件原件和未发送的草稿，停止正在生成的回复并回到新对话。API Key 和其他设置保留，已上传到 API 服务的文件不受影响。

## 开发

| 命令          | 用途                |
| ------------- | ------------------- |
| `pnpm dev`    | 启动开发服务器      |
| `pnpm build`  | 构建到 `dist/`      |
| `pnpm type`   | TypeScript 类型检查 |
| `pnpm lint`   | oxlint 检查         |
| `pnpm format` | oxfmt 格式化        |

[rspack.config.ts](rspack.config.ts) 默认连接 `https://api.deepseek.com`。`createConfig({ apiOrigin, devServer })` 支持自定义 API 地址和开发服务器代理。

DeepSeek 使用 Anthropic 兼容的 Messages / Files API；其他已启用服务商使用 OpenAI-compatible Chat Completions。内置服务商包括 DeepSeek、阿里云百炼、智谱 AI、月之暗面、硅基流动和自定义服务商。每个内置服务商已预置少量常用/最新模型及正确的上下文窗口，填好 API Key 后可直接选择，无需先拉取模型列表；模型仍可通过 `GET {baseUrl}/models` 获取，也可手动添加。默认仅启用 DeepSeek，其他服务商可在设置 → 模型服务商中按需开启。

```text
src/
  app/                 应用布局、主题与全局样式
  components/          聊天、设置、Markdown 等界面组件
  i18n/                中英文文案
  services/
    api/               API 请求、SSE 与协议类型
    chat/              会话、消息分支、本地存储与历史导入导出
    markdown/          Markdown 解析、代码高亮与图表
    speech/            录音与朗读
  utils/               通用工具
```

## 许可证

[MIT](LICENSE)。构建会将许可证复制到 `dist/LICENSE`，分发时请一并保留；第三方依赖遵循各自的许可证。
