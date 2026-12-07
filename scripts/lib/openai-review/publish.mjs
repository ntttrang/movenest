import {
  buildFileLineMaps,
  partitionFindingsForPublish,
  extractFingerprintsFromText,
  fingerprintMarker,
} from './diff-map.mjs'
import {
  COMMENT_MARKER,
  COMMENT_MARKER_SUPERSEDED,
  renderSummaryComment,
  renderInlineComment,
  renderSupersededBanner,
} from './render.mjs'

function isBotUser(user) {
  const login = user?.login || ''
  return Boolean(user?.type === 'Bot' || login.endsWith('[bot]'))
}

/**
 * @param {object} opts
 * @param {(pathname: string, init?: object) => Promise<any>} opts.gh
 */
export async function collectPostedFingerprints({
  gh,
  owner,
  repo,
  pullNumber,
}) {
  const fps = new Set()

  // Issue (conversation) comments
  let page = 1
  for (;;) {
    const data = await gh(
      `/repos/${owner}/${repo}/issues/${pullNumber}/comments?per_page=100&page=${page}`,
    )
    if (!Array.isArray(data) || data.length === 0) break
    for (const c of data) {
      for (const fp of extractFingerprintsFromText(c.body)) fps.add(fp)
    }
    if (data.length < 100) break
    page += 1
  }

  // Pull request review comments (inline)
  page = 1
  for (;;) {
    const data = await gh(
      `/repos/${owner}/${repo}/pulls/${pullNumber}/comments?per_page=100&page=${page}`,
    )
    if (!Array.isArray(data) || data.length === 0) break
    for (const c of data) {
      for (const fp of extractFingerprintsFromText(c.body)) fps.add(fp)
    }
    if (data.length < 100) break
    page += 1
  }

  return fps
}

export async function upsertSummaryComment({
  gh,
  owner,
  repo,
  issueNumber,
  body,
  headSha,
  notice = console.log,
}) {
  const comments = []
  let page = 1
  for (;;) {
    const data = await gh(
      `/repos/${owner}/${repo}/issues/${issueNumber}/comments?per_page=100&page=${page}`,
    )
    if (!Array.isArray(data) || data.length === 0) break
    comments.push(...data)
    if (data.length < 100) break
    page += 1
  }

  const botSummaries = comments
    .filter(
      (c) =>
        typeof c.body === 'string' &&
        c.body.includes(COMMENT_MARKER) &&
        isBotUser(c.user),
    )
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))

  const [primary, ...dupes] = botSummaries

  // Mark accidental duplicate summaries as superseded (do not delete history).
  for (const dupe of dupes) {
    await gh(`/repos/${owner}/${repo}/issues/comments/${dupe.id}`, {
      method: 'PATCH',
      body: {
        body: renderSupersededBanner(dupe.body, headSha),
      },
    })
    notice(`::notice::Marked duplicate summary #${dupe.id} as superseded`)
  }

  let previousHeadSha
  if (primary) {
    const m = /Head:\s*`([0-9a-f]{7,40})`/i.exec(primary.body || '')
    previousHeadSha = m?.[1]
    await gh(`/repos/${owner}/${repo}/issues/comments/${primary.id}`, {
      method: 'PATCH',
      body: { body },
    })
    notice(`::notice::Updated OpenAI summary comment #${primary.id}`)
    return { id: primary.id, previousHeadSha, created: false }
  }

  const created = await gh(`/repos/${owner}/${repo}/issues/${issueNumber}/comments`, {
    method: 'POST',
    body: { body },
  })
  notice('::notice::Posted new OpenAI summary comment')
  return { id: created?.id, previousHeadSha: undefined, created: true }
}

/**
 * Post a COMMENT review with inline notes. Falls back per-comment on rejection.
 */
export async function publishInlineReview({
  gh,
  owner,
  repo,
  pullNumber,
  commitId,
  inlineItems,
  notice = console.log,
}) {
  const reviewBody = [
    '## OpenAI inline review',
    '',
    `Posting **${inlineItems.length}** new inline finding(s) (event=COMMENT).`,
    '',
    '_Does not approve or request changes._',
  ].join('\n')

  if (inlineItems.length === 0) {
    return { posted: [], failed: [], reviewId: null }
  }

  const comments = inlineItems.map(({ finding, anchor, fingerprint }) => {
    const c = {
      path: anchor.path,
      side: 'RIGHT',
      line: anchor.line,
      body: renderInlineComment({ finding, fingerprint }),
    }
    if (anchor.start_line) {
      c.start_line = anchor.start_line
      c.start_side = 'RIGHT'
    }
    return c
  })

  try {
    const review = await gh(`/repos/${owner}/${repo}/pulls/${pullNumber}/reviews`, {
      method: 'POST',
      body: {
        commit_id: commitId,
        event: 'COMMENT',
        body: reviewBody,
        comments,
      },
    })
    notice(`::notice::Posted PR review #${review?.id} with ${comments.length} inline comment(s)`)
    return {
      posted: inlineItems,
      failed: [],
      reviewId: review?.id,
    }
  } catch (err) {
    notice(
      `::notice::Batch review failed (${err.message}); retrying inline comments one-by-one`,
    )
  }

  // Fallback: create an empty COMMENT review then reply? GitHub allows
  // single-comment reviews; try posting reviews with one comment each.
  const posted = []
  const failed = []
  for (const item of inlineItems) {
    const c = {
      path: item.anchor.path,
      side: 'RIGHT',
      line: item.anchor.line,
      body: renderInlineComment({
        finding: item.finding,
        fingerprint: item.fingerprint,
      }),
    }
    if (item.anchor.start_line) {
      c.start_line = item.anchor.start_line
      c.start_side = 'RIGHT'
    }
    try {
      await gh(`/repos/${owner}/${repo}/pulls/${pullNumber}/reviews`, {
        method: 'POST',
        body: {
          commit_id: commitId,
          event: 'COMMENT',
          body: `${fingerprintMarker(item.fingerprint)}\nInline finding: ${item.finding.title}`,
          comments: [c],
        },
      })
      posted.push(item)
    } catch (err) {
      failed.push({ item, error: err.message })
      notice(
        `::notice::Inline comment failed for ${item.anchor.path}:${item.anchor.line} — ${err.message}`,
      )
    }
  }
  return { posted, failed, reviewId: null }
}

/**
 * High-level publish: summary + inline review with dedupe / fallback.
 */
export async function publishReviewArtifacts(opts) {
  const {
    gh,
    owner,
    repo,
    pullNumber,
    commitId,
    files,
    checked,
    meta,
    notice = console.log,
  } = opts

  const fileLineMaps = buildFileLineMaps(files)
  const alreadyPosted = await collectPostedFingerprints({
    gh,
    owner,
    repo,
    pullNumber,
  })

  const { inline, outside, skippedDupes } = partitionFindingsForPublish(
    checked.findings,
    fileLineMaps,
    alreadyPosted,
  )

  const { posted, failed } = await publishInlineReview({
    gh,
    owner,
    repo,
    pullNumber,
    commitId,
    inlineItems: inline,
    notice,
  })

  for (const f of failed) {
    outside.push({
      finding: f.item.finding,
      reason: `GitHub rejected inline anchor: ${f.error}`,
      fingerprint: f.item.fingerprint,
    })
  }

  // Build summary with knowledge of previous head after upsert prep
  let body = renderSummaryComment({
    ...meta,
    summary: checked.summary,
    walkthrough: checked.walkthrough,
    sequenceNote: checked.sequenceNote,
    planConformance: checked.planConformance,
    findings: checked.findings,
    outsideFindings: outside,
    skippedDupes,
    stoppedNote: checked.stoppedNote,
    inlinePosted: posted.length,
  })

  const upsert = await upsertSummaryComment({
    gh,
    owner,
    repo,
    issueNumber: pullNumber,
    body,
    headSha: meta.headSha,
    notice,
  })

  if (upsert.previousHeadSha && upsert.previousHeadSha !== meta.headSha) {
    body = renderSummaryComment({
      ...meta,
      previousHeadSha: upsert.previousHeadSha,
      summary: checked.summary,
      walkthrough: checked.walkthrough,
      sequenceNote: checked.sequenceNote,
      planConformance: checked.planConformance,
      findings: checked.findings,
      outsideFindings: outside,
      skippedDupes,
      stoppedNote: checked.stoppedNote,
      inlinePosted: posted.length,
    })
    await gh(`/repos/${owner}/${repo}/issues/comments/${upsert.id}`, {
      method: 'PATCH',
      body: { body },
    })
  }

  return {
    inlinePosted: posted.length,
    outsideCount: outside.length,
    skippedDupes: skippedDupes.length,
    summaryCommentId: upsert.id,
    body,
  }
}

export { COMMENT_MARKER, COMMENT_MARKER_SUPERSEDED, partitionFindingsForPublish }
