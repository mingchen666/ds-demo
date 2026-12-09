# Thinking Compatibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Normalize provider thinking output into live, persisted thinking blocks and serialize thinking controls with the documented provider/model request format.

**Architecture:** Add a typed thinking request profile to provider records, with optional model-level overrides for documented exceptions. Resolve and snapshot the effective profile when creating a reply; serialize it in the API adapter. Normalize `reasoning_content` and incremental `<think>` tags into the existing internal stream event protocol so rendering and storage keep using existing message blocks.

**Tech Stack:** TypeScript, React, Zustand, IndexedDB (`idb`), Node.js `node:test`, pnpm.

**Spec:** `docs/superpowers/specs/2026-11-20-thinking-compatibility-design.md`

## Global Constraints

- “A preset is added only where official provider/model documentation confirms it.”
- “Unverified providers and arbitrary gateways use the generic custom profile rather than a guessed vendor mapping.”
- “Automatic effort omits the effort field.”
- “The generic preset does not send an off sentinel by default; `none`, `false`, and `{"type":"disabled"}` are emitted only when the selected provider policy explicitly documents that encoding.”
- “Unknown or unsupported controls must not be presented as guaranteed to take effect.”
- “The adapter does not attempt to guess whether two different upstream fields contain duplicate text.”
- “No separate reasoning store or database migration is needed.”
- Never place API keys or credentials in request snapshots.
- Do not add native OpenAI Responses or another new protocol in this work.
- Do not retry a failed request after silently removing reasoning parameters.

---

## File structure

- `src/services/providers/types.ts` owns the serializable provider and model thinking policy types.
- `src/services/providers/defaults.ts` supplies only documentation-backed defaults for first-party provider records and the generic custom default.
- `src/services/providers/thinkingPolicy.ts` resolves the provider default and model override without inspecting model IDs or URLs.
- `src/services/providers/store.ts` normalizes old IndexedDB records and persists policy changes.
- `src/components/settings/ProvidersPanel.tsx` exposes provider defaults and optional model overrides.
- `src/services/api/adapters/openaiChat.ts` serializes request policy and normalizes OpenAI Chat SSE content.
- `src/services/api/adapters/thinkingTags.ts` parses inline thinking tags safely across text deltas.
- `src/services/chat/types.ts` records resolved policy in each reply's non-secret request snapshot.
- `src/services/chat/store.ts` resolves that snapshot once, passes it through requests, and keeps context reservations aligned with effective thinking behavior.
- `scripts/thinkingCompatibility.test.mjs` tests policy resolution, request mapping, tag parsing, and streamed thinking events.
- `scripts/history.test.mjs` adds a focused archive round-trip test for a thinking block.
- `src/i18n/zh.ts`, `src/i18n/en.ts`, `模块地图.md`, and `docs/上下文工程/模型能力与请求快照.md` document the UI and compatibility behavior.

## Task 1: Define and resolve provider/model thinking policy

**Files:**
- Modify: `src/services/providers/types.ts`
- Create: `src/services/providers/thinkingPolicy.ts`
- Create: `scripts/thinkingCompatibility.test.mjs`

**Interfaces:**
- `ThinkingRequestProfile` represents `reasoning-effort`, `enable-thinking`, `thinking-type`, and `always-on` modes, with an allowed off encoding and an optional map from UI effort labels to wire values.
- `ModelProvider.thinkingRequestProfile?: ThinkingRequestProfile` is the provider default.
- `ModelProfile.thinkingRequestOverride?: ThinkingRequestProfile` is optional and replaces that default for documented exceptions.
- `resolveThinkingRequestProfile(provider, model): ThinkingRequestProfile` returns the explicit model override, then explicit provider profile, then the generic custom profile.

- [ ] **Step 1: Write failing policy resolution tests**

Use the existing Node TypeScript test hook pattern and assert provider inheritance, model override priority, and the custom fallback:

```js
test('resolves model override before provider policy and custom fallback', () => {
  const provider = { id: 'p', protocol: 'openai-chat', thinkingRequestProfile: { mode: 'enable-thinking', off: 'false' } }
  const inherited = resolveThinkingRequestProfile(provider, { providerId: 'p' })
  assert.equal(inherited.mode, 'enable-thinking')

  const overridden = resolveThinkingRequestProfile(provider, {
    providerId: 'p',
    thinkingRequestOverride: { mode: 'always-on' },
  })
  assert.equal(overridden.mode, 'always-on')
  assert.deepEqual(resolveThinkingRequestProfile({ id: 'custom-provider' }, { providerId: 'custom-provider' }), {
    mode: 'reasoning-effort',
    off: 'omit',
  })
})
```

- [ ] **Step 2: Run the policy test and verify it fails**

Run: `node --test scripts/thinkingCompatibility.test.mjs`
Expected: FAIL because the policy types and resolver do not exist.

- [ ] **Step 3: Add policy types and pure resolver**

Define a discriminated union so invalid off values cannot be paired with a mode. For effort maps, use `Partial<Record<Exclude<ThinkingEffort, 'auto'>, string>>`. Export `resolveThinkingRequestProfile` from `thinkingPolicy.ts`; do not inspect provider names, base URLs, or model IDs in the resolver.

- [ ] **Step 4: Run the policy test and verify it passes**

Run: `node --test scripts/thinkingCompatibility.test.mjs`
Expected: PASS for inheritance, model override, and generic fallback.

- [ ] **Step 5: Commit the policy types and resolver**

```powershell
git add src/services/providers/types.ts src/services/providers/thinkingPolicy.ts scripts/thinkingCompatibility.test.mjs
git commit -m "feat: define thinking request profiles"
```

## Task 2: Persist defaults and expose settings

**Files:**
- Modify: `src/services/providers/defaults.ts`
- Modify: `src/services/providers/store.ts`
- Modify: `src/components/settings/ProvidersPanel.tsx`
- Modify: `src/components/settings/Settings.module.css` only if the new control needs a dedicated layout class
- Modify: `src/i18n/zh.ts`
- Modify: `src/i18n/en.ts`
- Test: `scripts/thinkingCompatibility.test.mjs`

**Interfaces:**
- Provider profiles use documented formats where the docs establish a provider default; the built-in custom provider defaults to `{ mode: 'reasoning-effort', off: 'omit' }`.
- Legacy provider records without `thinkingRequestProfile` are read as the safe generic profile and are saved only when other existing provider migration rules call for a write or when the user updates the setting.
- Legacy models without `thinkingRequestOverride` inherit their provider policy.

- [ ] **Step 1: Add failing normalization tests for missing policy fields**

Assert that old providers and models remain usable and resolve deterministically without altering their credentials:

```js
test('legacy provider records inherit the safe generic thinking profile', () => {
  const provider = { id: 'custom-provider', protocol: 'openai-chat', apiKey: 'test-key', baseUrl: '' }
  const profile = resolveThinkingRequestProfile(provider, { providerId: provider.id })
  assert.deepEqual(profile, { mode: 'reasoning-effort', off: 'omit' })
  assert.equal(provider.apiKey, 'test-key')
})
```

- [ ] **Step 2: Run the focused test and verify the normalization gap**

Run: `node --test scripts/thinkingCompatibility.test.mjs`
Expected: FAIL until legacy defaults are represented by the resolver and provider load path.

- [ ] **Step 3: Add safe built-in defaults and load normalization**

Add profiles to the relevant default provider records only where official docs support the provider default. Keep documented model exceptions on `DEFAULT_MODELS` or user-selected model overrides; do not assign all models from a family based on substring matching. Normalize the optional fields in `useProviders.initialize()` without changing API keys or existing capabilities.

- [ ] **Step 4: Add provider and model controls**

Add a provider-level select for the documented request profile and a model-level “inherit provider” / explicit override select in the model dialog. When “inherit provider” is selected, save `thinkingRequestOverride: undefined`. When a policy is always-on, do not present the UI as if the model can be switched off. Add translated labels in `zh.ts` and `en.ts` and keyboard-accessible labels to both controls.

- [ ] **Step 5: Run policy tests and TypeScript check**

Run: `node --test scripts/thinkingCompatibility.test.mjs`
Expected: PASS.

Run: `pnpm type`
Expected: PASS with no unused imports or missing translations.

- [ ] **Step 6: Commit provider settings and migrations**

```powershell
git add src/services/providers/defaults.ts src/services/providers/store.ts src/components/settings/ProvidersPanel.tsx src/components/settings/Settings.module.css src/i18n/zh.ts src/i18n/en.ts scripts/thinkingCompatibility.test.mjs
git commit -m "feat: configure provider thinking profiles"
```

## Task 3: Serialize documented thinking request fields

**Files:**
- Modify: `src/services/api/adapters/openaiChat.ts`
- Modify: `scripts/thinkingCompatibility.test.mjs`

**Interfaces:**
- Export `buildThinkingRequestFields(profile, enabled, effort): Record<string, unknown>` from `openaiChat.ts` or a focused `thinkingRequest.ts` module.
- `buildOpenAIChatRequest()` receives the resolved profile and merges only the profile's documented wire fields into the request body.

- [ ] **Step 1: Add failing body mapping tests**

Cover generic effort, automatic effort omission, off omission, explicit `none`, boolean thinking, nested thinking type, and always-on models:

```js
assert.deepEqual(buildThinkingRequestFields({ mode: 'reasoning-effort', off: 'omit' }, true, 'high'), {
  reasoning_effort: 'high',
})
assert.deepEqual(buildThinkingRequestFields({ mode: 'reasoning-effort', off: 'omit' }, true, 'auto'), {})
assert.deepEqual(buildThinkingRequestFields({ mode: 'reasoning-effort', off: 'omit' }, false), {})
assert.deepEqual(buildThinkingRequestFields({ mode: 'enable-thinking', off: 'false' }, false), {
  enable_thinking: false,
})
assert.deepEqual(buildThinkingRequestFields({ mode: 'thinking-type', off: 'disabled' }, true), {
  thinking: { type: 'enabled' },
})
```

- [ ] **Step 2: Run the focused adapter test and verify it fails**

Run: `node --test scripts/thinkingCompatibility.test.mjs`
Expected: FAIL because request fields are not built from a profile.

- [ ] **Step 3: Implement profile-based serialization**

Map only explicit policy modes to wire bodies. Map `auto` to no effort field; map UI effort values through the profile's `effortMap`; omit unknown or unsupported effort values. Preserve tools, image conversion, and standard fields.

- [ ] **Step 4: Remove unconditional `reasoning_effort: 'none'` behavior**

Change `buildOpenAIChatRequest()` so it no longer sends `none` unless the resolved profile declares `off: 'none'`. Add equivalent tests for an unsupported effort and for a profile override.

- [ ] **Step 5: Audit output token limit mapping**

Check official docs for each enabled profile's Chat Completions output-limit field. Preserve `max_tokens` where documented; add a provider/model limit-field mapping only when the docs require one. Do not infer support from the endpoint label.

- [ ] **Step 6: Run adapter tests and commit**

Run: `node --test scripts/thinkingCompatibility.test.mjs scripts/openaiTools.test.mjs`
Expected: PASS.

```powershell
git add src/services/api/adapters/openaiChat.ts scripts/thinkingCompatibility.test.mjs
git commit -m "feat: map thinking requests by provider profile"
```

## Task 4: Parse inline thinking tags across stream chunks

**Files:**
- Create: `src/services/api/adapters/thinkingTags.ts`
- Modify: `scripts/thinkingCompatibility.test.mjs`

**Interfaces:**
- `ThinkingTagParser.push(text: string, final?: boolean): { text: string; thinking: string }[]` returns ordered, non-empty fragments.
- The parser recognizes only `<think>` and `</think>`, buffers a suffix that could be a partial marker, and flushes an unclosed thinking section as thinking when `final` is true.

- [ ] **Step 1: Add tests for fragmented markers and ordering**

```js
const parser = new ThinkingTagParser()
assert.deepEqual(parser.push('answer <thi'), [{ type: 'text', text: 'answer ' }])
assert.deepEqual(parser.push('nk>reason'), [])
assert.deepEqual(parser.push('ing</think> tail', true), [
  { type: 'thinking', text: 'reasoning' },
  { type: 'text', text: ' tail' },
])
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run: `node --test scripts/thinkingCompatibility.test.mjs`
Expected: FAIL because `ThinkingTagParser` is not implemented.

- [ ] **Step 3: Implement the bounded marker buffer**

Retain only the longest suffix that could begin either marker. Emit ordinary text as soon as it cannot belong to a marker. On `final`, flush any unmatched suffix as literal text; if already inside a thinking section, flush its contents as thinking.

- [ ] **Step 4: Test unmatched close and unclosed open behavior**

Add assertions that `x</think>y` stays literal outside a thinking section, and `'<think>unfinished'` is emitted as thinking on final flush.

- [ ] **Step 5: Run focused parser tests and commit**

Run: `node --test scripts/thinkingCompatibility.test.mjs`
Expected: PASS.

```powershell
git add src/services/api/adapters/thinkingTags.ts scripts/thinkingCompatibility.test.mjs
git commit -m "feat: parse streaming think tags"
```

## Task 5: Normalize reasoning fields and tags into stream events

**Files:**
- Modify: `src/services/api/adapters/openaiChat.ts`
- Modify: `scripts/thinkingCompatibility.test.mjs`
- Modify: `scripts/openaiTools.test.mjs` if shared adapter coverage is clearer there

**Interfaces:**
- `readOpenAIChatEvents(response, signal)` continues yielding `MessageStreamEvent`.
- Separate `delta.reasoning_content` fragments become internal `thinking_delta` events; content strings pass through `ThinkingTagParser` and become ordered text or thinking events.

- [ ] **Step 1: Add SSE fixtures for reasoning-only and mixed chunks**

Assert event order for a `reasoning_content` chunk followed by a `content` chunk, multiple reasoning fragments, markers split across `content` chunks, and a final usage-only chunk with `choices: []`.

- [ ] **Step 2: Run the SSE test and verify the existing adapter loses reasoning**

Run: `node --test scripts/thinkingCompatibility.test.mjs`
Expected: FAIL because the current adapter ignores `reasoning_content` and treats tags as answer text.

- [ ] **Step 3: Emit canonical thinking and text block events**

Add a small event emitter in the adapter that allocates a fresh content block index whenever the fragment type changes. Close the final open block before `message_stop`. Parse the `reasoning_content` field only when it is a string; process `content` independently and do not content-match or de-duplicate across upstream fields.

- [ ] **Step 4: Keep usage-only chunks and reasoning-only replies valid**

Accept top-level usage even when `choices` is empty. Do not create an empty text block or message start solely to display a blank answer. Emit a message start when a real content or reasoning event arrives, then preserve current end/stop event behavior.

- [ ] **Step 5: Run adapter tests and commit**

Run: `node --test scripts/thinkingCompatibility.test.mjs scripts/openaiTools.test.mjs`
Expected: PASS, including existing tool-call, image, and usage behavior.

```powershell
git add src/services/api/adapters/openaiChat.ts scripts/thinkingCompatibility.test.mjs scripts/openaiTools.test.mjs
git commit -m "feat: stream provider reasoning blocks"
```

## Task 6: Snapshot policy and align chat flow

**Files:**
- Modify: `src/services/chat/types.ts`
- Modify: `src/services/chat/store.ts`
- Modify: `src/services/chat/context.ts`
- Modify: `src/components/chatInput/ChatInput.tsx` only if always-on models need a disabled toggle state
- Modify: `src/i18n/zh.ts`
- Modify: `src/i18n/en.ts`
- Test: `scripts/thinkingCompatibility.test.mjs`

**Interfaces:**
- `AssistantRequestSnapshot.thinkingRequestProfile?: ThinkingRequestProfile` stores the resolved non-secret policy.
- `createReply()` resolves the profile once and reuses the saved profile for reply retries/continuations; old snapshots without the field resolve using the existing provider/model configuration as a compatibility fallback.
- `streamOpenAIChatMessage()` receives the snapshot profile rather than inferring a dialect.

- [ ] **Step 1: Add a failing snapshot stability test**

Create a reply snapshot using one provider profile, change the provider's current profile, then assert that the existing reply snapshot retains the first resolved value and contains no API key.

- [ ] **Step 2: Run the snapshot test and verify it fails**

Run: `node --test scripts/thinkingCompatibility.test.mjs`
Expected: FAIL until reply snapshots include the resolved policy.

- [ ] **Step 3: Store and use the resolved policy**

Add the optional field to `AssistantRequestSnapshot`; resolve it in `createReply()`; pass it to the OpenAI adapter in the main stream path. Keep it out of unrelated requests that intentionally do not enable thinking (session-title and context-summary generation).

- [ ] **Step 4: Align thinking controls and context reservation**

For `always-on` profiles, show thinking capability without suggesting that the model can be switched off. Compute the context thinking reserve from effective support and request snapshot settings, including always-on models. Keep `auto` on the existing conservative reserve. Only change output-limit serialization if Task 3 verified a documented field difference.

- [ ] **Step 5: Run model control, request snapshot, and context tests**

Run: `node --test scripts/modelControls.test.mjs scripts/contextLength.test.mjs scripts/thinkingCompatibility.test.mjs`
Expected: PASS with existing effort menu behavior unchanged for normal profiles.

- [ ] **Step 6: Commit chat snapshot integration**

```powershell
git add src/services/chat/types.ts src/services/chat/store.ts src/services/chat/context.ts src/components/chatInput/ChatInput.tsx src/i18n/zh.ts src/i18n/en.ts scripts/thinkingCompatibility.test.mjs
git commit -m "feat: snapshot resolved thinking policy"
```

## Task 7: Verify storage and archive round trips

**Files:**
- Modify: `scripts/history.test.mjs`
- Inspect without changing unless a failure requires it: `src/services/chat/reply.ts`, `src/services/chat/types.ts`, `src/services/chat/history/toArchive.ts`, `src/services/chat/history/toLocal.ts`

**Interfaces:**
- Thinking remains a `ReplyBlock` with `type: 'thinking'`; no IndexedDB schema migration is introduced.
- DeepSeek ZIP conversion remains `thinking` block ↔ `THINK` fragment.

- [ ] **Step 1: Add a failed round-trip assertion**

Add a fixture with text, a thinking block, and trailing text. Export then import it and assert that the thinking text and block order are retained.

- [ ] **Step 2: Run history tests and verify the new assertion**

Run: `node --test scripts/history.test.mjs`
Expected: the new assertion passes with current conversion code; if it fails, fix only the conversion path that drops the thinking block and keep the archive schema version unchanged.

- [ ] **Step 3: Add a stream-to-reply integration assertion**

Feed the normalized events through `applyEvent()` and assert `reply.blocks` contains separate `thinking` and `text` blocks with accumulated fragment content.

- [ ] **Step 4: Run focused persistence tests and commit**

Run: `node --test scripts/history.test.mjs scripts/thinkingCompatibility.test.mjs`
Expected: PASS for typed blocks, archive import/export, and streamed accumulation.

```powershell
git add scripts/history.test.mjs scripts/thinkingCompatibility.test.mjs
git commit -m "test: preserve streamed thinking in history"
```

## Task 8: Update compatibility documentation and run final checks

**Files:**
- Modify: `模块地图.md`
- Modify: `docs/上下文工程/模型能力与请求快照.md`
- Modify: `docs/superpowers/specs/2026-11-20-thinking-compatibility-design.md` only if implementation reveals a design change

- [ ] **Step 1: Update the module map**

Document provider-level thinking policy, model-level documented exceptions, normalized `reasoning_content` / `<think>` handling, and the fact that APIs that do not return reasoning cannot display it.

- [ ] **Step 2: Update request snapshot documentation**

Replace the blanket claim that all OpenAI Chat models receive `reasoning_effort`/`none` with the profile-based behavior and custom-provider defaults. State which model/provider profiles were verified by official docs.

- [ ] **Step 3: Run full validation**

Run: `pnpm type`
Expected: PASS.

Run: `pnpm lint`
Expected: PASS.

Run: `node --test scripts/*.test.mjs`
Expected: all tests pass.

Run: `pnpm build`
Expected: production bundle completes successfully.

- [ ] **Step 4: Review the final diff and commit documentation**

Run: `git diff --check`
Expected: no whitespace errors.

```powershell
git add 模块地图.md docs/上下文工程/模型能力与请求快照.md
git commit -m "docs: document provider thinking compatibility"
```
