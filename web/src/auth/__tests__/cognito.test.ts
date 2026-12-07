import { describe, expect, it } from 'vitest'
import { createAuthClient, GuestAuthClient } from '../cognito'
import type { RuntimeConfig } from '../../storage/config'

const empty: RuntimeConfig = {
  apiBaseUrl: '',
  region: 'ap-southeast-1',
  userPoolId: '',
  userPoolClientId: '',
}

describe('createAuthClient', () => {
  it('returns GuestAuthClient when config.json is empty', () => {
    const client = createAuthClient(empty)
    expect(client).toBeInstanceOf(GuestAuthClient)
  })

  it('rejects sign-in in guest mode without throwing until called', async () => {
    const client = createAuthClient(empty)
    await expect(client.signIn('a@b.com', 'password1')).rejects.toThrow(
      /not configured/i,
    )
    await expect(client.currentSession()).resolves.toBeNull()
  })

  it('selects Amplify client when pool ids are present', () => {
    const client = createAuthClient({
      ...empty,
      apiBaseUrl: 'https://example.execute-api.amazonaws.com',
      userPoolId: 'ap-southeast-1_ABC',
      userPoolClientId: 'client123',
    })
    expect(client).not.toBeInstanceOf(GuestAuthClient)
  })
})
