import { describe, expect, it } from 'vitest'
import {
  PERSISTANT_PENDING_DECISION_LIMIT,
  shouldPausePersistantDispatch
} from './persistant-dispatch-policy'

describe('Persistent dispatch policy', () => {
  it('pauses a tracked work at the decision backlog limit', () => {
    expect(shouldPausePersistantDispatch('work:1', PERSISTANT_PENDING_DECISION_LIMIT - 1)).toBe(
      false
    )
    expect(shouldPausePersistantDispatch('work:1', PERSISTANT_PENDING_DECISION_LIMIT)).toBe(true)
    expect(shouldPausePersistantDispatch('work:1', PERSISTANT_PENDING_DECISION_LIMIT + 1)).toBe(
      true
    )
  })

  it('never changes the dispatch policy for untracked Orca runs', () => {
    expect(shouldPausePersistantDispatch('', 100)).toBe(false)
  })
})
