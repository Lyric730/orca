/**
 * Persistent Work should slow down before its decision inbox becomes another
 * coordination queue. A pending decision is an explicit human checkpoint, so
 * dispatching more write work past the checkpoint makes the eventual answer
 * harder to apply safely.
 */
export const PERSISTANT_PENDING_DECISION_LIMIT = 2

export function shouldPausePersistantDispatch(workId: string, pendingDecisions: number): boolean {
  return workId.length > 0 && pendingDecisions >= PERSISTANT_PENDING_DECISION_LIMIT
}
