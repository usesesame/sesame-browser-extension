import { SESAME_LINKS } from '../shared/links'

export const DESKTOP_RELEASES_URL = SESAME_LINKS.desktopReleases

export const CONNECTION_RESPONSE_TIMEOUT_MS = 9_000

export const SANDBOXED_BROWSER_NOTE = 'A browser installed as a Snap or Flatpak package cannot reach desktop apps, so use one installed from your system packages or from its vendor.'

export type ConnectionAction = 'install' | 'update' | 'open-desktop' | 'reload' | 'retry' | 'none'

export type ConnectionStateName =
  | 'checking'
  | 'missing-host'
  | 'forbidden-host'
  | 'host-stopped'
  | 'desktop-closed'
  | 'desktop-locked'
  | 'incompatible'
  | 'timeout'
  | 'failed'
  | 'ready'

export interface ConnectionPresentation {
  state: ConnectionStateName
  title: string
  message: string
  action: ConnectionAction
  actionLabel: string
  canRetry: boolean
}

export const CHECKING_PRESENTATION: ConnectionPresentation = {
  state: 'checking',
  title: 'Finding the desktop app',
  message: 'Checking the private connection on this device.',
  action: 'none',
  actionLabel: '',
  canRetry: false,
}

export const READY_PRESENTATION: ConnectionPresentation = {
  state: 'ready',
  title: 'Connected',
  message: '',
  action: 'none',
  actionLabel: '',
  canRetry: false,
}

const PRESENTATIONS: Record<string, ConnectionPresentation> = {
  'pairing-required': {
    state: 'failed',
    title: 'Unlock Sesame or pair this browser',
    message: 'Unlock your vault and check again. To pair, open Browser in desktop Settings, then open the extension options.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'host-not-found': {
    state: 'missing-host',
    title: 'Sesame desktop app not found',
    message: `Install Sesame for your desktop, then open it. Website access alone does not connect the desktop app. ${SANDBOXED_BROWSER_NOTE}`,
    action: 'install',
    actionLabel: 'Get Sesame',
    canRetry: true,
  },
  'host-forbidden': {
    state: 'forbidden-host',
    title: 'Sesame does not recognize this extension',
    message: 'Install the extension from the store listing that Sesame links to, then check again.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'host-exited': {
    state: 'host-stopped',
    title: 'Sesame stopped the connection',
    message: 'Open Sesame again. This extension reconnects automatically.',
    action: 'open-desktop',
    actionLabel: 'Open Sesame',
    canRetry: true,
  },
  'host-communication-failed': {
    state: 'host-stopped',
    title: 'Connection was interrupted',
    message: 'Open Sesame again. This extension reconnects automatically.',
    action: 'open-desktop',
    actionLabel: 'Open Sesame',
    canRetry: true,
  },
  'host-disconnected': {
    state: 'host-stopped',
    title: 'Sesame stopped the connection',
    message: 'Open Sesame again. This extension reconnects automatically.',
    action: 'open-desktop',
    actionLabel: 'Open Sesame',
    canRetry: true,
  },
  'protocol-mismatch': {
    state: 'incompatible',
    title: 'Update needed',
    message: 'This extension needs Sesame desktop 0.3.0 or later. Install the latest desktop app, then check again.',
    action: 'update',
    actionLabel: 'Update Sesame',
    canRetry: true,
  },
  timeout: {
    state: 'timeout',
    title: 'Sesame is taking too long',
    message: 'Keep the desktop app open, then check again.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'desktop-unavailable': {
    state: 'desktop-closed',
    title: 'Sesame is not running',
    message: 'The browser helper is installed, but the desktop app is not running.',
    action: 'open-desktop',
    actionLabel: 'Open Sesame',
    canRetry: true,
  },
  'vault-locked': {
    state: 'desktop-locked',
    title: 'Sesame is locked',
    message: 'Unlock Sesame to fill or create logins. Choosing any action brings Sesame forward.',
    action: 'open-desktop',
    actionLabel: 'Unlock Sesame',
    canRetry: true,
  },
  'extension-response-timeout': {
    state: 'failed',
    title: 'Extension did not answer',
    message: 'Keep this window open and check again.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'extension-error': {
    state: 'failed',
    title: 'Extension connection failed',
    message: 'Reload this extension and try again.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'request-mismatch': {
    state: 'failed',
    title: 'Response could not be verified',
    message: 'Nothing was changed. Check again.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'unsafe-response': {
    state: 'failed',
    title: 'Response was blocked',
    message: 'Sesame rejected an unexpected response to protect your vault.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'invalid-response': {
    state: 'failed',
    title: 'Desktop response was not understood',
    message: 'Restart Sesame and try again.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'host-rejected-request': {
    state: 'failed',
    title: 'Desktop helper declined the check',
    message: 'Update or restart Sesame and try again.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'host-unavailable': {
    state: 'failed',
    title: 'Desktop helper is unavailable',
    message: 'Open or restart Sesame, then check again.',
    action: 'open-desktop',
    actionLabel: 'Open Sesame',
    canRetry: true,
  },
  'native-runtime-error': {
    state: 'failed',
    title: 'Browser connection failed',
    message: 'Check that Sesame is open, then try again.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
}

export function presentConnection(code: string | undefined): ConnectionPresentation {
  if (code === 'ready' || code === 'connected') return READY_PRESENTATION
  return (code ? PRESENTATIONS[code] : undefined) ?? {
    state: 'failed',
    title: 'Connection needs attention',
    message: 'Check that Sesame is open, then try again.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  }
}
