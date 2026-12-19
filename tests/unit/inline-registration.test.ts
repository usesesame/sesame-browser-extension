import { describe, expect, it, vi } from 'vitest'
import { createInlineRegistrationSync } from '../../src/background/inline-registration'

describe('inline registration while permissions change', () => {
  it.each([true, false])('uses the latest grant of %s after an earlier read', async (enabled) => {
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    const result = (allowed: boolean) => ({ enabled: allowed, origins: allowed ? ['https://*/*'] : [] })
    const sync = vi.fn(async () => result(enabled)).mockImplementationOnce(async () => {
      await pending
      return result(!enabled)
    })
    const ensure = createInlineRegistrationSync(sync)
    const startup = ensure()
    const changed = ensure(true)
    const repeated = ensure(true)
    const policy = ensure()
    expect(sync).toHaveBeenCalledTimes(1)
    release()
    expect(await Promise.all([startup, changed, repeated, policy])).toEqual(Array(4).fill(enabled))
    expect(sync).toHaveBeenCalledTimes(2)
  })

  it('coalesces reads, retries once and recovers after an interruption', async () => {
    const sync = vi.fn(async () => ({ enabled: true, origins: ['https://*/*'] }))
      .mockRejectedValueOnce(new Error('interrupted')).mockRejectedValueOnce(new Error('unavailable'))
    const ensure = createInlineRegistrationSync(sync)
    expect(await Promise.all([ensure(), ensure()])).toEqual([false, false])
    expect(sync).toHaveBeenCalledTimes(2)
    expect(await ensure()).toBe(true)
  })
})
