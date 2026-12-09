# DeepSeek 导出数据结构说明

## 目录

压缩包解压之后是`deepseek_data-2026-11-20/` 目录

本文描述 `deepseek_data-2026-11-20/` 目录的结构。该目录是较新的导出格式，包含完整的会话层和消息层；

```text
deepseek_data-2026-11-20/
├── manifest.json
├── user.json
├── chat_session_index.json
└── chat_sessions/
    └── <session-id>.json
```

## 顶层文件

### `manifest.json`

当前只有一个字段：

```json
{
  "export_format_version": 3
}
```

### `user.json`

账户元数据文件。顶层字段包括：

| 字段 | 类型 | 说明 |
|---|---|---|
| `user_id` | string | 用户 ID |
| `email` | string/null | 邮箱，可能为空 |
| `mobile` | object | 包含 `mobile_number`、`area_code` |
| `oauth_profiles` | array/null | 第三方登录信息，可能为空 |

该文件与对话结构无直接关联，用于账户身份识别。

### `chat_session_index.json`

会话索引数组，即“对话列表”。每个元素代表一个会话，字段完全一致：

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | 会话 ID，UUID 形式 |
| `title` | string | 会话标题 |
| `pinned` | bool | 是否置顶 |
| `message_count` | int | 消息数量 |
| `inserted_at` | string | 创建时间，ISO 8601 / UTC |
| `updated_at` | string | 最后更新时间，ISO 8601 / UTC |

审计结果：

- 索引中有 116 个会话；
- 每个索引项都有对应文件名相同的 `chat_sessions/<id>.json`；
- 索引 ID 与会话文件 ID 完全一致；
- 无重复会话 ID；
- 索引的 `message_count` 与会话文件实际消息数完全一致，总和为 712；
- 索引的 `pinned`、`inserted_at`、`updated_at` 与会话文件完全一致；
- 116 个标题均非空；
- 标题存在重复，共 70 个不同标题，说明标题不是唯一键，`id` 才是主键。

## 会话文件结构

`chat_sessions/<session-id>.json` 是单个会话的完整数据。顶层字段：

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | 会话 ID，与索引和文件名一致 |
| `title` | string | 会话标题 |
| `pinned` | bool | 是否置顶 |
| `current_message_id` | int | 当前界面停留的消息 ID |
| `inserted_at` | string | 会话创建时间 |
| `updated_at` | string | 会话记录的最后更新时间 |
| `messages` | array | 消息数组 |

审计结果：

- 共 116 个会话文件；
- 116 个顶层字段结构完全一致；
- `current_message_id` 全部存在于本会话消息数组中；
- `current_message_id` 全部指向本会话当前分支末端的 `ASSISTANT` 叶子消息；
- 在本导出中，116 个会话的 `current_message_id` 都等于消息数组最后一条消息的 ID，也是本会话最大消息 ID；
- 115 个会话的消息时间按数组顺序非下降，1 个会话存在例外；
- 消息日期范围整体为 2024-11-20 到 2026-11-18。
- `updated_at` 不一定等于最大 `messages[].inserted_at`；本导出中 2 个会话相等，84 个晚于最大消息时间，30 个早于最大消息时间，因此两者是不同字段，不能互相替换。
- `chat_session_index.json` 按 `updated_at` 降序排列。

## 消息结构

`messages` 数组中的每一项代表一条消息：

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | int | 会话内消息 ID |
| `parent_id` | int/null | 父消息 ID |
| `role` | string | `USER` 或 `ASSISTANT` |
| `status` | string | `FINISHED`、`TIMEOUT`、`WIP` |
| `thinking_enabled` | bool | 是否开启思考 |
| `search_enabled` | bool | 是否开启联网搜索 |
| `accumulated_token_usage` | int | 累计 token 用量 |
| `inserted_at` | string | 消息时间 |
| `fragments` | array | 消息内容片段 |

审计结果：

- 共 712 条消息；
- `USER` 352 条，`ASSISTANT` 360 条；
- `parent_id` 只在本会话内引用，所有父消息 ID 都有效；
- 每个会话都有且只有一个 `parent_id = null` 的根消息；
- 这说明消息不是单纯的线性列表，而是树或分支结构；
- 83 个会话的消息 ID 是连续的 `1..n`；其余会话存在 ID 缺口，因此不能用“数组下标 + 1”假设消息 ID；
- `current_message_id` 表明导出保留了界面当前停留位置，可用于恢复分支状态；
- 所有父消息 ID 均小于子消息 ID，且所有消息都能回溯到 ID 为 1 的 `USER` 根消息，无循环；
- 同一父消息的子消息角色相同；7 个父消息存在多个子消息，单父最多 3 个子消息，这是分支/重新生成的主要证据。

角色与状态分布：

| role | status | 数量 |
|---|---|---:|
| `USER` | `FINISHED` | 352 |
| `ASSISTANT` | `FINISHED` | 333 |
| `ASSISTANT` | `TIMEOUT` | 25 |
| `ASSISTANT` | `WIP` | 2 |

连续 `ASSISTANT` 消息和多个子消息都存在，因此重建对话时不能假设角色永远严格交替，应以 `parent_id` 为主。

更准确地说：相邻兄弟消息的 `role` 相同，父子消息的 `role` 严格交替。数组中连续 `ASSISTANT` 消息通常来自同一父消息的多个分支结果，而不是一条回复接一条回复。

## 片段结构

每条消息的正文不在消息对象顶层，而在 `fragments` 数组中。不同 `type` 的字段不同。

### `REQUEST`

- 对应 `USER` 消息；
- 每条用户消息正好有 1 个；
- 字段：`type`、`content`。

### `RESPONSE`

- 对应 `ASSISTANT` 消息；
- 字段：`type`、`content`。

### `TEMPLATE_RESPONSE`

- 对应助手模板回复；
- 字段：`type`、`content`。

### `THINK`

- 对应助手思考过程；
- 字段：`type`、`content`、`elapsed_secs`。

### `CONTENT_RISK`

- 对应内容风险提示；
- 字段：`type`、`content`、`style`；
- 观察到 `style = "WARNING"`。

### `TOOL_SEARCH`

- 对应搜索工具调用；
- 字段：`type`、`queries`、`results`、`status`；
- 部分记录额外包含 `stage_id`；
- 观察到 `status = "FINISHED"`。
- `results` 数组中的对象字段：`url`、`title`、`snippet`、`published_at`、`site_icon`、`site_name`。

### `TOOL_OPEN`

- 对应打开网页工具调用；
- 字段：`type`、`status`、`url`、`title`、`snippet`、`site_name`、`published_at`、`site_icon`、`stage_id`；
- 观察到 `status = "FINISHED"`。

片段类型分布：

| type | 数量 |
|---|---:|
| `REQUEST` | 352 |
| `RESPONSE` | 335 |
| `TEMPLATE_RESPONSE` | 25 |
| `THINK` | 77 |
| `CONTENT_RISK` | 19 |
| `TOOL_SEARCH` | 23 |
| `TOOL_OPEN` | 11 |

## 推荐读取方式

1. 读取 `chat_session_index.json` 得到会话列表、标题、置顶和时间；
2. 按索引 `id` 定位 `chat_sessions/<id>.json`；
3. 读取该文件的 `messages`；
4. 用 `parent_id` 建立消息树；
5. 从根消息开始按 `id` 排序或按业务需要沿当前分支读取；
6. 用 `current_message_id` 恢复界面当前停留的消息；
7. 读取 `fragments`，按 `type` 提取正文、思考、风险提示、搜索调用等信息。

本文中的统计和结构判断基于全量读取 JSON 的键、类型、ID、时间、状态、角色和片段类型，未读取或输出 `content`、`queries`、`results`、`title` 等正文类字段。
