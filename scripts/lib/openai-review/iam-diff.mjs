/**
 * Compare IAM statement lists. Used by the no-secret checks job and by unit tests
 * on fixtures. This module does not run cdk.
 */

function resourceList(statement) {
  const value = statement?.Resource ?? statement?.resource ?? []
  return (Array.isArray(value) ? value : [value]).map(String).sort()
}

function actionList(statement) {
  const value = statement?.Action ?? statement?.action ?? []
  return (Array.isArray(value) ? value : [value]).map(String).sort()
}

function keyOf(statement) {
  return `${actionList(statement).join(',')} ${resourceList(statement).join(',')}`
}

/** @param {any[]} before @param {any[]} after */
export function diffIamStatements(before, after) {
  const prior = new Map((before || []).map((statement) => [keyOf(statement), statement]))
  const next = new Map((after || []).map((statement) => [keyOf(statement), statement]))
  const added = []
  const removed = []
  for (const [key, statement] of next) {
    if (!prior.has(key)) added.push({ actions: actionList(statement), resources: resourceList(statement) })
  }
  for (const [key, statement] of prior) {
    if (!next.has(key)) removed.push({ actions: actionList(statement), resources: resourceList(statement) })
  }
  const widened = added.filter((statement) =>
    statement.actions.includes('*') || statement.resources.includes('*'),
  )
  return { added, removed, widened }
}
