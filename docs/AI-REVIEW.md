# AI PR review

MoveNest uses two complementary AI reviewers on pull requests to `main`:

1. **CodeRabbit** (GitHub App) — broad review + inline comments via [`.coderabbit.yaml`](../.coderabbit.yaml) and [`.github/workflows/coderabbit-trigger.yml`](../.github/workflows/coderabbit-trigger.yml).
2. **OpenAI PR reviewer** (Actions + owner API key) — second opinion focused on bugs, security, and [ROADMAP-PARITY.md](./ROADMAP-PARITY.md) plan conformance via [`.github/workflows/openai-pr-review.yml`](../.github/workflows/openai-pr-review.yml) and [`scripts/openai-pr-review.mjs`](../scripts/openai-pr-review.mjs).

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

## OpenAI PR reviewer

A GitHub Actions workflow calls the OpenAI **Responses API** with the PR diff (filtered + size-capped) and upserts **one** PR conversation comment (`<!-- openai-ai-review -->`) on each run instead of stacking comments. Inline review comments are intentionally not posted (unreliable line mapping on force-pushes / large refactors).

### Why not `openai/codex-action`

We verified the official [`openai/codex-action`](https://github.com/openai/codex-action) (latest main at `4aac6da…`, inputs include `openai-api-key`, `prompt` / `prompt-file`, `model`, `output-file`, `permission-profile`, `safety-strategy`, etc.). It runs a full **`codex exec` agent session**, not a PR-comment publisher. We would still need custom logic for draft/fork skips, diff filtering/truncation, comment upsert, `/ai-review` + `workflow_dispatch`, and a clean “no key → green skip” path — while also fighting write-access / bot gates and a heavier Codex + proxy install. A small Node script that only calls `/v1/responses` and the GitHub API is the better fit.

### Create an OpenAI API key (with a budget)

1. Sign in at [platform.openai.com](https://platform.openai.com/).
2. Open **Settings → Organization → Limits** (or **Billing → Usage limits**) and set a monthly budget / hard limit you are comfortable with (e.g. $5–$10 while evaluating).
3. Open **API keys** → **Create new secret key**. Name it something like `movenest-pr-review`. Copy the key once.

Prefer a project-scoped key if your org uses projects, and rotate it if it ever leaks from logs (this workflow does not print the key).

### Add the repo secret `OPENAI_API_KEY`

1. GitHub → **ntttrang/movenest** → **Settings → Secrets and variables → Actions**.
2. Under **Repository secrets**, click **New repository secret**.
3. Name: `OPENAI_API_KEY`
4. Value: paste the OpenAI key → **Add secret**.

Until this secret exists, the workflow **skips cleanly** with an Actions notice and the job stays green.

### Optional model override `OPENAI_REVIEW_MODEL`

1. Same **Settings → Secrets and variables → Actions** page → **Variables** tab.
2. **New repository variable**
3. Name: `OPENAI_REVIEW_MODEL`
4. Value: an OpenAI model id (examples below).

**Default (when the variable is unset):** `gpt-6.1-terra` — current cost-efficient coding-capable model for review-quality work ([models](https://developers.openai.com/api/docs/models), [pricing](https://developers.openai.com/api/docs/pricing)).

| Model | Rough fit | Approx. list price (short context) |
| --- | --- | --- |
| `gpt-6.1-terra` (default) | Coding-capable, good default | ~$1 / $5 per 1M input/output tokens |
| `gpt-6-luna` | Cheapest high-volume | ~$0.10 / $0.50 per 1M |
| `gpt-6.2-sol` | Higher quality everyday coding | ~$2 / $10 per 1M |

### Expected cost per review

The script caps the textual diff at **100 000 characters** (~25–35k tokens with instructions/decisions) and asks for a compact Markdown report (`max_output_tokens: 2500`).

- **Default `gpt-6.1-terra`:** typically about **$0.03–$0.10 per review** for a medium PR; large truncated diffs stay near the upper end.
- **`gpt-6-luna`:** often about **$0.005–$0.02 per review**.

Lockfiles, vendored MediaPipe/WASM, fixture JSON, `dist` / `cdk.out` / coverage, and common image/binary extensions are excluded from the prompt (aligned with `.coderabbit.yaml` path filters).

### Triggers

- Non-draft PRs to `main`: `opened`, `reopened`, `synchronize`, `ready_for_review` (same-repo only; **forks skipped**; never `pull_request_target`).
- Manual re-run: PR comment **`/ai-review`** from the repo **OWNER** (`issue_comment`).
- Actions UI: **OpenAI PR review** → **Run workflow** with a PR number (`workflow_dispatch`).

Permissions are minimal (`contents: read`, `pull-requests: write`). Concurrency is per PR with `cancel-in-progress`. Job timeout is 10 minutes. Reviewer tooling and `docs/ROADMAP-PARITY.md` decisions are checked out from the **default branch** (`main`); the PR diff is loaded only through the GitHub API and is never executed with the secret. Residual note: a collaborator with push access can still edit the workflow YAML on a same-repo branch (GitHub runs that YAML for same-repo `pull_request` events) — keep write access limited to trusted people.

### Disable the OpenAI reviewer

- Remove or empty the `OPENAI_API_KEY` secret (jobs skip green), or
- Disable/delete `.github/workflows/openai-pr-review.yml` under the Actions tab / in git.
