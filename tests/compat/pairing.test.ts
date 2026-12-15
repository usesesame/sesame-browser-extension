import { expect, it } from 'vitest'
import { pairingCommitment } from '../../src/platform/pairing'
import { PAIRED_PROTOCOL_VERSION } from '../../src/protocol/native'
import vectors from '../../contracts/browser/v10/vectors.json'

it('matches the desktop commitment for the two public keys in the pairing contract', async () => {
  expect(vectors.protocolVersion).toBe(PAIRED_PROTOCOL_VERSION)
  expect(await pairingCommitment(vectors.id, vectors.exchange)).toBe(vectors.commit)
  expect(await pairingCommitment(vectors.exchange, vectors.id)).not.toBe(vectors.commit)
})
