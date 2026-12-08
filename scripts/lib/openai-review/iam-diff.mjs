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

function effectOf(statement) {
  return String(statement?.Effect ?? statement?.effect ?? 'Allow')
}

function conditionKey(statement) {
  const value = statement?.Condition ?? statement?.condition
  return value ? JSON.stringify(value) : ''
}

function keyOf(statement) {
  return JSON.stringify({
    effect: effectOf(statement),
    actions: actionList(statement),
    resources: resourceList(statement),
    condition: conditionKey(statement),
  })
}

function snapshot(statement) {
  return {
    effect: effectOf(statement),
    actions: actionList(statement),
    resources: resourceList(statement),
  }
}

function hasWildcard(values) {
  return values.some((value) => value.includes('*'))
}

/** @param {any[]} before @param {any[]} after */
export function diffIamStatements(before, after) {
  const prior = new Map((before || []).map((statement) => [keyOf(statement), statement]))
  const next = new Map((after || []).map((statement) => [keyOf(statement), statement]))
  const added = []
  const removed = []
  for (const [key, statement] of next) {
    if (!prior.has(key)) added.push(snapshot(statement))
  }
  for (const [key, statement] of prior) {
    if (!next.has(key)) removed.push(snapshot(statement))
  }
  const widened = added.filter((statement) => {
    if (hasWildcard(statement.actions) || hasWildcard(statement.resources)) return true
    return removed.some(
      (old) =>
        old.effect !== 'Allow' &&
        statement.effect === 'Allow' &&
        old.actions.join(',') === statement.actions.join(',') &&
        old.resources.join(',') === statement.resources.join(','),
    )
  })
  return { added, removed, widened }
}
