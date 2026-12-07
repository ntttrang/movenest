# AI PR review (CodeRabbit)

MoveNest uses [CodeRabbit](https://coderabbit.ai) on the free open-source plan for public repositories. Config lives in [`.coderabbit.yaml`](../.coderabbit.yaml). A small workflow posts `@coderabbitai review` so reviews still run when automatic review is limited.

## Install the GitHub App (owner only)

This repo is public under the personal account **ntttrang**. Install CodeRabbit for **only this repository**:

1. Open the [CodeRabbit GitHub Marketplace listing](https://github.com/marketplace/coderabbitai) (or sign in at [app.coderabbit.ai](https://app.coderabbit.ai) with GitHub).
2. Choose **Install** / connect GitHub and select the **ntttrang** account (personal, not an org).
3. Under repository access, pick **Only select repositories** and choose **movenest**.
4. Approve the requested permissions and finish **Install & Authorize**.

No credit card is required for public OSS repos. Team-level review features apply automatically to public repositories.

## Why this workflow exists (under 10 stars)

CodeRabbit’s OSS / rate-limit docs require **manual** review triggers for public repositories with **fewer than 10 stars**: either use **Trigger review** on CodeRabbit’s status comment, or comment `@coderabbitai review` / `@coderabbitai full review`.

[`.github/workflows/coderabbit-trigger.yml`](../.github/workflows/coderabbit-trigger.yml) posts `@coderabbitai review` when a non-draft PR targeting `main` is opened, reopened, marked ready for review, or synchronized. On `synchronize`, if a trigger comment was posted within the last 10 minutes, the job **waits out the remaining cooldown** (instead of dropping the request) so the latest push still gets reviewed; concurrency cancels superseded runs. Fork PRs are skipped.

Review profile and path guidance are controlled by `.coderabbit.yaml` (`assertive` profile, path instructions for `web/src/engine`, Lambda, CDK, and tests). Prefer checking product PRs against [ROADMAP-PARITY.md](./ROADMAP-PARITY.md) and recorded decisions.

## Optional: human-authored trigger token

CodeRabbit may ignore review commands authored by bots (`github-actions[bot]`). To have the trigger comment come from your account:

1. Create a **fine-grained personal access token** as **ntttrang**:
   - Resource owner: **ntttrang**
   - Repository access: **Only select repositories** → **movenest**
   - Permissions: **Pull requests** Read and write (enough to post PR conversation comments; do not grant Issues write)
2. In the repo **Settings → Secrets and variables → Actions**, add a repository secret named `CODERABBIT_TRIGGER_TOKEN` with that token value.

The workflow uses `CODERABBIT_TRIGGER_TOKEN` when set, otherwise falls back to `GITHUB_TOKEN`. The PAT’s access comes only from the scopes you grant it (workflow `permissions:` do not narrow a PAT).

## Disable

- **Stop triggering comments:** delete or disable the workflow file `.github/workflows/coderabbit-trigger.yml` (or disable the workflow under the Actions tab).
- **Stop CodeRabbit entirely:** uninstall or remove **movenest** from the CodeRabbit GitHub App under [GitHub → Settings → Applications](https://github.com/settings/installations), and optionally delete `.coderabbit.yaml`.
- **Pause reviews temporarily:** leave the app installed and comment `@coderabbitai pause` on a PR, or set `reviews.auto_review.enabled: false` in `.coderabbit.yaml` (the workflow can still request a manual review).
