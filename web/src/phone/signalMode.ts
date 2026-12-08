import { isCloudConfigured, type RuntimeConfig } from '../storage/config'

export type PhoneSignalMode = 'cloud' | 'local'

/**
 * Cloud `/pair` when Cognito and the API are configured.
 * Otherwise the laptop dev server (or preview) is the signaling point.
 */
export function phoneSignalMode(config: RuntimeConfig): PhoneSignalMode {
  return isCloudConfigured(config) ? 'cloud' : 'local'
}

/** Empty base URL means same-origin `/pair` on the laptop server. */
export function phoneSignalBaseUrl(config: RuntimeConfig): string {
  return phoneSignalMode(config) === 'cloud' ? config.apiBaseUrl : ''
}
