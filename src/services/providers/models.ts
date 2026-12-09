import { translate } from '../../i18n/index.js'
import { normalizeOpenAIApiKey, openAIApiUrl } from '../api/openaiConnection.js'

export type RemoteModel = {
  id: string
  contextLength?: number
}

export const fetchProviderModels = async (
  baseUrl: string,
  apiKey: string
): Promise<RemoteModel[]> => {
  const key = normalizeOpenAIApiKey(apiKey)
  if (!key || !baseUrl.trim()) {
    throw new Error(translate('providerConnectionRequired'))
  }
  let url: string
  try {
    url = openAIApiUrl(baseUrl, 'models')
  } catch {
    throw new Error(translate('providerInvalidBaseUrl'))
  }
  const response = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  })
  if (!response.ok) {
    const message =
      response.status === 401 || response.status === 403
        ? response.redirected
          ? 'providerModelsRedirected'
          : 'providerModelsUnauthorized'
        : 'providerModelsRequestFailed'
    throw new Error(translate(message, { status: response.status }))
  }
  const body = (await response.json()) as { data?: { id?: unknown }[] }
  return (body.data ?? [])
    .map((item) => (typeof item.id === 'string' ? { id: item.id } : null))
    .filter((item): item is RemoteModel => item !== null)
}
