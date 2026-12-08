import { describe, expect, it } from 'vitest'
import type { RuntimeConfig } from '../../storage/config'
import { phoneSignalBaseUrl, phoneSignalMode } from '../signalMode'

function config(partial: Partial<RuntimeConfig>): RuntimeConfig {
  return {
    apiBaseUrl: '',
    region: 'ap-southeast-1',
    userPoolId: '',
    userPoolClientId: '',
    ...partial,
  }
}

describe('phone signal mode', () => {
  it('uses the laptop when the cloud is not configured', () => {
    const guest = config({})
    expect(phoneSignalMode(guest)).toBe('local')
    expect(phoneSignalBaseUrl(guest)).toBe('')
    const partial = config({ apiBaseUrl: 'https://api.example' })
    expect(phoneSignalMode(partial)).toBe('local')
    expect(phoneSignalBaseUrl(partial)).toBe('')
  })

  it('keeps the AWS routes when Cognito and the API are set', () => {
    const cloud = config({
      apiBaseUrl: 'https://api.example',
      userPoolId: 'pool',
      userPoolClientId: 'client',
    })
    expect(phoneSignalMode(cloud)).toBe('cloud')
    expect(phoneSignalBaseUrl(cloud)).toBe('https://api.example')
  })
})
