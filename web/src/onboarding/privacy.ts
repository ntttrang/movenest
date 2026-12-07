const PRIVACY_KEY = 'movenest.privacyAccepted'

export const PRIVACY_COPY =
  'Pose stays on this device. Video never uploads. Session scores sync only when you sign in.'

export function hasAcceptedPrivacy(
  storage: Pick<Storage, 'getItem'> = localStorage,
): boolean {
  try {
    return storage.getItem(PRIVACY_KEY) === '1'
  } catch {
    return false
  }
}

export function acceptPrivacy(
  storage: Pick<Storage, 'setItem'> = localStorage,
): void {
  try {
    storage.setItem(PRIVACY_KEY, '1')
  } catch {
    /* private mode */
  }
}
