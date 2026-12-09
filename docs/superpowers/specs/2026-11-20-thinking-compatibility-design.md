# Thinking compatibility design

## Problem

The application already stores assistant replies as typed text, thinking, and tool blocks. DeepSeek's Anthropic-compatible route produces thinking blocks, but the OpenAI Chat adapter currently reads only `choices[0].delta.content`; it drops separate reasoning fields such as `reasoning_content`. It also sends the same `reasoning_effort` policy to every OpenAI-compatible provider, including `none` when thinking is switched off. OpenAI-compatible services do not share one thinking request dialect, and support can differ between models from the same provider.

## Goals

- Normalize documented reasoning response fields and inline `<think>` tags into the existing internal thinking block stream.
- Render reasoning increments in the existing collapsible thinking area and persist them through the existing conversation storage and archive format.
- Map thinking controls to documented provider request fields, avoiding unsupported fields and values.
- Make provider policy the default, with a small model-level override for documented model exceptions.
- Snapshot the effective non-secret policy for each reply so retries and follow-up actions use the same request semantics.
- Test streaming boundaries, request serialization, and persistence independently.

## Non-goals

- Add native OpenAI Responses or other new API protocols.
- Infer support from a model name, provider URL, or an arbitrary gateway's OpenAI-compatible label.
- Show reasoning that the upstream service does not return. Some first-party reasoning APIs expose effort and token usage without exposing raw reasoning text.
- Silently retry failed requests after dropping thinking parameters; that could change model behavior, cost, or the user's selected reasoning mode.

## Configuration and request mapping

Provider configuration owns the default thinking request dialect for that endpoint. A preset is added only where official provider/model documentation confirms it. Current examples show why that profile needs to carry the provider default: Alibaba Cloud Model Studio documents `enable_thinking` for Qwen mixed-thinking models; Z.ai documents `thinking.type` and `reasoning_effort` for GLM-5.3; Moonshot documents `reasoning_effort` and no `thinking` parameter for Kimi K3.1 Pro, while other Kimi model families use a different control. DeepSeek's existing Anthropic-compatible route retains its current mapping. Unverified providers and arbitrary gateways use the generic custom profile rather than a guessed vendor mapping.

The generic custom OpenAI-compatible preset uses `reasoning_effort` for explicit effort levels. Automatic effort omits the effort field. The generic preset does not send an off sentinel by default; `none`, `false`, and `{"type":"disabled"}` are emitted only when the selected provider policy explicitly documents that encoding.

Model profiles continue to declare whether thinking is supported, because the composer must decide whether to show thinking controls. A model may optionally override the provider default when its documented behavior differs, including always-on thinking, unsupported effort levels, or a different on/off encoding. Most models inherit the provider policy and require no extra configuration. Unknown or unsupported controls must not be presented as guaranteed to take effect.

Request policy is converted in the API adapter rather than leaking provider wire fields into chat state. The per-reply request snapshot records the resolved dialect, enabled/disabled behavior, effort value, and any model override, excluding credentials. Existing DeepSeek Anthropic-compatible requests keep their current protocol-specific `thinking` and effort behavior.

The request compatibility review must also confirm how each supported dialect treats output limits and reasoning tokens. Context budgeting must reserve reasoning capacity consistently with the selected model and endpoint, while respecting the provider's documented output token field. The work must not assume every service counts reasoning tokens identically.

## Response normalization and rendering

The OpenAI Chat SSE adapter accepts separate `delta.reasoning_content` fragments and maps them to the existing internal thinking block events. The supported response field list must be based on official provider documentation or captured contract fixtures; unknown response shapes are ignored rather than guessed.

Text deltas are also scanned for complete `<think>` and `</think>` markers. The scanner retains only a possible partial marker between stream chunks so a marker split across network frames is recognized without leaking marker characters into visible text. Text outside the tags stays in text blocks; enclosed text becomes thinking blocks. If a stream ends with an opening `<think>` and no closing tag, the remaining buffered content is flushed as thinking. An unmatched closing tag remains literal text. Empty deltas and usage-only chunks do not create blank content blocks. Each raw delta is normalized once; the adapter does not attempt to guess whether two different upstream fields contain duplicate text.

The normalized events continue through `applyEvent`, `ReplyArea`, and the existing IndexedDB persistence flow. Thinking content remains represented by `ReplyBlock` entries of type `thinking`, so no separate reasoning store or database migration is needed. Existing history import/export continues to map thinking blocks to its `THINK` fragment.

The contract only covers content a provider deliberately returns. For APIs that keep reasoning opaque, the interface may show the selected thinking mode and duration but cannot display the hidden reasoning tokens.

## Settings UI

Provider settings expose a thinking compatibility preset for configurable OpenAI-compatible providers, with a safe default and an explicit off-value policy. Built-in providers use their documented default preset. Existing Provider records without this setting receive a deterministic default during load; credentials and unrelated provider data remain unchanged.

Model editing retains the existing thinking capability checkbox and adds only an optional advanced override for exceptions. A typical model inherits its provider's request dialect. Model-level behavior must distinguish unsupported thinking from always-on thinking where the API documents that difference, so the composer does not promise a disable option that cannot work.

## Failure behavior

HTTP and stream errors continue to use the existing error presentation. A request rejected for an unsupported reasoning field is not automatically resent with a different body. The error remains retryable through the normal user flow after the provider or model compatibility setting is corrected. Missing reasoning fields are valid and result in ordinary text rendering; they do not fail the reply.

## Validation

- Adapter tests cover `reasoning_content` before and alongside text, multiple deltas, empty/usage-only chunks, and inline tags split across SSE chunks.
- Normalization tests assert that thinking tags are removed from answer text, each raw delta is mapped once, and content order remains stable.
- Request tests cover provider presets, the generic `reasoning_effort` default, automatic effort omission, each documented disable encoding, and model overrides.
- Persistence tests verify that a streamed reasoning block remains visible after saving/reloading a session and survives history export/import.
- Request snapshot tests verify that the resolved compatibility policy is retained without API credentials.
- Run the full type check, lint, and test suite after implementation.

## Documentation references

- DeepSeek Thinking Mode: https://api-docs.deepseek.com/guides/thinking_mode
- Alibaba Cloud Model Studio Deep Thinking: https://www.alibabacloud.com/help/en/model-studio/deep-thinking
- Z.ai GLM-5.3: https://docs.z.ai/guides/llm/glm-5.3
- Moonshot Thinking Models: https://platform.kimi.ai/docs/guide/use-thinking-models
- OpenAI Reasoning Models: https://developers.openai.com/api/docs/guides/reasoning
