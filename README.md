# chat-demo

English | [简体中文](README.zh-CN.md)

A multi-provider chat demo. Chat model requests go directly from the browser to the configured API. Bing and AnySearch can be forwarded through Cloudflare Pages Functions.

You can [try the app online](https://deepseek-ai.github.io/chat-demo/) or download the archive from [Releases](https://github.com/deepseek-ai/deepseek-chat-demo/releases), extract it, and double-click `index.html` to use it locally without installation or a build. Enter your API key in Settings before your first chat.

## Getting started

Install Node.js 22.12+ and pnpm, then run:

```sh
git clone https://github.com/deepseek-ai/chat-demo.git
cd chat-demo
pnpm install
pnpm dev
```

Open http://localhost:8090.

To build the static site:

```sh
pnpm build
```

The output is written to `dist/`. Deploy it to a static web server or open `dist/index.html` directly. Opening the file directly requires browser support for storage on `file://` pages and an API service that permits their cross-origin requests.

## Deploy to Cloudflare Pages

Run `pnpm build`, then drag the entire `dist` folder into Cloudflare Pages. You can also upload a ZIP of its contents; `index.html` and `_worker.js` must be at the archive root. The build bundles search forwarding into `dist/_worker.js`, so there is no separate `functions/` upload or server-side search API key to configure.

- Only Bing and AnySearch use the same-origin `/api/search/bing` and `/api/search/anysearch` endpoints, which forward to fixed upstream services.
- Exa, Firecrawl, and chat models remain browser-direct.
- `_worker.js` uses Pages advanced mode: it handles the two search endpoints and forwards every other request to `env.ASSETS`. Do not add `_routes.json`; Pages rejects it when advanced mode is used.
- Optional AnySearch keys stay in each user's local settings and are forwarded only to AnySearch without server-side storage.
- `pnpm dev` includes the two development proxy routes. Other static hosts need equivalent proxy endpoints; uploading static files alone does not fix CORS for these services.

Git integration is also supported: use `pnpm build` as the build command, `dist` as the output directory, and the repository root as the project root. Alternatively, build and run `pnpm dlx wrangler pages deploy dist --project-name your-project-name`. To test the full deployment locally, run `pnpm dlx wrangler pages dev dist` after building. All deployment methods use the same generated `_worker.js`.

The proxy resolves browser CORS restrictions; upstream CAPTCHA, quotas, and access restrictions still apply.

## Deploy to your own server (Nginx)

The same `dist/` output can be hosted on your own server: Nginx serves the static files and proxies Bing
plus AnySearch search and page extraction (two dedicated paths). No Node process is required.
See `deploy/nginx-server.conf` for a ready-to-merge configuration; the Chinese guide is
[docs/部署-云服务器.md](docs/部署-云服务器.md).

## Features

With web access enabled, the model chooses whether to search, read a page, or answer directly. DeepSeek built-in search uses its server tools. Exa, AnySearch, and Firecrawl also provide an on-demand `read_url` tool; Bing RSS only provides search. External tools allow up to five searches and five page reads per reply, with URL deduplication and context budgeting. AnySearch extraction reuses `/api/search/anysearch` and forwards only to its fixed `/v1/extract` upstream. External quotas and fees are set by each provider.

- Multiple conversations with automatic titles, renaming, and deletion; edit prompts, regenerate replies, and switch between message branches, with up to 10 versions per message including the initial version.
- Streaming replies, deep thinking, smart search, link reading, and source citations; stop generation or continue eligible replies.
- Upload, paste, or drag and drop attachments; use voice input and read replies aloud. A live audio spectrum appears in the first row of the input area while recording on mobile.
- Markdown, syntax highlighting, KaTeX math, and Mermaid diagrams.
- Simplified Chinese and English, system/light/dark appearance, six built-in themes and custom accent colors, mobile layouts, location settings, and chat history import and export.

Theme preferences are stored in the current runtime's `localStorage`. See the [theme module guide (Chinese)](docs/主题系统.md) for the implementation and extension rules.

## Data and storage

In H5, provider/model settings and app preferences stay in browser storage, while conversations and original attachments live in IndexedDB. The Android APK stores providers, models, conversations, attachment originals, and global memory in on-device SQLite. App preferences continue to use `localStorage`. H5 and APK data stores are independent. Sending messages, uploading attachments, and using speech features sends the relevant content to the configured API service.

## Android APK

The repository includes a GitHub Actions workflow for building a debug APK. See the [Android APK guide](docs/Android%20APK.md) for local requirements, Pages search proxy configuration, and build steps.

History import and export in Settings use ZIP archives. After confirmation and successful validation, importing replaces all local conversations and attachments. Exports include conversations and locally available original images, but exclude API keys, settings, and original non-image attachments. See the [history import/export documentation (Chinese)](src/services/chat/history/README.md) for the archive format and preservation details.

Settings → Data → Delete all chats clears all local conversations, original attachments, and unsent drafts after confirmation. It stops ongoing replies and returns to a new chat. Your API key and settings are preserved; files already uploaded to the API service are not deleted.

## Development

| Command       | Description                  |
| ------------- | ---------------------------- |
| `pnpm dev`    | Start the development server |
| `pnpm build`  | Build into `dist/`           |
| `pnpm type`   | Run TypeScript type checks   |
| `pnpm lint`   | Lint with oxlint             |
| `pnpm format` | Format with oxfmt            |

[rspack.config.ts](rspack.config.ts) uses `https://api.deepseek.com` by default. Use `createConfig({ apiOrigin, devServer })` to customize the API origin and development server proxy.

DeepSeek uses the Anthropic-compatible Messages / Files APIs. Other enabled providers use OpenAI-compatible Chat Completions. The built-in providers are DeepSeek, Alibaba Bailian, Zhipu AI, Moonshot, SiliconFlow, and a custom provider. Each built-in provider ships with a few common/latest models and their correct context windows, so a model can be selected as soon as an API key is entered; models can still be fetched with `GET {baseUrl}/models` or added manually. Only DeepSeek is enabled by default; enable other providers in Settings → Providers.

```text
src/
  app/                 Application layout, themes, and global styles
  components/          Chat, settings, Markdown, and other UI components
  i18n/                English and Chinese translations
  services/
    api/               API requests, SSE, and protocol types
    chat/              Conversations, message branches, storage, and history import/export
    markdown/          Markdown parsing, syntax highlighting, and diagrams
    speech/            Audio recording and read-aloud playback
  utils/               Shared utilities
```

## License

[MIT](LICENSE). The build copies the license to `dist/LICENSE`; include it when distributing the app. Third-party dependencies are subject to their own licenses.
