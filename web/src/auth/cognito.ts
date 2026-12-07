import type { RuntimeConfig } from '../storage/config'

/**
 * Thin Cognito surface for day 2+.
 * Guest mode never calls these. After AWS deploy, wire aws-amplify/auth here
 * without changing SessionStore callers — swap the store instance at sign-in.
 */
export interface AuthSession {
  accessToken: string
  idToken: string
  familyId: string
  email: string
}

export interface AuthClient {
  signUp(email: string, password: string): Promise<void>
  confirmSignUp(email: string, code: string): Promise<void>
  signIn(email: string, password: string): Promise<AuthSession>
  signOut(): Promise<void>
  currentSession(): Promise<AuthSession | null>
  /** Recruiter demo family — credentials never hardcoded; loaded from /config or prompt. */
  signInDemo(email: string, password: string): Promise<AuthSession>
}

export class GuestAuthClient implements AuthClient {
  async signUp(): Promise<void> {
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

export function createAuthClient(config: RuntimeConfig): AuthClient {
  if (!config.userPoolId || !config.userPoolClientId) {
    return new GuestAuthClient()
  }
  // Amplify Auth adapter lands when aws-amplify is added post-deploy.
  // Keeping the interface stable avoids UI churn.
  return new GuestAuthClient()
}
