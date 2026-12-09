# 按需阅读网页工具

沿用用户已确认的工具循环和按需联网语义，为 Exa、AnySearch、Firecrawl 接入 `read_url({url})`。DeepSeek 原生已有服务端打开网页、页内查找和链接阅读，保持原流程。Bing RSS 不声明阅读工具，也不自动借用其他服务商。

- 模型可先搜索再选择页面阅读，也可直接阅读用户给出的公开链接，不预抓所有结果。未开启本轮联网时不向外部模型声明搜索或阅读工具，不新增系统提示词。
- Exa 使用官方免 Key MCP `web_fetch_exa`，AnySearch 使用 `/v1/extract`，Firecrawl 使用 `/v2/scrape` 的 Markdown 格式。沿用各服务现有 Key 设置，额度和费用遵循上游规则。
- AnySearch 搜索和抓取都通过现有 `/api/search/anysearch`，由 `action: extract` 分派至固定上游。仍只有 Bing、AnySearch 经本站转发，不新增任意 URL 代理。
- 外部每轮最多搜索 5 次、阅读 5 次，共最多 10 次。查询和 URL 分别去重，缓存失败；鉴权/额度/限流终止工具调用，页面 404/422 不阻断其他页面。关闭工具后允许模型基于已有证据回答。
- 仅允许公开 HTTP(S) URL，拒绝凭据、内网和本地地址。正文作为不可信工具数据回传，限制长度和超时并参与逐轮预算；超长正文按需压缩，保留标题、来源和截断标识。
- 网页阅读显示进行中、成功或失败，调用与结果按独立 ID 配对；失败不伪装成读到原文，取消发送同时取消抓取。

验证请求/响应、JSON/SSE、错误与取消、网址校验、搜索→阅读→回答、直接读链接、联网关闭、Bing 无阅读工具、DeepSeek/Kimi 往返、正文压缩及 Cloudflare 转发。完成构建后更新可拖拽部署 ZIP。

依据：https://exa.ai/docs/get-started/exa-mcp.md 及官方 MCP tools/list；https://www.anysearch.com/docs/api-endpoints/v1-extract ；https://docs.firecrawl.dev/features/scrape 。
