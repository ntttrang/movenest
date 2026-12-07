export interface RuntimeConfig {
  apiBaseUrl: string
  region: string
  userPoolId: string
  userPoolClientId: string
  demoFamilyHint?: string
}

const DEFAULT_CONFIG: RuntimeConfig = {
  apiBaseUrl: '',
  region: 'ap-southeast-1',
  userPoolId: '',
  userPoolClientId: '',
}

/**
 * Loads /config.json written by CDK BucketDeployment.
 * Missing or empty apiBaseUrl means guest/local-only mode.
 */
export async function loadRuntimeConfig(): Promise<RuntimeConfig> {
  try {
    const res = await fetch('/config.json', { cache: 'no-store' })
    if (!res.ok) return DEFAULT_CONFIG
    const data = (await res.json()) as Partial<RuntimeConfig>
    return { ...DEFAULT_CONFIG, ...data }
  } catch {
    return DEFAULT_CONFIG
  }
}

export function isCloudConfigured(config: RuntimeConfig): boolean {
  return Boolean(config.apiBaseUrl && config.userPoolId && config.userPoolClientId)
}
