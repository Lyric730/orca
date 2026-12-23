import type { OrchestrationDb } from './orchestration-db'
import { persistantRow, persistantRows } from './persistant-sql-rows'
import type { PersistantWork } from '../../../../shared/orchestration/persistant-work-board'

/** Enforce evidence, worker settlement, review, and decision requirements before completion. */
export function assertPersistantWorkCanComplete(db: OrchestrationDb, work: PersistantWork): void {
  // A Work link normally points at the lead dispatch. Helpers and follow-ups
  // are separate dispatch rows, so walk both lineage edges before evaluating
  // settlement and review evidence. UNION (rather than UNION ALL) also makes
  // this safe if a malformed graph contains a cycle.
  const dispatches = persistantRows<{
    id: string
    status: string
    start_options: string
    task_id: string | null
  }>(
    db,
    `WITH RECURSIVE work_dispatches(id) AS (
       SELECT p.dispatch_id FROM persistant_work_dispatches p WHERE p.work_id=?
       UNION
       SELECT child.id
       FROM dispatch_contexts child
       JOIN work_dispatches parent
         ON child.creator_dispatch_id=parent.id
         OR child.follow_up_of_dispatch_id=parent.id
     )
     SELECT d.id, d.status, COALESCE(w.start_options, '{}') AS start_options, d.task_id
     FROM dispatch_contexts d
     LEFT JOIN worker_dispatches w ON w.dispatch_id=d.id
     JOIN work_dispatches p ON p.id=d.id`,
    work.id
  )
  if (dispatches.length === 0) {
    throw new Error('Persistant work cannot complete without execution evidence')
  }
  if (
    dispatches.some((dispatch) => ['pending', 'dispatched', 'starting'].includes(dispatch.status))
  ) {
    throw new Error('Persistant work cannot complete while workers are still running')
  }
  if (dispatches.some((dispatch) => ['failed', 'circuit_broken'].includes(dispatch.status))) {
    throw new Error('Persistant work cannot complete while a worker has failed')
  }
  const asksForReview =
    /(?:review|independent|verify|\u590d\u6838|\u72ec\u7acb|\u5ba1\u67e5)/i.test(
      `${work.objective}\n${work.acceptance}`
    )
  if (
    asksForReview &&
    !dispatches.some((dispatch) => {
      try {
        return JSON.parse(dispatch.start_options).reviewBeforeDone === true
      } catch {
        return false
      }
    })
  ) {
    throw new Error('Persistant work cannot complete without an independent review')
  }
  const pendingDecision = persistantRow<{ id: string }>(
    db,
    `
    WITH RECURSIVE work_dispatches(id) AS (
      SELECT p.dispatch_id FROM persistant_work_dispatches p WHERE p.work_id=?
      UNION
      SELECT child.id
      FROM dispatch_contexts child
      JOIN work_dispatches parent
        ON child.creator_dispatch_id=parent.id
        OR child.follow_up_of_dispatch_id=parent.id
    )
    SELECT g.id
    FROM decision_gates g
    JOIN dispatch_contexts d ON d.task_id=g.task_id
    JOIN work_dispatches p ON p.id=d.id
    WHERE g.status='pending' LIMIT 1`,
    work.id
  )
  if (pendingDecision) {
    throw new Error('Persistant work cannot complete with an unresolved decision')
  }
}
