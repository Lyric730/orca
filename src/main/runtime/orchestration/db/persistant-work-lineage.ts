/** A Work's linked dispatches, every worker they started, their follow-ups and their retries. */
// UNION (not UNION ALL) keeps a malformed cyclic graph from recursing forever.
export const PERSISTANT_WORK_LINEAGE_CTE = `
  WITH RECURSIVE work_dispatches(id) AS (
    SELECT dispatch_id FROM persistant_work_dispatches WHERE work_id = ?
    UNION
    SELECT child.id
    FROM dispatch_contexts child
    JOIN work_dispatches parent
      ON child.creator_dispatch_id = parent.id
      OR child.follow_up_of_dispatch_id = parent.id
      OR child.retry_of_dispatch_id = parent.id
  )`

type DispatchAttempt = {
  id: string
  status: string
  task_id: string | null
  retry_of_dispatch_id: string | null
}

export function isFailedDispatch(dispatch: { status: string }): boolean {
  return dispatch.status === 'failed' || dispatch.status === 'circuit_broken'
}

/**
 * Drop failures that a later attempt at the same task replaced; `dispatches` is oldest first.
 * A follow-up is a new task, so it never clears the failure it follows.
 */
export function withoutRetriedFailures<T extends DispatchAttempt>(dispatches: T[]): T[] {
  const retried = new Set(dispatches.map((dispatch) => dispatch.retry_of_dispatch_id))
  // A worker that exited can be started afresh, which leaves no retry link, only the same task.
  const latestByTask = new Map(dispatches.map((dispatch) => [dispatch.task_id, dispatch.id]))
  return dispatches.filter(
    (dispatch) =>
      !isFailedDispatch(dispatch) ||
      (!retried.has(dispatch.id) &&
        (dispatch.task_id === null || latestByTask.get(dispatch.task_id) === dispatch.id))
  )
}
