const PRIVACY_KEY = 'movenest.privacyAccepted'

export const PRIVACY_COPY =
  'Pose stays on this device. Video never uploads. Session scores sync only when you sign in.'

function storageOrNull(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

export function hasAcceptedPrivacy(
  storage?: Pick<Storage, 'getItem'> | null,
): boolean {
  try {
    const s = storage === undefined ? storageOrNull() : storage
    if (!s) return false
    return s.getItem(PRIVACY_KEY) === '1'
  } catch {
    return false
  }
}

export function acceptPrivacy(
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const s = storage === undefined ? storageOrNull() : storage
    s?.setItem(PRIVACY_KEY, '1')
  } catch {
    /* private mode / blocked */
  }
}
