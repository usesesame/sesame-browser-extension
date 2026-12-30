import { decodeBase64Url, encodeBase64Url } from '../shared/base64url'
import type { PasskeyAnswer, PasskeyOperation, PasskeyRequest } from '../protocol/passkey'
import {
  PASSKEY_ANSWER_EVENT, PASSKEY_CANCEL_EVENT, PASSKEY_REQUEST_EVENT, readEvent, sendEvent,
  type PasskeyPageAnswer,
} from './messages'

const ES256 = -7

export function offerPasskeys(): void {
  if (typeof PublicKeyCredential === 'undefined' || typeof CredentialsContainer === 'undefined') return
  const container = CredentialsContainer.prototype
  const browserCreate = container.create
  const browserGet = container.get

  container.create = async function create(options?: CredentialCreationOptions) {
    const passkey = creationRequest(options)
    const answer = passkey && await askSesame('passkey-create', passkey, options?.signal)
    return answer ? createdCredential(answer, options) : browserCreate.call(this, options)
  }
  container.get = async function get(options?: CredentialRequestOptions) {
    const passkey = signInRequest(options)
    const answer = passkey && await askSesame('passkey-use', passkey, options?.signal)
    return answer ? usedCredential(answer) : browserGet.call(this, options)
  }
  PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = async () => true
}

function askSesame(
  operation: PasskeyOperation,
  passkey: PasskeyRequest,
  signal?: AbortSignal | null,
): Promise<PasskeyAnswer | null> {
  if (signal?.aborted) return Promise.resolve(null)
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID()
    function finish() {
      document.removeEventListener(PASSKEY_ANSWER_EVENT, onAnswer)
      signal?.removeEventListener('abort', onAbort)
    }
    function onAnswer(event: Event) {
      const message = readEvent<PasskeyPageAnswer>(event)
      if (message?.id !== id) return
      finish()
      resolve(message.answer)
    }
    function onAbort() {
      finish()
      sendEvent(PASSKEY_CANCEL_EVENT, { id })
      reject(signal?.reason)
    }
    document.addEventListener(PASSKEY_ANSWER_EVENT, onAnswer)
    signal?.addEventListener('abort', onAbort, { once: true })
    if (sendEvent(PASSKEY_REQUEST_EVENT, { id, operation, passkey }).taken) return
    finish()
    resolve(null)
  })
}

function creationRequest(options?: CredentialCreationOptions): PasskeyRequest | null {
  try {
    const wanted = options?.publicKey
    if (!wanted || leftToTheBrowser(options)) return null
    if (wanted.authenticatorSelection?.authenticatorAttachment === 'cross-platform') return null
    if (wanted.extensions?.largeBlob?.support === 'required') return null
    const algorithms = Array.from(wanted.pubKeyCredParams)
    if (algorithms.length > 0 && !algorithms.some(({ type, alg }) => type === 'public-key' && alg === ES256)) return null
    return {
      rpId: wanted.rp.id ?? location.hostname,
      challenge: encoded(wanted.challenge),
      verify: wanted.authenticatorSelection?.userVerification !== 'discouraged',
      credentials: credentialIds(wanted.excludeCredentials),
      userHandle: encoded(wanted.user.id),
      username: String(wanted.user.name),
      displayName: String(wanted.user.displayName),
    }
  } catch {
    return null
  }
}

function signInRequest(options?: CredentialRequestOptions): PasskeyRequest | null {
  try {
    const wanted = options?.publicKey
    if (!wanted || leftToTheBrowser(options)) return null
    return {
      rpId: wanted.rpId ?? location.hostname,
      challenge: encoded(wanted.challenge),
      verify: wanted.userVerification !== 'discouraged',
      credentials: credentialIds(wanted.allowCredentials),
    }
  } catch {
    return null
  }
}

function leftToTheBrowser(options: object): boolean {
  const { mediation, publicKey } = options as CredentialRequestOptions & { publicKey: { hints?: string[] } }
  return mediation === 'conditional' || mediation === 'silent' || publicKey.hints?.[0] === 'security-key'
}

function credentialIds(list?: PublicKeyCredentialDescriptor[]): string[] {
  return Array.from(list ?? []).map(({ id }) => encoded(id))
}

function encoded(source: BufferSource): string {
  return encodeBase64Url(ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
    : new Uint8Array(source))
}

function lookLike<T extends object>(kind: { prototype: T }, values: Record<string, unknown>): T {
  const result = Object.create(kind.prototype) as T
  for (const [name, value] of Object.entries(values)) {
    Object.defineProperty(result, name, { value, enumerable: typeof value !== 'function' })
  }
  return result
}

function credential(answer: PasskeyAnswer, response: object, responseJson: object, extensions: object) {
  return lookLike(PublicKeyCredential, {
    id: answer.credentialId,
    rawId: decodeBase64Url(answer.credentialId).buffer,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response,
    getClientExtensionResults: () => extensions,
    toJSON: () => ({
      id: answer.credentialId,
      rawId: answer.credentialId,
      type: 'public-key',
      authenticatorAttachment: 'platform',
      response: responseJson,
      clientExtensionResults: extensions,
    }),
  })
}

function createdCredential(answer: PasskeyAnswer, options?: CredentialCreationOptions) {
  const json = {
    clientDataJSON: answer.clientData,
    authenticatorData: answer.authenticatorData,
    attestationObject: answer.attestation,
    publicKey: answer.publicKey,
    publicKeyAlgorithm: ES256,
    transports: ['internal'],
  }
  const response = lookLike(AuthenticatorAttestationResponse, {
    clientDataJSON: decodeBase64Url(answer.clientData).buffer,
    attestationObject: decodeBase64Url(answer.attestation!).buffer,
    getAuthenticatorData: () => decodeBase64Url(answer.authenticatorData).buffer,
    getPublicKey: () => decodeBase64Url(answer.publicKey!).buffer,
    getPublicKeyAlgorithm: () => ES256,
    getTransports: () => ['internal'],
    toJSON: () => json,
  })
  const extensions = options?.publicKey?.extensions?.credProps ? { credProps: { rk: true } } : {}
  return credential(answer, response, json, extensions)
}

function usedCredential(answer: PasskeyAnswer) {
  const json = {
    clientDataJSON: answer.clientData,
    authenticatorData: answer.authenticatorData,
    signature: answer.signature,
    userHandle: answer.userHandle,
  }
  const response = lookLike(AuthenticatorAssertionResponse, {
    clientDataJSON: decodeBase64Url(answer.clientData).buffer,
    authenticatorData: decodeBase64Url(answer.authenticatorData).buffer,
    signature: decodeBase64Url(answer.signature!).buffer,
    userHandle: decodeBase64Url(answer.userHandle!).buffer,
    toJSON: () => json,
  })
  return credential(answer, response, json, {})
}
