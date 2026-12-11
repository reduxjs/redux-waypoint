import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { createActionLedger } from '../src/runtime/browser/action-ledger'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

test('a checkpoint settles every answer recorded before it and leaves later answers waiting', async () => {
  const ledger = createActionLedger(vi.fn())
  const first = ledger.recordAnswer()
  const second = ledger.recordAnswer()
  const checkpoint = ledger.checkpoint

  const settled = vi.fn()
  const later = ledger.recordAnswer().then(settled)
  ledger.settleThrough(checkpoint)
  await Promise.all([first, second])
  expect(settled).not.toHaveBeenCalled()

  ledger.settleThrough(ledger.checkpoint)
  await later
  expect(settled).toHaveBeenCalledOnce()
})

test('outstanding answers share one deferred check and can be checked again when a visit ends', async () => {
  const refresh = vi.fn()
  const ledger = createActionLedger(refresh)
  void ledger.recordAnswer()
  const checkpoint = ledger.checkpoint
  void ledger.recordAnswer()
  ledger.scheduleRefresh()

  await Promise.resolve()
  expect(refresh).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(refresh).toHaveBeenCalledOnce()

  ledger.settleThrough(checkpoint)
  ledger.scheduleRefresh()
  vi.runAllTimers()
  expect(refresh).toHaveBeenCalledTimes(2)
})

test('settling all answers suppresses a queued refresh and preserves the order of future answers', async () => {
  const refresh = vi.fn()
  const ledger = createActionLedger(refresh)
  const answer = ledger.recordAnswer()
  const oldCheckpoint = ledger.checkpoint

  ledger.settleAll()
  await answer
  vi.runAllTimers()
  expect(refresh).not.toHaveBeenCalled()

  const settled = vi.fn()
  const later = ledger.recordAnswer().then(settled)
  ledger.settleThrough(oldCheckpoint)
  await Promise.resolve()
  expect(settled).not.toHaveBeenCalled()

  ledger.settleAll()
  await later
  expect(settled).toHaveBeenCalledOnce()
})
