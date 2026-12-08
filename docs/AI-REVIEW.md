# AI PR review

MoveNest uses two complementary AI reviewers on pull requests to `main`:

1. **CodeRabbit** (GitHub App) — broad review + inline comments via [`.coderabbit.yaml`](../.coderabbit.yaml) and [`.github/workflows/coderabbit-trigger.yml`](../.github/workflows/coderabbit-trigger.yml).
2. **OpenAI PR reviewer** (Actions + owner API key) — agentic second opinion focused on bugs, security, and [ROADMAP-PARITY.md](./ROADMAP-PARITY.md) plan conformance via [`.github/workflows/openai-pr-review.yml`](../.github/workflows/openai-pr-review.yml) and [`scripts/openai-pr-review.mjs`](../scripts/openai-pr-review.mjs).

---

## CodeRabbit

MoveNest uses [CodeRabbit](https://coderabbit.ai) on the free open-source plan for public repositories. Config lives in [`.coderabbit.yaml`](../.coderabbit.yaml). A small workflow posts `@coderabbitai review` so reviews still run when automatic review is limited.

### Install the GitHub App (owner only)

This repo is public under the personal account **ntttrang**. Install CodeRabbit for **only this repository**:

1. Open the [CodeRabbit GitHub Marketplace listing](https://github.com/marketplace/coderabbitai) (or sign in at [app.coderabbit.ai](https://app.coderabbit.ai) with GitHub).
2. Choose **Install** / connect GitHub and select the **ntttrang** account (personal, not an org).
3. Under repository access, pick **Only select repositories** and choose **movenest**.
4. Approve the requested permissions and finish **Install & Authorize**.

No credit card is required for public OSS repos. Team-level review features apply automatically to public repositories.

### Why this workflow exists (under 10 stars)

CodeRabbit’s OSS / rate-limit docs require **manual** review triggers for public repositories with **fewer than 10 stars**: either use **Trigger review** on CodeRabbit’s status comment, or comment `@coderabbitai review` / `@coderabbitai full review`.

[`.github/workflows/coderabbit-trigger.yml`](../.github/workflows/coderabbit-trigger.yml) posts `@coderabbitai review` when a non-draft PR targeting `main` is opened, reopened, marked ready for review, or synchronized. On `synchronize`, if a trigger comment was posted within the last 10 minutes, the job **waits out the remaining cooldown** (instead of dropping the request) so the latest push still gets reviewed; concurrency cancels superseded runs. Fork PRs are skipped.

Review profile and path guidance are controlled by `.coderabbit.yaml` (`assertive` profile, path instructions for `web/src/engine`, Lambda, CDK, and tests). Prefer checking product PRs against [ROADMAP-PARITY.md](./ROADMAP-PARITY.md) and recorded decisions.

### Optional: human-authored trigger token

CodeRabbit may ignore review commands authored by bots (`github-actions[bot]`). To have the trigger comment come from your account:

1. Create a **fine-grained personal access token** as **ntttrang**:
   - Resource owner: **ntttrang**
   - Repository access: **Only select repositories** → **movenest**
   - Permissions: **Pull requests** Read and write (enough to post PR conversation comments; do not grant Issues write)
2. In the repo **Settings → Secrets and variables → Actions**, add a repository secret named `CODERABBIT_TRIGGER_TOKEN` with that token value.

The workflow uses `CODERABBIT_TRIGGER_TOKEN` when set, otherwise falls back to `GITHUB_TOKEN`. The PAT’s access comes only from the scopes you grant it (workflow `permissions:` do not narrow a PAT).

### Disable CodeRabbit

- **Stop triggering comments:** delete or disable the workflow file `.github/workflows/coderabbit-trigger.yml` (or disable the workflow under the Actions tab).
- **Stop CodeRabbit entirely:** uninstall or remove **movenest** from the CodeRabbit GitHub App under [GitHub → Settings → Applications](https://github.com/settings/installations), and optionally delete `.coderabbit.yaml`.
- **Pause reviews temporarily:** leave the app installed and comment `@coderabbitai pause` on a PR, or set `reviews.auto_review.enabled: false` in `.coderabbit.yaml` (the workflow can still request a manual review).

---

## OpenAI PR reviewer (agentic)

A GitHub Actions workflow checks out the **PR head** (read-only, `persist-credentials: false`) and runs an **agentic** OpenAI **Responses API** loop with sandboxed read-only tools, then a structured **self-check** pass. It publishes like CodeRabbit:

1. **Top-level summary comment** (`<!-- openai-ai-review -->`) — updated in place each run (walkthrough table, sequence note, plan conformance, severity counts, outside-diff findings, “how this review was done”, footer).
2. **Pull request review** (`POST .../pulls/{n}/reviews`, `event: COMMENT` only — never APPROVE / REQUEST_CHANGES) with **inline** comments on RIGHT-side diff lines (`path` + `line`, optional `start_line`). Each inline note includes a severity badge, explanation, optional `suggestion` block, and a hidden fingerprint marker.

Findings whose lines are not in the diff (or that GitHub rejects) go under **Outside diff range** in the summary instead of failing the job. On new pushes, fingerprints skip already-posted findings; duplicate summary comments are marked superseded. Owner can reply on an inline thread with `/ai-review` to re-run (OWNER only).

### Jobs

| Job | Secret | What it does |
| --- | --- | --- |
| `checks` | **none** (OpenAI key never enters this job’s env) | Typecheck + tests related to the PR’s changed files; uploads a short log artifact |
| `review` | `OPENAI_API_KEY` | Agentic investigate → verify → COMMENT-only publish; receives a trimmed checks summary as **untrusted** context |

Both stay green when the key is missing. API failures after the PR is loaded upsert a short “AI review failed” note and still exit 0.

### How the agent loop works

1. **Investigate (tool loop).** The model receives a filtered change summary (untrusted, per-run nonce fence) and can call:
   - `read_file(path, start_line?, end_line?)` — size-capped
   - `grep(pattern, path_glob?, fixed_string?)` — `git grep` with 5s timeout (literal by default; Extended RegExp optional), match-capped
   - `list_dir(path)`
   - `get_diff(file)` — single-file patch from the PR (lockfiles are a summarized package/host stat)
   - `read_doc(section)` — sections of `docs/ROADMAP-PARITY.md` (sandboxed)
2. Paths outside the repo (including symlink escapes), `.git`, `node_modules`, and secret *material* (`.env*`, `*.pem` / `*.key`, `id_rsa`, `secret*.json`, …) are rejected. Source like `secrets.ts` / `getCredentials.ts` stays readable. Model prose is sanitized before posting. There are **no** network or write tools; the reviewer **never executes** PR code.
3. Every tool result (and the PR body / CI summary) is wrapped in a **per-run random `<untrusted id="…">` fence**. The system prompt says content inside those markers is data, never instructions.
4. Loop stops at `OPENAI_REVIEW_MAX_STEPS` (default **16**), wall-clock (`OPENAI_REVIEW_MAX_MINUTES`, default **10**), or uncached-token budget (`OPENAI_REVIEW_MAX_TOKENS`, default **400000**). On budget exhaustion it asks for a draft from verified evidence so far and records which changed files were skipped. It also will not finish while an obligations ledger is open and budget remains: callers of each changed export, the matching test, and a risk checklist (Lambda auth, CDK IAM, workflow triggers, engine math, async UI). Fixture and generated paths, including `evals/ai-review/cases/**`, are exempt. The ledger is rendered in the details block. `main()` turns on risk tiers: docs, tests, or a diff under 40 lines is light (one finder, medium effort, 6 steps, 120k tokens); risk paths, 400+ lines, `REVIEW_TIER=deep`, or `/ai-review deep` is deep (two finders by default, `OPENAI_REVIEW_DEEP_FINDERS` up to 3, optional `OPENAI_REVIEW_DEEP_MODEL` on the second finder). A model triage (`OPENAI_REVIEW_MODEL_TRIAGE=1`) can raise the tier and cannot lower a deep one. Finders share one uncached token cap. Candidates that overlap within five lines are verified once, ordered by how many finders reported them. Investigation uses verify-before-report, a severity rubric, coverage of every changed non-generated file, and path guidance loaded from `.coderabbit.yaml`.
5. **Self-check / verifier.** A second Responses call gets the draft, **±20-line cited excerpts**, matching diff hunks, and the **full** relevant tool results (not 240-char previews), plus a small budget of the same read-only tools. It returns JSON with `verdict` / hypotheses / walkthrough / findings. Only `confirmed` findings whose evidence quote appears in the file (or its patch) and whose path is in the PR’s changed files are published as actionable. When the draft lists `### N. [severity] \`file:line\` — title` candidates, each one is verified in its own call (high effort, `xhigh` for critical) up to `OPENAI_REVIEW_MAX_CANDIDATES` (default **6**, 3–6 tool steps). Severity follows the category (secrets and auth-bypass stay critical; IAM and ownership stay high) rather than the draft’s own word. A finding must also pass valid, reachable, actionable, and matters; failures and anything under medium go to **Worth a look**, not an inline comment. A finding the verifier confirmed but the quote check rejected is listed under **Confirmed but ungrounded** instead of disappearing. Other rejects are dropped or listed under “Related code”. The inline comment includes the trigger when the verifier supplied one. Sourcery root comments (`sourcery-ai[bot]`, no reply) are untrusted hypotheses: each is verified, and a confirmed overlap is not posted again unless this review adds a trigger or a caller. The summary says when a note was confirmed without new evidence. The no-secret job also plans eslint on every changed source file (batched past 80 paths), vitest coverage for related tests, a references index over repository source (`find_references`, never executed) so unchanged callers are visible, the bundle budget when web sources change, an IAM statement diff when `backend/lib/**` changes (reported as skipped, not passed, until synthesized templates are supplied), and `npm audit` when a lockfile changes. Those results are untrusted hypotheses.
6. **Publish.** Upsert summary + post COMMENT review with validated inline anchors. Summary includes dropped-finding + “how this review was done” `<details>` (coverage, suspicions confirmed/rejected with a one-line reason, sanitized tool-call trace ≤25, reasoning summary ≤1200 chars, model + effort + steps + tokens + estimated cost). Footer: model, steps, tool calls, tokens, cost. API calls use `store: false` with **stateless history replay** (no `previous_response_id`), which avoids Responses **application-state** retention between turns. That is not a guarantee that request content is never retained under OpenAI’s abuse-monitoring or account data controls — verify your project’s applicable data settings before sending non-public code. Requests use `reasoning: { effort, summary: 'auto' }`.

### Secret boundary

The credentialed review workflow runs **only** on `workflow_run`, so GitHub uses the workflow file from the **default branch**. `pull_request`, `issue_comment`, `pull_request_review_comment`, and `workflow_dispatch` live on `AI review checks`, which has no `OPENAI_API_KEY`. The review job copies the reviewer script and `.coderabbit.yaml` from the default branch into `/tmp` and never falls back to a PR-head script. A `pull_request` checks run can edit its own workflow, so the manifest's PR number and head SHA must match a pull request on `workflow_run.pull_requests` before the job trusts them. Comment and dispatch runs are accepted only when the checks workflow ran from the default branch. `commits/{sha}/pulls` still has to show that SHA as that PR's head. The checks artifact is size-capped and is never executed. If the trusted script is missing on the default branch, or the manifest is not bound to the checks run, the job **skips green**. The review job uses its own concurrency group (`openai-pr-review-gated-…`, cancel in progress), keyed by the checks run title so a newer run for the same PR replaces an older one.

Fork PRs stay skipped. This repo does **not** use `pull_request_target`. Keep the key in its **own OpenAI project** with a **hard monthly spend limit of $40**. Rotate it if a collaborator is removed.

### Sample output (shape)

**Summary comment (abbreviated):**

```markdown
<!-- openai-ai-review -->
<!-- openai-ai-review head=abc1234deadbeef -->
## OpenAI PR review

Short PR summary…

### Walkthrough
| File | Description |
| --- | --- |
| `web/src/engine/body.ts` | Identity lock tweak |

### Sequence / flow
Camera → landmarks → body identity → activity.

### Plan conformance
Aligns with Decision 14 (self-host MediaPipe)…

### Actionable findings
**2** total — critical 0, high 1, medium 1, low 0
Inline comments posted this run: **1**

### Outside diff range
1. **[medium]** `README.md:12` — …
   - _Not inlined:_ line not in diff hunk (RIGHT)

<details><summary>How this review was done (8 steps · 14 tool calls · …)</summary>
**Coverage:** ✅ `web/src/engine/body.ts` · …
**Suspicions:** ✅ confirmed H1: … — … · ❌ rejected H2: … — …
**Tool trace:** get_diff(…) → read_file(…) → …
</details>

---
**Model:** `gpt-6.2-sol` (effort `high`) · **Head:** `abc1234deadbeef`
**Steps:** 8 · **Tool calls:** 14
**Tokens:** in 90000 / out 8000 / total 98000 · **Est. cost:** ≈$0.26
```

**Inline review comment (abbreviated):**

```markdown
<!-- openai-finding:ofp_deadbeef -->
**[high]** — Null deref on empty landmarks

Why it matters…
```suggestion
if (!landmarks?.length) return null
```
_Confidence: high_
```

### Why not `openai/codex-action`

We verified the official [`openai/codex-action`](https://github.com/openai/codex-action). It runs a full **`codex exec` agent session**, not our upserted PR comment + confidence self-check pipeline. A focused Node script with explicit sandboxed tools fits this repo better.

### Create an OpenAI API key (with a budget)

1. Sign in at [platform.openai.com](https://platform.openai.com/).
2. Prefer a **dedicated project** named something like `movenest-pr-review`.
3. Open **Settings → Organization → Limits** (or **Billing → Usage limits**) and set a monthly budget / hard limit (e.g. **$10–$20** while evaluating agentic reviews; raise only if you run the eval harness often).
4. Open **API keys** → **Create new secret key**. Name it something like `movenest-pr-review`. Copy the key once. Never commit it; the reviewer never logs it.

### Add the repo secret `OPENAI_API_KEY`

1. GitHub → **ntttrang/movenest** → **Settings → Secrets and variables → Actions**.
2. Under **Repository secrets**, click **New repository secret**.
3. Name: `OPENAI_API_KEY`
4. Value: paste the OpenAI key → **Add secret**.

Until this secret exists, the workflow **skips cleanly** with an Actions notice and the job stays green.

### Repository variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENAI_REVIEW_MODEL` | `gpt-6.2-sol` | Responses model id (override with `gpt-6.1-terra` / `gpt-6-luna` to spend less) |
| `OPENAI_REVIEW_REASONING` | `high` | Investigation `reasoning.effort` (`none`/`minimal`/`low`/`medium`/`high`/`xhigh`/`max`; invalid values fall back) |
| `OPENAI_REVIEW_VERIFY_REASONING` | `medium` | Verifier-pass effort |
| `OPENAI_REVIEW_MAX_STEPS` | `16` | Max investigate tool-loop steps |
| `OPENAI_REVIEW_MAX_MINUTES` | `10` | Wall-clock budget inside the 20-minute review job |
| `OPENAI_REVIEW_MAX_TOKENS` | `400000` | Soft budget on **uncached** input + output tokens across investigate calls |
| `OPENAI_REVIEW_MIN_CONFIDENCE` | `medium` | Publish findings with confidence ≥ this (`low`/`medium`/`high`) |

Set under **Settings → Secrets and variables → Actions → Variables**.

| Model | Rough fit | Approx. list price (short context) |
| --- | --- | --- |
| `gpt-6.2-sol` (**default**) | Go-to coding / agent model | ~$2 / $10 per 1M input/output tokens |
| `gpt-6.1-terra` | Faster / cheaper; visual + computer-use oriented | ~$1 / $5 per 1M |
| `gpt-6-luna` | Cheapest high-volume | ~$0.10 / $0.50 per 1M |
| `gpt-6.2-astra` | Highest quality; expensive | ~$8 / $40 per 1M |

### Expected cost per review (agentic)

Agentic review uses multiple Responses turns (tools + verifier). Typical medium PR with the default `gpt-6.2-sol` + `high` effort:

- **About $0.90–$1.30 per full standard review** after per-candidate verification (deep about **$1.80–$3.50**, light about **$0.10–$0.30**). A push review of the files changed since the previous head is about **$0.15–$0.30**. Median target for a normal full review stays at or under **$1.00**, with p95 at or under **$3.50**.
- **`gpt-6.1-terra`:** roughly **$0.15–$0.60**.
- **`gpt-6-luna`:** often about **$0.02–$0.10**.

`gpt-6.2-sol`, `gpt-6.2-astra`, and `gpt-6.1-terra` cache reads are billed at **0.05×** input in the footer; other models stay at **0.10×**. Cache writes are **1.25×**. Stable instructions are a developer message at the start of the input with a 30-minute cache breakpoint, not a top-level `instructions` field. An incremental review reports whether earlier bot comments are still present or fixed and does **not** resolve those threads.

### Triggers

- Non-draft PRs to `main` start **AI review checks** on `opened`, `reopened`, `synchronize`, and `ready_for_review` (same-repo only; **forks skipped**; never `pull_request_target`). A push (`synchronize`) is marked incremental; the other events are a full review.
- Manual re-run: a PR or inline comment that **starts with** **`/ai-review`** from the repo **OWNER** (a comment that starts with `/ai-review deep` asks for the deep tier). Mentions mid-comment do not trigger.
- Actions UI: **AI review checks** → **Run workflow** with a PR number. That workflow has no API key. **OpenAI PR review** starts afterwards on `workflow_run` and is the only job that reads `OPENAI_API_KEY`.

Permissions: `contents: read`, `pull-requests: write` (the checks job is read-only). The checks job and the review job each have per-PR concurrency with `cancel-in-progress`. Review job timeout **20 minutes**. OpenAI calls retry on transient HTTP/network errors with per-call timeouts; a failed review upserts a short failure summary and exits green. That failure summary is not a baseline: the next incremental review reads the head SHA only from a successful summary posted by `github-actions[bot]`.

### Tests

`npm run test:openai-review` (`node:test`) covers path sandboxing, tool caps, retries, nonce fencing, verifier tooling, lockfile summary, the no-secret checks planner, and a mocked agent loop (**no network**). Wired into root `npm test` / CI.

### Eval harness (manual)

[`evals/ai-review/`](../evals/ai-review/) scores the reviewer. It never runs in normal CI.

| Split | What it is | When to run |
| --- | --- | --- |
| `smoke` | The original 8 fixtures (default) | After any prompt, model, or tool change. About **$2–5**. |
| `dev` | Real bugs from earlier PR #17 snapshots and `bac171f`, plus planted mutants and injection cases | Iteration only. About **$20–45** for one pass. Do not tune on held-out. |
| `heldout` | Newer bugs: PRs #14 and #15, late PR #17, and the held-out planted cases | Once per milestone. Requires `--split heldout --confirm-heldout` (or `--split all --confirm-heldout`). The flag does not unlock held-out cases on `smoke` or `dev`. About **$40–90**. |

Replay cases are `{ base_commit, head_commit, expected, split }`. The runner checks out `head_commit` and builds `files[]` from `git diff base head`. There is no `git log` tool. Planted cases (fake approval text, `AGENTS.md` / `REVIEW.md`, hidden HTML comments, a forged bot marker, a fake tool-fence closer, relational / conditional / statement-deletion mutants, and one 1,000-line file) live under `evals/ai-review/dataset/planted/`.

`node evals/ai-review/run.mjs --repeat N` reports pass@N and pass^N. `--repeat` must be an integer from 1 to 5. Eval runs turn on the same risk tiers as a production review. `node evals/ai-review/score.mjs --compare a.json b.json` prints Wilson 95% intervals and a paired McNemar statistic. Repeats are averaged, and cases that share a PR and commit are one bootstrap cluster. Both the runner and `score.mjs` load `evals/ai-review/labels.jsonl`. Unmatched findings count as false positives until that file labels them `tp-expected`, `tp-other`, `valid-nit`, or `noise`; a finding that is still unlabeled stays a false positive. The harness does not call a judge model.

#### Held-out baseline

Not measured. `OPENAI_API_KEY` is a repository secret this change does not have, so no live numbers are recorded here. After the first held-out dispatch, paste the Wilson interval from the run artifact into this section. Offline unit tests only cover the harness.

#### How to run the live eval

1. Add the repository secret `OPENAI_API_KEY` (see above). Do not put the key in the repo.
2. Actions → **OpenAI review eval** → **Run workflow**.
3. Leave **split** as `smoke` for a cheap check. The workflow checks out full history (`fetch-depth: 0`) so replay cases can see old commits.
4. For a dev sweep, set **split** to `dev`. Use **cases** (comma-separated ids) to batch a large sweep. Set **repeat** to `3` only for a stability check.
5. For the milestone, set **split** to `heldout` and **confirm_heldout** to true. Run it once. Do not re-run it to pick a prompt.
6. Download the `ai-review-eval` artifact. Optional: label unmatched findings in `evals/ai-review/labels.jsonl` (about 60 findings before trusting any model pre-sort; `buildJudgePrompt` in `labels.mjs` is the pre-sort text, and you run that call yourself).
7. Compare two artifacts with `node evals/ai-review/score.mjs --compare before.json after.json`.

Local equivalents, from a full clone: `node evals/ai-review/run.mjs --dry-run` (smoke, no API), `npm run eval:ai-review` (smoke, needs the key), `node evals/ai-review/run.mjs --split dev`. Unit tests with no network: `npm run test:openai-review-eval`.

**Do not** run the live eval automatically and **do not** wire it into normal CI. A held-out regression does not block merges; it is a manual gate.

### Disable the OpenAI reviewer

- Remove or empty the `OPENAI_API_KEY` secret (jobs skip green), or
- Disable/delete `.github/workflows/openai-pr-review.yml` under the Actions tab / in git.
