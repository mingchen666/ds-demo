# Android APK 与平台存储后端设计

## 目标

在保留现有 H5 行为的基础上，增加可安装的 Android APK。H5 运行时继续使用项目现有 IndexedDB 数据库。Android Capacitor 运行时使用原生 SQLite 保存聊天数据、Provider/模型档案和全局记忆。`localStorage` 设置仍由各自运行环境保存。

这次设计覆盖存储后端选择、Android SQLite 表结构、启动顺序、事务语义、附件 BLOB、已有数据迁移和 APK 构建。聊天业务模型、Provider 协议和页面交互保持共用。

## 已确认的产品决策

- 按运行平台选择存储后端。H5 继续使用现有 `idb` 实现，Android 原生 Capacitor 使用 SQLite 插件。
- 不把 H5 改成 SQLite 插件的 Web 实现。
- Android 端的聊天会话、会话列表摘要、会话分组、上下文摘要任务、附件、Provider/模型档案和全局记忆全部写入 SQLite。
- 附件原件在 Android SQLite 中以 BLOB 保存，维持当前“原件按附件 ID 唯一存储，消息引用附件 ID”的语义。
- 语言、主题、搜索偏好、选中模型、服务商启用状态等当前保存在 `localStorage` 的设置继续使用 `localStorage`，H5 与 APK 各自独立。
- H5 和 APK 的本地数据库互不共享。现有导入/导出作为跨端迁移入口，不在两个运行时之间直接访问对方的数据目录。

## 当前项目依据

- 聊天库为 `chat-demo`，当前 IndexedDB 版本为 13，包含 `sessions`、`sessionGroups`、`sessionSummaries`、`files`、`sessionsStaging`、`filesStaging` 和 `contextSummaries`。
- Provider 与模型档案存于 `chat-demo-providers`，表为 `providers` 和 `models`。
- 全局记忆存于 `chat-demo-memory-v1`，表为 `memory_entries`。
- 各存储模块对上层暴露读写函数。会话保存、删除、历史导入暂存和提交依赖 IndexedDB 多对象存储事务。
- 附件上限按类型分别为图片 64 MB、文档 100 MB、其他用户数据 32 MB。SQLite BLOB 的 Android 端实现需在这些现有上限下进行真机验证。
- `src/main.tsx` 当前同步挂载 React。聊天、Provider 和记忆在各自 store 初始化时访问数据库，因此原生存储必须在这些初始化之前准备完成。
- Capacitor CLI、core 与 Android 固定使用 8.2.0，以兼容本机 Node.js 22；`@capacitor-community/sqlite` 固定在 8.1.1。
- Rspack 的 `pnpm build` 生成 `dist` 前端资源和 Pages Worker。现有 Pages Worker 不会因为被复制到 APK 就在 Android WebView 中运行。

主要实现参考：`src/main.tsx`、`src/services/chat/db.ts`、`src/services/providers/storage.ts`、`src/services/memory/db.ts`、`src/services/attachments.ts`、`scripts/build.mjs` 和 `pages/worker.ts`。

## 方案与组件边界

采用平台适配器保留当前存储模块的公开函数和领域类型。每个领域仍通过已有模块访问数据，模块内部根据启动时确定的平台调用 IndexedDB 或 SQLite 实现。

```text
React stores and features
        ↓ existing domain storage functions
Platform storage selection
        ├─ Web / H5 → existing IndexedDB implementations
        └─ Android  → Capacitor SQLite implementations
```

平台判定集中在存储初始化入口。普通浏览器、移动端浏览器和非 Android Web 运行时均选择 IndexedDB。只有 Capacitor Android 原生运行时选择 SQLite。选择结果在应用生命周期内固定，不允许一次运行中混用两个后端。

现有 `chat/db.ts`、`providers/storage.ts` 和 `memory/db.ts` 的导出函数签名继续作为上层契约。实现可拆为 IndexedDB adapter、SQLite adapter 和选择门面。历史测试继续通过 Web adapter 运行，并新增 SQLite adapter 与平台选择的单元/集成覆盖。

数据库连接采用三个独立 SQLite 数据库文件，对应当前三个数据域：聊天、Provider/模型、记忆。这个边界延续当前 IndexedDB 隔离方式。一个数据域中的清空或导入不应修改其他数据域。

Capacitor SQLite 插件只在 Android adapter 中使用。H5 包继续直接使用现有 `idb`，不初始化 `jeep-sqlite`。

## Android SQLite 数据模型

使用 SQL 的主键、必要的查询列和索引维持当前调用语义。复杂领域对象以 JSON 文本 payload 保存，避免为消息树和请求快照建立与应用模型重复的列。附件二进制单独以 BLOB 保存。

### 聊天数据库

- `sessions(id PRIMARY KEY, payload)` 保存完整消息树和会话级字段。
- `session_summaries(id PRIMARY KEY, title, created_at, updated_at, pinned, group_id)` 支持会话列表轻量读取。
- `session_files(session_id, file_id, PRIMARY KEY(session_id, file_id))` 记录会话对本地附件的引用，并为 `file_id` 建索引。
- `session_groups(id PRIMARY KEY, payload)` 保存自定义分组。
- `files(id PRIMARY KEY, blob, mime_type)` 保存附件原件。BLOB 使用插件支持的二进制参数绑定，不转为 JSON 字符串存储。
- `sessions_staging(id PRIMARY KEY, payload)` 和 `files_staging(id PRIMARY KEY, blob, mime_type)` 保存历史导入暂存。
- `context_summaries(id PRIMARY KEY, session_id, status, updated_at, payload)` 支持按会话、状态查找 checkpoint，并为 `session_id` 和 `status` 建索引。

`session_summaries` 与 `session_files` 在保存会话时与完整会话、附件一并更新。删除会话时，先删会话和引用关系，再删除已不被任何会话引用的附件 BLOB。远端 Provider 文件 ID 仍只保留在附件元数据中，不作为本地 BLOB 的替代。

### Provider 数据库

- `providers(id PRIMARY KEY, payload)` 保存服务商名称、协议、地址、API Key 和启用默认值。
- `models(id PRIMARY KEY, provider_id, payload)` 保存模型档案，并为 `provider_id` 建索引，以支持删除 Provider 时一并删除模型。

API Key 仍属于 Provider 档案，不写入消息、上下文快照或历史导出。Android SQLite 首版沿用当前本地数据库的非加密语义。凭据加密不纳入本次改造。

### 记忆数据库

- `memory_entries(id PRIMARY KEY, enabled, updated_at, payload)` 保存条目，并支持按 ID 读取及按状态/更新时间维护。
- 全局记忆启用开关仍保存在 `localStorage`。

每个 SQLite 文件使用独立 schema 版本。升级按版本执行有序迁移，迁移失败则回滚本次 schema 事务并显示可重试的初始化错误，不自动清空用户数据。

## 启动与存取流程

1. `src/main.tsx` 初始化主题和静态模块后，先等待平台存储初始化。
2. H5 选择当前 IndexedDB adapter，不改变现有存储格式和导入数据。
3. Android 初始化 Capacitor SQLite 插件，检查/恢复连接，创建或迁移三个 SQLite 数据库，再初始化表和索引。
4. 初始化成功后挂载 React。随后现有 Provider、聊天和记忆 store 使用原函数接口读写已选后端。
5. Android 数据库初始化失败时显示可重试错误界面，不以空数据库覆盖或回退到 IndexedDB，避免用户误以为数据丢失或在错误库里继续写入。

`saveSession`、`updateSessionSummary`、分组变更和会话删除分别在对应 SQLite 事务内完成关联表更新。`saveContextSummaryIfCurrent` 在一个事务内读取当前会话分支、校验消息前缀与 hash，并在仍匹配时写入摘要。

历史导入继续采用暂存、校验、原子提交。导入过程中只写 `sessions_staging` 和 `files_staging`。校验成功后在单个聊天数据库事务中替换正式会话、摘要、引用、附件，并清空相关上下文摘要。失败时正式数据保持不变，并清理本轮暂存。大附件读写和提交必须控制并发与峰值内存，不能一次性把所有 BLOB 全部读入内存。

存储错误继续沿用现有 store 的错误展示和重试行为。SQLite 插件异常应映射为稳定的本地错误类型，日志中不得包含 Provider API Key 或 BLOB 内容。

## 附件处理

Android SQLite adapter 在保存附件时将 Blob 转换为插件接受的二进制值并绑定到 `files.blob`。读取时恢复为带原 MIME 类型的 Blob，继续供图片预览、打开附件、导出 ZIP 和发送前上传使用。

附件 ID、文件引用、远端 server ID 和文件大小校验规则保持现有语义。图片、文档和其他文件仍遵守当前各自大小限制。本次不降低限制，也不改变导入归档的附件格式。

SQLite BLOB 文档给出图像 BLOB 的绑定读写示例，但不能据此推定 64–100 MB 文件在所有 Android 设备上都稳定。验收必须覆盖接近现有限制的大图片与大文档，测量保存、读取、导入、导出时的耗时和内存；确认失败可恢复且不会产生半条会话或孤立附件。若 Capacitor bridge 在目标尺寸出现限制，需在实现阶段解决二进制传输分块或插件处理，不得静默降级成仅保留附件元数据。

## H5、APK 与数据迁移

- H5 用户现有 IndexedDB 版本 13 数据保持原位，不做全量重写，不受 APK SQLite schema 迁移影响。
- Android 首次安装创建空白本地 SQLite 数据库，Provider 数据域按现有逻辑补齐内置 Provider 和模型。
- H5 与 APK 的数据库位于不同运行时沙箱，APK 不读取网站 origin 下的 IndexedDB。
- 聊天历史通过现有 DeepSeek ZIP 导出/导入迁移。归档中本来只包含图片原件，文档等非图片附件可能只有元数据，这一限制保持一致。
- 全局记忆通过现有 JSON 导出/导入迁移。
- 内置 Provider 和模型由应用目录初始化。现有产品没有 Provider 凭据导出流程，用户在 APK 中需要重新填写 API Key；自定义 Provider/模型首版需重新配置。
- 当前 `localStorage` 设置不随 ZIP 一起迁移，APK 首次启动使用默认值；用户可在 APK 内重新设置主题、语言和其他偏好。

## Capacitor Android 与 GitHub Actions

Android APK 内嵌 Rspack 生成的静态前端。Capacitor `webDir` 指向 `dist`。工作流顺序为依赖安装、`pnpm build`、`cap sync android`、Gradle APK 构建、上传 artifact。保留现有 Pages 部署构建，不让 Android 运行时依赖 Pages Worker 文件。

GitHub Actions 使用 Linux runner 安装 Node/pnpm、兼容 Android 工程的 JDK、Android SDK 和平台工具，并缓存 pnpm/Gradle。首版流水线产出可下载的调试 APK；发布签名通过 GitHub Secrets 单独配置，签名文件不进入仓库。仓库保留生成的 Android 原生工程作为 Capacitor 项目源文件。Capacitor 8.2.0 的 Android 模板使用 Android SDK 36 和 Gradle 8.14.3，构建环境使用 JDK 21。

开发前端和通过 Actions 构建不要求本机安装 Android Studio。需要本机运行模拟器或构建 APK 时，开发机需要 JDK 21、Android SDK Platform 36、Build Tools 36.0.0 和 Gradle Wrapper 所需网络依赖。

## 网络与 Android 原生能力边界

- 模型、ASR/TTS 和搜索服务仍是在线 API。APK 内嵌前端不使这些服务离线可用。
- 当前自定义模型请求由 WebView `fetch` 发起，要求上游允许 Capacitor WebView origin 的 CORS。目标 Provider 必须在 Android 真机验证。
- Bing 与 AnySearch 当前依赖 Pages 同源转发路径。该 Worker 不会在 APK 内执行。APK 继续把前端资源打包在本地，并在构建时通过 `SEARCH_PROXY_ORIGIN` 配置远程 Pages 代理 origin。Pages Worker 通过 `CAPACITOR_ALLOWED_ORIGINS` 对精确配置的 Capacitor origin 返回 CORS 头并接受受限预检请求，继续拒绝未授权 origin。H5 保持原有同源路径。这样 APK 不需要在设备上运行 Worker，也不需要关闭这两项搜索。
- 文件选择和麦克风录音需要在 Android WebView 中真机验证。录音需配置 Android 麦克风权限并处理 WebView 权限请求，文件输入需能打开系统文件选择器。
- 浏览器 Blob 下载用于备份时需验证 APK 内的文件保存路径。若 WebView 无法提供可用下载体验，应接入 Capacitor 文件/分享能力，仍使用现有 JSON/ZIP 内容格式。

## 错误处理与安全

- 原生数据库初始化或迁移失败时保留原文件并给出重试入口，不删除库、不创建替代空库。
- 每个涉及多个表的领域写入使用 SQLite 事务。导入提交失败时维持原正式数据。
- 大文件操作避免并发复制同一 BLOB，并在失败后保留既有会话和附件。
- Provider API Key 继续留在设备本地 Provider 数据库，不包含在历史导出、记忆导出或错误日志。
- 外部 API 地址、CORS 和 Pages 代理继续沿用现有安全约束，并对 Capacitor origin 单独验证。

## 验收标准

### Web/H5

- 桌面浏览器与移动端浏览器仍使用现有 IndexedDB 数据库，不初始化 Capacitor SQLite Web 模式。
- 既有会话、分组、摘要、Provider、模型、附件与记忆可读写，现有导入/导出行为通过回归测试。
- `localStorage` 设置读写行为不变。

### Android APK

- APK 安装后在无原有网站数据的设备上启动，并在 Android 私有数据目录中创建三个 SQLite 数据域。
- Provider/模型、聊天、上下文摘要、附件和全局记忆的增删改查及重启后恢复正常。
- 会话列表摘要与完整会话同步；删除最后一个附件引用时才清理本地 BLOB。
- 历史 ZIP、记忆 JSON 导入导出正确，导入失败不会覆盖旧库。
- 大附件保存、打开、请求上传、导入和导出在目标 Android 设备上完成，超过资源承载能力时明确报错且数据一致。
- 麦克风录音、语音播放、文件选择、备份导出、返回键、软键盘和安全区在 Android 真机验收。
- 至少一个目标聊天 Provider 在 APK origin 下通过 CORS 实际完成流式聊天。使用的搜索服务在 APK 中成功，或相关入口明确标记为不可用。

### 构建与迁移

- GitHub Actions 从干净 checkout 安装锁文件依赖并构建 APK，artifact 可下载并安装。
- 调试 APK 可以安装。配置发布 Secrets 后可产出签名发布包。
- H5 到 APK 的数据迁移文档与现有 ZIP/记忆 JSON 导入流程一致，明确 Provider API Key 和 `localStorage` 设置需要在 APK 重新配置。

## 暂不纳入本次设计

- iOS 原生应用和 SQLite adapter。
- 云端账号、同步或多设备共享数据库。
- API Key 加密/安全存储替换。
- 自动从网站 IndexedDB 读取并迁移到 APK。
- 新的 Provider 配置导出格式。
- 不依赖网络的模型推理、语音或搜索。

## 实施拆分建议

1. 提取三组数据域的存储契约与运行平台选择入口，保持 IndexedDB adapter 和现有测试稳定。
2. 实现 SQLite schema、版本迁移、事务语义和大附件 BLOB adapter。
3. 在 Android 真机验证文件/麦克风、流式 API CORS、存储压力和备份导出，再接 Capacitor 页面和 APK 构建。
4. 添加 GitHub Actions 调试 APK 构建与 artifact 上传，之后配置签名发布流程。

Android 搜索代理按 APK 指向远程 Pages Function、Function 仅允许配置的 Capacitor origin 来实施。部署 Pages Function 的域名由构建配置提供，不写入数据库或 Provider 凭据。
