import { writeArchive } from './history/zipWriter.js'
import { openArchive, readEntry, skipEntry, type ArchiveEntry } from './history/zipReader.js'
import * as chatDb from './db.js'
import { enqueueBackupOperation } from './backup.js'
import { useChatStore, replaceHistory } from './store.js'
import type { Session, SessionGroup } from './types.js'
import { getStorageBackend } from '../storage/platform.js'
import type { ModelProfile, ModelProvider } from '../providers/types.js'
import { loadModels, replaceProviderData } from '../providers/storage.js'
import { useProviders } from '../providers/store.js'
import { DEFAULT_PROVIDERS } from '../providers/defaults.js'
import type { MemoryEntry } from '../memory/types.js'
import { isMemoryEntry, normalizeMemoryEntry } from '../memory/validation.js'
import { loadMemoryEntries, replaceMemoryData } from '../memory/db.js'
import { useMemoryStore } from '../memory/store.js'
import {
  backupPreferenceKeys,
  exportBackupPreferences,
  replaceBackupPreferences,
  reloadSettings,
} from '../settings.js'

const MANIFEST_PATH = 'app-backup.json'
const FORMAT_VERSION = 1

type BackupManifest = {
  format: 'chat-demo-app-backup'
  version: number
  createdAt: string
  credentialsIncluded: boolean
  sessions: Array<{ id: string; path: string }>
  attachments: Array<{ id: string; path: string; size: number; type: string }>
  groups: SessionGroup[]
  providers: ModelProvider[]
  models: ModelProfile[]
  memories: MemoryEntry[]
  preferences: Record<string, string>
}

export type AppBackupPreview = {
  sessionCount: number
  groupCount: number
  modelCount: number
  memoryCount: number
  attachmentCount: number
  attachmentBytes: number
  credentialsIncluded: boolean
  estimatedBytes: number
}

const jsonBlob = (value: unknown) =>
  new Blob([JSON.stringify(value)], { type: 'application/json;charset=utf-8' })

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const parseJson = async (entry: ArchiveEntry): Promise<unknown> => {
  try {
    return JSON.parse(await (await readEntry(entry)).text()) as unknown
  } catch {
    throw new Error('Backup contains invalid JSON.')
  }
}

const sessionPath = (id: string) => `sessions/${encodeURIComponent(id)}.json`
const attachmentPath = (id: string) => `attachments/${encodeURIComponent(id)}`

const validateSession = (value: unknown, expectedId: string): value is Session => {
  if (
    !isRecord(value) ||
    value.id !== expectedId ||
    typeof value.title !== 'string' ||
    typeof value.createdAt !== 'number' ||
    !Number.isFinite(value.createdAt) ||
    typeof value.updatedAt !== 'number' ||
    !Number.isFinite(value.updatedAt) ||
    !Array.isArray(value.messages) ||
    (value.rootMessageId !== undefined &&
      value.rootMessageId !== null &&
      typeof value.rootMessageId !== 'string')
  ) {
    return false
  }
  const messageIds = new Set<string>()
  for (const message of value.messages) {
    if (
      !isRecord(message) ||
      typeof message.id !== 'string' ||
      !message.id.trim() ||
      messageIds.has(message.id) ||
      (message.parentId !== undefined &&
        message.parentId !== null &&
        typeof message.parentId !== 'string') ||
      typeof message.createdAt !== 'number' ||
      !Number.isFinite(message.createdAt)
    ) {
      return false
    }
    messageIds.add(message.id)
    if (message.role === 'user') {
      if (typeof message.content !== 'string' || !Array.isArray(message.files)) {
        return false
      }
      if (
        message.files.some(
          (file) =>
            !isRecord(file) ||
            typeof file.id !== 'string' ||
            typeof file.name !== 'string' ||
            !Number.isSafeInteger(file.size) ||
            (file.size as number) < 0 ||
            typeof file.isImage !== 'boolean'
        )
      ) {
        return false
      }
    } else if (
      message.role !== 'assistant' ||
      !Array.isArray(message.blocks) ||
      message.blocks.some(
        (block) =>
          !isRecord(block) ||
          typeof block.type !== 'string' ||
          (block.type === 'text' &&
            (typeof block.text !== 'string' ||
              (block.isTemplate !== undefined && typeof block.isTemplate !== 'boolean')))
      )
    ) {
      return false
    }
  }
  return true
}

const safeSession = (session: Session): Session => ({
  ...session,
  messages: session.messages.map((message) => {
    if (message.role === 'user') {
      return { ...message, files: message.files.map((file) => ({ ...file, serverId: null })) }
    }
    if (message.requestSnapshot?.providerBaseUrlSnapshot) {
      const requestSnapshot = { ...message.requestSnapshot }
      delete requestSnapshot.providerBaseUrlSnapshot
      return { ...message, requestSnapshot }
    }
    return message
  }),
})

const safeProviders = (providers: ModelProvider[], includeCredentials: boolean) =>
  providers.map((provider) => {
    const preset = DEFAULT_PROVIDERS.find((item) => item.id === provider.id)
    return {
      ...provider,
      baseUrl: preset?.baseUrl ?? '',
      apiKey: includeCredentials ? provider.apiKey : '',
    }
  })

const validateManifest = (value: unknown): BackupManifest => {
  if (!isRecord(value) || value.format !== 'chat-demo-app-backup' || value.version !== FORMAT_VERSION) {
    throw new Error('Unsupported or invalid application backup format.')
  }
  const arrays = ['sessions', 'attachments', 'groups', 'providers', 'models', 'memories'] as const
  if (arrays.some((key) => !Array.isArray(value[key]))) {
    throw new Error('Backup manifest is incomplete.')
  }
  if (
    typeof value.credentialsIncluded !== 'boolean' ||
    !isRecord(value.preferences) ||
    Object.entries(value.preferences).some(
      ([key, preference]) =>
        ((!backupPreferenceKeys.includes(key) &&
          !key.startsWith('chat-demo:provider-enabled:')) ||
          typeof preference !== 'string')
    ) ||
    (!value.credentialsIncluded &&
      Object.keys(value.preferences).some((key) =>
        [
          'chat-demo:api-key',
          'chat-demo:search-api-key:anysearch',
          'chat-demo:search-api-key:firecrawl',
        ].includes(key)
      ))
  ) {
    throw new Error('Backup settings are invalid.')
  }
  const sessionItems = value.sessions as unknown[]
  const attachmentItems = value.attachments as unknown[]
  for (const item of sessionItems) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      !item.id.trim() ||
      item.path !== sessionPath(item.id)
    ) {
      throw new Error('Backup session index is invalid.')
    }
  }
  for (const item of attachmentItems) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      item.path !== attachmentPath(item.id) ||
      !Number.isSafeInteger(item.size) ||
      (item.size as number) < 0 ||
      typeof item.type !== 'string'
    ) {
      throw new Error('Backup attachment index is invalid.')
    }
  }
  return value as unknown as BackupManifest
}

const readManifest = async (file: File) => {
  const archive = await openArchive(file)
  if (!archive.paths.includes(MANIFEST_PATH)) {
    throw new Error('This ZIP is not a complete application backup.')
  }
  let manifest: BackupManifest | undefined
  const knownPaths = new Set([MANIFEST_PATH])
  const sessionEntries = new Map<string, string>()
  const attachmentEntries = new Map<string, { path: string; size: number; type: string }>()
  const attachmentPaths = new Map<string, { path: string; size: number; type: string }>()
  for await (const entry of archive.readEntries((path) => (path === MANIFEST_PATH ? -1 : 0))) {
    if (entry.path === MANIFEST_PATH) {
      manifest = validateManifest(await parseJson(entry))
      for (const session of manifest.sessions) {
        if (sessionEntries.has(session.path)) {
          throw new Error('Backup session IDs are duplicated.')
        }
        sessionEntries.set(session.path, session.id)
        knownPaths.add(session.path)
      }
      for (const attachment of manifest.attachments) {
        if (attachmentEntries.has(attachment.id)) {
          throw new Error('Backup attachment IDs are duplicated.')
        }
        attachmentEntries.set(attachment.id, attachment)
        attachmentPaths.set(attachment.path, attachment)
        knownPaths.add(attachment.path)
      }
      continue
    }
    if (!manifest || !knownPaths.has(entry.path)) {
      await skipEntry(entry)
      throw new Error('Backup contains an unexpected file.')
    }
    if (sessionEntries.has(entry.path)) {
      const value = await parseJson(entry)
      const id = sessionEntries.get(entry.path)
      if (typeof id !== 'string' || !validateSession(value, id)) {
        throw new Error('Backup contains an invalid conversation.')
      }
      continue
    }
    const attachment = attachmentPaths.get(entry.path)
    if (!attachment || attachment.size !== entry.size) {
      throw new Error('Backup attachment is missing or incomplete.')
    }
    await skipEntry(entry)
  }
  if (!manifest || sessionEntries.size !== manifest.sessions.length) {
    throw new Error('Backup manifest is incomplete.')
  }
  const expected = new Set([MANIFEST_PATH, ...sessionEntries.keys(), ...attachmentEntries.values()].map((item) => typeof item === 'string' ? item : item.path))
  if (expected.size !== archive.paths.length || archive.paths.some((path) => !expected.has(path))) {
    throw new Error('Backup file list does not match its manifest.')
  }
  validateRestoreData(manifest)
  return { archive, manifest }
}

const previewOf = (manifest: BackupManifest): AppBackupPreview => ({
  sessionCount: manifest.sessions.length,
  groupCount: manifest.groups.length,
  modelCount: manifest.models.length,
  memoryCount: manifest.memories.length,
  attachmentCount: manifest.attachments.length,
  attachmentBytes: manifest.attachments.reduce((total, attachment) => total + attachment.size, 0),
  credentialsIncluded: manifest.credentialsIncluded,
  estimatedBytes: manifest.attachments.reduce((total, attachment) => total + attachment.size, 0),
})

export const estimateAppBackupScope = async (
  includeAttachments: boolean,
  includeCredentials = false
) => {
  const [sessions, groups, models, memories] = await Promise.all([
    collectSessions(),
    chatDb.loadSessionGroups(),
    loadModels(),
    loadMemoryEntries(),
  ])
  const providers = useProviders.getState().providers
  const preferences = exportBackupPreferences(includeCredentials)
  const serializedSize = [
    sessions,
    groups,
    safeProviders(providers, includeCredentials),
    models,
    memories,
    preferences,
  ].reduce(
    (total, value) => total + jsonBlob(value).size,
    0
  )
  const attachmentSizes = new Map<string, number>()
  if (includeAttachments) {
    for (const session of sessions) {
      for (const message of session.messages) {
        if (message.role === 'user') {
          for (const file of message.files) {
            attachmentSizes.set(file.id, Math.max(attachmentSizes.get(file.id) ?? 0, file.size))
          }
        }
      }
    }
  }
  const attachmentCount = attachmentSizes.size
  const attachmentBytes = [...attachmentSizes.values()].reduce((total, size) => total + size, 0)
  const entryCount = 1 + sessions.length + attachmentCount
  return {
    sessionCount: sessions.length,
    groupCount: groups.length,
    modelCount: models.length,
    memoryCount: memories.length,
    attachmentCount,
    attachmentBytes,
    credentialsIncluded: includeCredentials,
    estimatedBytes: serializedSize + attachmentBytes + 22 + entryCount * 76,
  }
}

export const inspectAppBackup = async (file: File): Promise<AppBackupPreview> => {
  const { manifest } = await readManifest(file)
  return { ...previewOf(manifest), estimatedBytes: file.size }
}

const collectSessions = async () => {
  const { sessions, sessionCache } = useChatStore.getState()
  const records: Session[] = []
  for (const summary of sessions) {
    const session = Object.hasOwn(sessionCache, summary.id)
      ? sessionCache[summary.id]
      : await chatDb.loadSession(summary.id)
    if (!session) {
      throw new Error(`Conversation disappeared while backing up: ${summary.id}`)
    }
    records.push(safeSession({ ...session, ...summary }))
  }
  return records
}

const backupFileName = () => `chat-demo-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.zip`

export const exportAppBackup = (options: {
  includeAttachments: boolean
  includeCredentials: boolean
}) => enqueueBackupOperation(async () => {
  const [sessions, groups, models, memories] = await Promise.all([
    collectSessions(),
    chatDb.loadSessionGroups(),
    loadModels(),
    loadMemoryEntries(),
  ])
  const providers = useProviders.getState().providers
  const attachments: BackupManifest['attachments'] = []
  const entries: Array<{ name: string; blob: Blob }> = []
  for (const session of sessions) {
    entries.push({ name: sessionPath(session.id), blob: jsonBlob(session) })
  }
  if (options.includeAttachments) {
    const attachmentIds = new Set(
      sessions.flatMap((session) =>
        session.messages.flatMap((message) => (message.role === 'user' ? message.files.map((file) => file.id) : []))
      )
    )
    for (const id of attachmentIds) {
      const blob = await chatDb.loadFile(id)
      if (!blob) {
        continue
      }
      const path = attachmentPath(id)
      attachments.push({ id, path, size: blob.size, type: blob.type })
      entries.push({ name: path, blob })
    }
  }
  const manifest: BackupManifest = {
    format: 'chat-demo-app-backup',
    version: FORMAT_VERSION,
    createdAt: new Date().toISOString(),
    credentialsIncluded: options.includeCredentials,
    sessions: sessions.map((session) => ({ id: session.id, path: sessionPath(session.id) })),
    attachments,
    groups,
    providers: safeProviders(providers, options.includeCredentials),
    models,
    memories,
    preferences: exportBackupPreferences(options.includeCredentials),
  }
  entries.unshift({ name: MANIFEST_PATH, blob: jsonBlob(manifest) })
  const blob = await writeArchive(entries)
  return { name: backupFileName(), blob, preview: { ...previewOf(manifest), estimatedBytes: blob.size } }
})

type RecoveryState = {
  providers: ModelProvider[]
  models: ModelProfile[]
  memories: MemoryEntry[]
  preferences: Record<string, string>
}

const currentRecoveryState = async (): Promise<RecoveryState> => {
  const [models, memories] = await Promise.all([
    loadModels(),
    loadMemoryEntries(),
  ])
  const { providers } = useProviders.getState()
  const preferences = exportBackupPreferences(true)
  return { providers, models, memories, preferences }
}

const syncStores = (state: RecoveryState) => {
  const selected = state.preferences['chat-demo:selected-model']
  const enabledProviders = new Set(
    state.providers
      .filter((provider) => state.preferences[`chat-demo:provider-enabled:${provider.id}`] !== 'false' && provider.enabled)
      .map((provider) => provider.id)
  )
  const selectedModelId =
    (selected && state.models.some((model) => model.id === selected && enabledProviders.has(model.providerId))
      ? selected
      : state.models.find((model) => enabledProviders.has(model.providerId))?.id) ?? ''
  useProviders.setState({
    providers: state.providers,
    models: state.models,
    selectedModelId,
    ready: true,
    initError: null,
  })
  useMemoryStore.setState({
    entries: state.memories,
    enabled: state.preferences['chat-demo:memory-enabled'] !== 'false',
    ready: true,
  })
  reloadSettings()
}

const applyRecoveryState = async (state: RecoveryState) => {
  await replaceProviderData(state.providers, state.models)
  await replaceMemoryData(state.memories)
  replaceBackupPreferences(state.preferences)
  syncStores(state)
}

export const recoverInterruptedAppBackup = async () => {
  const saved = await chatDb.loadRecoveryJournal()
  if (!saved) {
    return
  }
  let recovery: RecoveryState
  try {
    recovery = JSON.parse(saved) as RecoveryState
    if (!Array.isArray(recovery.providers) || !Array.isArray(recovery.models) || !Array.isArray(recovery.memories)) {
      throw new Error('Backup recovery journal is invalid.')
    }
  } catch {
    throw new Error('An interrupted backup restore could not be recovered. Keep this device data intact and retry.')
  }
  await applyRecoveryState(recovery)
  await chatDb.saveRecoveryJournal(null)
}

const validateRestoreData = (manifest: BackupManifest) => {
  if (
    manifest.groups.some(
      (group) =>
        !isRecord(group) ||
        typeof group.id !== 'string' ||
        !group.id.trim() ||
        typeof group.name !== 'string' ||
        !group.name.trim() ||
        typeof group.createdAt !== 'number' ||
        !Number.isFinite(group.createdAt) ||
        (group.description !== undefined && typeof group.description !== 'string')
    ) ||
    manifest.providers.some(
      (provider) =>
        !isRecord(provider) ||
        typeof provider.id !== 'string' ||
        !provider.id.trim() ||
        typeof provider.name !== 'string' ||
        typeof provider.baseUrl !== 'string' ||
        typeof provider.apiKey !== 'string' ||
        typeof provider.enabled !== 'boolean' ||
        (provider.protocol !== 'deepseek-anthropic' && provider.protocol !== 'openai-chat')
    ) ||
    manifest.models.some(
      (model) =>
        !isRecord(model) ||
        typeof model.id !== 'string' ||
        !model.id.trim() ||
        typeof model.providerId !== 'string' ||
        typeof model.name !== 'string' ||
        typeof model.model !== 'string' ||
        typeof model.enabled !== 'boolean' ||
        !Array.isArray(model.capabilities)
    ) ||
    manifest.memories.some((entry) => !isMemoryEntry(entry))
  ) {
    throw new Error('Backup contains invalid application settings.')
  }
  const providerIds = new Set(manifest.providers.map((provider) => provider.id))
  if (providerIds.size !== manifest.providers.length) {
    throw new Error('Backup contains duplicate provider IDs.')
  }
  if (!manifest.credentialsIncluded && manifest.providers.some((provider) => provider.apiKey.trim())) {
    throw new Error('Backup contains credentials that were not declared in its manifest.')
  }
  if (manifest.models.some((model) => !providerIds.has(model.providerId))) {
    throw new Error('Backup model refers to a missing provider.')
  }
  if (new Set(manifest.models.map((model) => model.id)).size !== manifest.models.length) {
    throw new Error('Backup contains duplicate model IDs.')
  }
  if (new Set(manifest.memories.map((entry) => entry.id)).size !== manifest.memories.length) {
    throw new Error('Backup contains duplicate memory IDs.')
  }
  const ids = new Set<string>()
  for (const entry of manifest.memories) {
    normalizeMemoryEntry(entry)
  }
  for (const group of manifest.groups) {
    if (ids.has(group.id)) {
      throw new Error('Backup contains duplicate group IDs.')
    }
    ids.add(group.id)
  }
}

export const restoreAppBackup = async (
  file: File,
  onProgress?: (completed: number, total: number) => void
) => enqueueBackupOperation(async () => {
  const { manifest } = await readManifest(file)
  validateRestoreData(manifest)
  const safeRestoredProviders = safeProviders(manifest.providers, manifest.credentialsIncluded)
  const restored: RecoveryState = {
    providers: safeRestoredProviders,
    models: manifest.models,
    memories: manifest.memories,
    preferences: manifest.preferences,
  }
  const current = await currentRecoveryState()
  const platform = getStorageBackend()
  const archive = await openArchive(file)
  const pathToAttachment = new Map(manifest.attachments.map((item) => [item.path, item]))
  const pathToSession = new Map(manifest.sessions.map((item) => [item.path, item.id]))
  const totalEntries = manifest.sessions.length + manifest.attachments.length + 1
  let completedEntries = 0
  await replaceHistory(
    async () => {
      const { readEntries } = archive
      for await (const entry of readEntries((path) => (path === MANIFEST_PATH ? -1 : 0))) {
        if (entry.path === MANIFEST_PATH) {
          await skipEntry(entry)
        } else if (pathToSession.has(entry.path)) {
          const session = (await parseJson(entry)) as Session
          await chatDb.addStagingSession(safeSession(session))
        } else if (pathToAttachment.has(entry.path)) {
          const attachment = pathToAttachment.get(entry.path)
          if (!attachment) {
            throw new Error('Backup attachment is missing from its index.')
          }
          const blob = await readEntry(entry)
          if (blob.size !== attachment.size) {
            throw new Error('Backup attachment size does not match its index.')
          }
          await chatDb.saveStagingFiles([
            { id: attachment.id, blob: new Blob([blob], { type: attachment.type }) },
          ])
        } else {
          await skipEntry(entry)
          throw new Error('Backup contains an unexpected file.')
        }
        completedEntries++
        onProgress?.(completedEntries, totalEntries)
      }
    },
    {
      groups: manifest.groups,
      completeAppRestore: true,
      beforeCommit: async () => {
        await chatDb.saveRecoveryJournal(JSON.stringify(current))
        await applyRecoveryState(restored)
      },
      rollback: async () => {
        await applyRecoveryState(current)
        await chatDb.saveRecoveryJournal(null)
      },
    }
  )
  return { ...previewOf(manifest), platform }
})
