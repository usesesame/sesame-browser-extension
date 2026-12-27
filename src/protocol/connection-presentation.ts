import { SESAME_LINKS } from '../shared/links'

export const DESKTOP_RELEASES_URL = SESAME_LINKS.desktopReleases

export const CONNECTION_RESPONSE_TIMEOUT_MS = 9_000

export const SANDBOXED_BROWSER_NOTE = 'On Linux, use a browser from your distribution or its vendor instead of Snap or Flatpak.'

export type ConnectionAction = 'install' | 'update' | 'open-desktop' | 'reload' | 'pair' | 'retry' | 'none'

export type ConnectionStateName =
  | 'checking'
  | 'missing-host'
  | 'forbidden-host'
  | 'host-stopped'
  | 'desktop-closed'
  | 'desktop-locked'
  | 'incompatible'
  | 'timeout'
  | 'pairing'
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
  message: '',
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
    state: 'pairing',
    title: "This browser isn't paired",
    message: 'In desktop Settings, choose Browser, then Pair browser.',
    action: 'pair',
    actionLabel: 'Open pairing settings',
    canRetry: true,
  },
  'pairing-unconfirmed': {
    state: 'pairing',
    title: 'Sesame could not confirm the pairing',
    message: 'Check again or pair this browser again in settings.',
    action: 'pair',
    actionLabel: 'Open pairing settings',
    canRetry: true,
  },
  'pairing-locked': {
    state: 'desktop-locked',
    title: 'Sesame is locked',
    message: 'Unlock the desktop app to pair this browser.',
    action: 'open-desktop',
    actionLabel: 'Unlock Sesame',
    canRetry: true,
  },
  'host-not-found': {
    state: 'missing-host',
    title: 'Sesame desktop app not found',
    message: 'Install and open Sesame.',
    action: 'install',
    actionLabel: 'Get Sesame',
    canRetry: true,
  },
  'host-forbidden': {
    state: 'forbidden-host',
    title: 'Unrecognized extension',
    message: 'Install the extension linked from the Sesame website.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'host-exited': {
    state: 'host-stopped',
    title: 'Desktop disconnected',
    message: 'Reopen Sesame.',
    action: 'open-desktop',
    actionLabel: 'Open Sesame',
    canRetry: true,
  },
  'host-communication-failed': {
    state: 'host-stopped',
    title: 'Connection interrupted',
    message: 'Reopen Sesame.',
    action: 'open-desktop',
    actionLabel: 'Open Sesame',
    canRetry: true,
  },
  'host-disconnected': {
    state: 'host-stopped',
    title: 'Desktop disconnected',
    message: 'Reopen Sesame.',
    action: 'open-desktop',
    actionLabel: 'Open Sesame',
    canRetry: true,
  },
  'protocol-mismatch': {
    state: 'incompatible',
    title: 'Update needed',
    message: 'Use a desktop version that supports browser pairing.',
    action: 'update',
    actionLabel: 'Update Sesame',
    canRetry: true,
  },
  timeout: {
    state: 'timeout',
    title: 'Connection timed out',
    message: 'Keep Sesame open.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'desktop-unavailable': {
    state: 'desktop-closed',
    title: 'Sesame is not running',
    message: 'Open the desktop app to continue.',
    action: 'open-desktop',
    actionLabel: 'Open Sesame',
    canRetry: true,
  },
  'vault-locked': {
    state: 'desktop-locked',
    title: 'Sesame is locked',
    message: '',
    action: 'open-desktop',
    actionLabel: 'Unlock Sesame',
    canRetry: true,
  },
  'extension-response-timeout': {
    state: 'failed',
    title: 'Extension did not answer',
    message: 'Keep the popup open.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'extension-error': {
    state: 'failed',
    title: 'Extension connection failed',
    message: 'Reload the extension.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'request-mismatch': {
    state: 'failed',
    title: 'Unverified response',
    message: 'Nothing changed.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'unsafe-response': {
    state: 'failed',
    title: 'Response was blocked',
    message: 'Sesame blocked an unexpected reply.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'invalid-response': {
    state: 'failed',
    title: 'Invalid desktop response',
    message: 'Restart Sesame.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'host-rejected-request': {
    state: 'failed',
    title: 'Connection declined',
    message: 'Restart or update Sesame.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
  'host-unavailable': {
    state: 'failed',
    title: 'Desktop unavailable',
    message: 'Restart Sesame.',
    action: 'open-desktop',
    actionLabel: 'Open Sesame',
    canRetry: true,
  },
  'native-runtime-error': {
    state: 'failed',
    title: 'Browser connection failed',
    message: 'Make sure Sesame is open.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  },
}

export function presentConnection(code: string | undefined): ConnectionPresentation {
  if (code === 'ready' || code === 'connected') return READY_PRESENTATION
  return (code ? PRESENTATIONS[code] : undefined) ?? {
    state: 'failed',
    title: 'Connection failed',
    message: 'Make sure Sesame is open.',
    action: 'retry',
    actionLabel: 'Check again',
    canRetry: true,
  }
}
