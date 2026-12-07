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

1. **Top-level summary comment** (`<!-- openai-ai-review -->`) — updated in place each run (walkthrough table, sequence note, plan conformance, severity counts, outside-diff findings, footer).
2. **Pull request review** (`POST .../pulls/{n}/reviews`, `event: COMMENT` only — never APPROVE / REQUEST_CHANGES) with **inline** comments on RIGHT-side diff lines (`path` + `line`, optional `start_line`). Each inline note includes a severity badge, explanation, optional `suggestion` block, and a hidden fingerprint marker.

Findings whose lines are not in the diff (or that GitHub rejects) go under **Outside diff range** in the summary instead of failing the job. On new pushes, fingerprints skip already-posted findings; duplicate summary comments are marked superseded. Owner can reply on an inline thread with `/ai-review` to re-run (OWNER only).

### How the agent loop works

1. **Investigate (tool loop).** The model receives a filtered change summary (untrusted) and can call:
   - `read_file(path, start_line?, end_line?)` — size-capped
   - `grep(pattern, path_glob?, fixed_string?)` — `git grep` with 5s timeout (literal by default; Extended RegExp optional), match-capped
   - `list_dir(path)`
   - `get_diff(file)` — single-file patch from the PR
   - `read_doc(section)` — sections of `docs/ROADMAP-PARITY.md`
2. Paths outside the repo (including symlink escapes), `.git`, `node_modules`, `.env` / secrets-like names are rejected; model prose is sanitized before posting. There are **no** network or write tools; the reviewer **never executes** PR code (no shell, no `node` of repo entrypoints).
3. Loop stops at `OPENAI_REVIEW_MAX_STEPS` (default **15**), wall-clock (`OPENAI_REVIEW_MAX_MINUTES`, default **8**), or uncached-token budget (`OPENAI_REVIEW_MAX_TOKENS`, default **200000**). On budget exhaustion it asks for a draft from verified evidence so far. Investigation uses a hypothesis → evidence → verdict protocol with a severity rubric and `.coderabbit.yaml`-aligned path guidance.
4. **Self-check.** A second Responses call gets the draft, **±15-line cited excerpts**, and evidence previews; returns **JSON** with `verdict` / hypotheses / walkthrough / findings. Only `confirmed` findings with grounded evidence quotes are published (confidence ≥ `OPENAI_REVIEW_MIN_CONFIDENCE`, default **medium**).
5. **Publish.** Upsert summary + post COMMENT review with validated inline anchors. Summary includes dropped-finding + “how this review was done” `<details>` (coverage, hypotheses, tool trace, reasoning summary). Footer: model, steps, tool calls, tokens, cost. API calls use `store: false` with **stateless history replay** (no `previous_response_id`), so OpenAI does not retain PR content.

The workflow prefers the **runner script from the default branch** when present. That helps for `issue_comment` / `workflow_dispatch` (which already run the default-branch YAML). On `pull_request` / `pull_request_review_comment`, GitHub still evaluates the **workflow YAML from the PR**, so anyone with push access can edit this workflow and read `OPENAI_API_KEY`. Accepted residual risk for a write-access-only, budget-capped project secret (forks stay skipped; we avoid `pull_request_target`). Tools read the checked-out PR head via `REPO_ROOT`.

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

---
**Model:** `gpt-6.1-terra` · **Head:** `abc1234deadbeef`
**Steps:** 5 · **Tool calls:** 7
**Tokens:** in 42000 / out 3500 / total 45500 · **Est. cost:** ≈$0.06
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
2. Open **Settings → Organization → Limits** (or **Billing → Usage limits**) and set a monthly budget / hard limit (e.g. $10–$20 while evaluating agentic reviews).
3. Open **API keys** → **Create new secret key**. Name it something like `movenest-pr-review`. Copy the key once.

### Add the repo secret `OPENAI_API_KEY`

1. GitHub → **ntttrang/movenest** → **Settings → Secrets and variables → Actions**.
2. Under **Repository secrets**, click **New repository secret**.
3. Name: `OPENAI_API_KEY`
4. Value: paste the OpenAI key → **Add secret**.

Until this secret exists, the workflow **skips cleanly** with an Actions notice and the job stays green.

### Repository variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENAI_REVIEW_MODEL` | `gpt-6.1-terra` | Responses model id (set `gpt-6.2-sol` for higher-quality coding reviews) |
| `OPENAI_REVIEW_REASONING` | `medium` | `reasoning.effort` (`none`/`minimal`/`low`/`medium`/`high`/`xhigh`/`max`; invalid values fall back) |
| `OPENAI_REVIEW_MAX_STEPS` | `15` | Max investigate tool-loop steps |
| `OPENAI_REVIEW_MAX_MINUTES` | `8` | Wall-clock budget inside the 15-minute job |
| `OPENAI_REVIEW_MAX_TOKENS` | `200000` | Soft budget on **uncached** input + output tokens across investigate calls |
| `OPENAI_REVIEW_MIN_CONFIDENCE` | `medium` | Publish findings with confidence ≥ this (`low`/`medium`/`high`) |

Set under **Settings → Secrets and variables → Actions → Variables**.

| Model | Rough fit | Approx. list price (short context) |
| --- | --- | --- |
| `gpt-6.1-terra` (default) | Fast / efficient (visual + computer-use oriented); cheaper default | ~$1 / $5 per 1M input/output tokens |
| `gpt-6-luna` | Cheapest high-volume | ~$0.10 / $0.50 per 1M |
| `gpt-6.2-sol` | Recommended for coding / agent quality (set via `OPENAI_REVIEW_MODEL`) | ~$2 / $10 per 1M |

### Expected cost per review (agentic)

Agentic review uses multiple Responses turns (tools + self-check). Typical medium PR:

- **Default `gpt-6.1-terra`:** about **$0.15–$0.60 per review** (often ~50–150k total tokens depending on tool use). Large PRs near the token/step caps trend toward the high end (occasionally ~$0.80).
- **`gpt-6-luna`:** often about **$0.02–$0.10 per review**.

Lockfiles, vendored MediaPipe/WASM, fixture JSON, `dist` / `cdk.out` / coverage, and common image/binary extensions are excluded from the bulk diff map (aligned with `.coderabbit.yaml`).

### Triggers

- Non-draft PRs to `main`: `opened`, `reopened`, `synchronize`, `ready_for_review` (same-repo only; **forks skipped**; never `pull_request_target`).
- Manual re-run: PR / inline comment that **starts with** **`/ai-review`** from the repo **OWNER** only (mentions mid-comment do not trigger).
- Actions UI: **OpenAI PR review** → **Run workflow** with a PR number.

Permissions: `contents: read`, `pull-requests: write`. Concurrency per PR with `cancel-in-progress`. Job timeout **15 minutes**. OpenAI calls retry on transient HTTP/network errors with per-call timeouts; a failed review upserts a short failure summary and exits green.

### Tests

`npm run test:openai-review` (`node:test`) covers path sandboxing, tool caps, diff-line anchoring / fallback, fingerprints, and a mocked agent loop (no network). Wired into root `npm test` / CI.

### Disable the OpenAI reviewer

- Remove or empty the `OPENAI_API_KEY` secret (jobs skip green), or
- Disable/delete `.github/workflows/openai-pr-review.yml` under the Actions tab / in git.
