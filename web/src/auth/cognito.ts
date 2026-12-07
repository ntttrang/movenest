import type { RuntimeConfig } from '../storage/config'
import { isCloudConfigured } from '../storage/config'

/**
 * Thin Cognito surface. Guest mode never calls these.
 * When config.json has pool ids, Amplify Auth is configured and used.
 */
export interface AuthSession {
  accessToken: string
  idToken: string
  familyId: string
  email: string
}

export interface AuthClient {
  signUp(email: string, password: string): Promise<{ needsConfirmation: boolean }>
  confirmSignUp(email: string, code: string): Promise<void>
  signIn(email: string, password: string): Promise<AuthSession>
  signOut(): Promise<void>
  currentSession(): Promise<AuthSession | null>
  signInDemo(email: string, password: string): Promise<AuthSession>
}

export class GuestAuthClient implements AuthClient {
  async signUp(): Promise<{ needsConfirmation: boolean }> {
    throw new Error('Cloud auth is not configured. Deploy the backend (docs/SETUP-AWS.md).')
  }
  async confirmSignUp(): Promise<void> {
    throw new Error('Cloud auth is not configured.')
  }
  async signIn(): Promise<AuthSession> {
    throw new Error('Cloud auth is not configured.')
  }
  async signOut(): Promise<void> {}
  async currentSession(): Promise<AuthSession | null> {
    return null
  }
  async signInDemo(): Promise<AuthSession> {
    throw new Error('Demo family login requires a deployed Cognito user pool.')
  }
}

class AmplifyAuthClient implements AuthClient {
  constructor(private readonly config: RuntimeConfig) {}

  private async ensureConfigured(): Promise<typeof import('aws-amplify/auth')> {
    const { Amplify } = await import('aws-amplify')
    const auth = await import('aws-amplify/auth')
    Amplify.configure({
      Auth: {
        Cognito: {
          userPoolId: this.config.userPoolId,
          userPoolClientId: this.config.userPoolClientId,
        },
      },
    })
    return auth
  }

  async signUp(email: string, password: string) {
    const auth = await this.ensureConfigured()
    const result = await auth.signUp({
      username: email,
      password,
      options: { userAttributes: { email } },
    })
    return { needsConfirmation: !result.isSignUpComplete }
  }

  async confirmSignUp(email: string, code: string) {
    const auth = await this.ensureConfigured()
    await auth.confirmSignUp({ username: email, confirmationCode: code })
  }

  async signIn(email: string, password: string): Promise<AuthSession> {
    const auth = await this.ensureConfigured()
    await auth.signIn({ username: email, password })
    return this.readSession(auth, email)
  }

  async signOut() {
    const auth = await this.ensureConfigured()
    await auth.signOut()
  }

  async currentSession(): Promise<AuthSession | null> {
    try {
      const auth = await this.ensureConfigured()
      return await this.readSession(auth)
    } catch {
      return null
    }
  }

  async signInDemo(email: string, password: string): Promise<AuthSession> {
    return this.signIn(email, password)
  }

  private async readSession(
    auth: typeof import('aws-amplify/auth'),
    fallbackEmail?: string,
  ): Promise<AuthSession> {
    const session = await auth.fetchAuthSession()
    const idToken = session.tokens?.idToken?.toString()
    const accessToken = session.tokens?.accessToken?.toString()
    const payload = session.tokens?.idToken?.payload
    if (!idToken || !accessToken || !payload?.sub) {
      throw new Error('No Cognito session')
    }
    const email =
      (typeof payload.email === 'string' && payload.email) ||
      fallbackEmail ||
      ''
    return {
      idToken,
      accessToken,
      familyId: String(payload.sub),
      email,
    }
  }
}

export function createAuthClient(config: RuntimeConfig): AuthClient {
  if (!isCloudConfigured(config)) return new GuestAuthClient()
  return new AmplifyAuthClient(config)
}
