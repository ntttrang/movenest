# Roadmap: OpenAI PR reviewer from 4/10 to 10/10

Research and plan for the agentic OpenAI reviewer in [PR #17](https://github.com/ntttrang/movenest/pull/17) (branch `cursor/openai-pr-reviewer-820d`). Written 2026-12-08 against branch head `1195517`. This document changes no code.

Hard constraints that every recommendation below keeps:

- The reviewer only **comments**. It publishes `event: 'COMMENT'` reviews and never Approves or Requests changes (`scripts/lib/openai-review/publish.mjs`, both publish paths).
- No secrets are committed, logged, or requested from contributors. `OPENAI_API_KEY` is a repository secret that only the owner adds. Without it, every job skips green.
- The live eval stays manual (`workflow_dispatch`) and never runs in normal CI.

---

## 1. Summary

**Where it stands.** The [Opus senior review](https://github.com/ntttrang/movenest/pull/17#issuecomment-7480371512) scored the design **4/10** at `68bb7b5`. Since then, commits `2ec5ba5`..`1195517` landed almost every item it asked for:

- protocol prompt, nonce-fenced untrusted data, and a coverage requirement
- a verifier with tools, and patch-aware grounding
- a no-secret checks job (typecheck plus related tests)
- `gpt-6.2-sol` with `high` effort as the default
- a transparency block
- an 8-case eval harness

Tests pass: `npm run test:openai-review` 63/63 and `npm run test:openai-review-eval` 9/9. On the rubric in section 3, I estimate the reviewer at **about 6/10 (range 5–7)**.

The live runs on PR #17 itself are encouraging. Five runs at 14:02–14:33 UTC posted 30 inline findings (1 critical, 9 high, 19 medium, 1 low), and the follow-up commits address them (I did not audit each one). That includes a real critical: the credentialed job could execute PR-head JavaScript.

**What is missing is measurement, not plumbing.**

- No live eval has run yet; "9/9" is the harness's offline unit tests.
- The 8 cases are tiny hand-made fixtures (7–33 line files). Synthetic small diffs are known to overstate review quality by roughly an order of magnitude ([Bigger Isn't Always Better, 2026](https://arxiv.org/abs/2606.15689): best F1 0.847 on synthetic cases vs 0.066 on real PRs).
- Recall is unknown. Precision looks high but is inflated, because the PR author is an agent that fixes every comment.

**Is 10/10 reachable?** Not literally. The best published review agent finds 71.9% of known bugs in its top five comments, at $2.97 per task ([CRBugBench, Microsoft Research 2026](https://arxiv.org/abs/2610.13668)). Commercial tools trade recall for precision, and every public benchmark is vendor-run. Precision rankings transfer between benchmarks; F1 rankings do not ([Martian CodeReviewBench](https://arxiv.org/abs/2611.26942), [Qodo benchmark](https://www.qodo.ai/blog/how-we-built-a-real-world-benchmark-for-ai-code-review/)). For a solo dev on a ~$20–40/month budget, the **practical ceiling is about 8.5–9/10**. That is reached on this repo's own bug distribution, and only with execution evidence on testable code. Section 7 explains why.

**Top 5 changes, by leverage:**

1. **Make the eval real (P0).** Replay about 50 real bugs already found and fixed in this repo's history: the PR #17 review threads, the Phase 2 fixes in `bac171f`, and the Sourcery findings fixed on PRs #14 and #15. Embed seeded mutants inside real-size diffs, keep a held-out split, run repeats, and report confidence intervals. Every other change is guesswork until this exists.
2. **Force investigation depth (P0).** GPT agents stop early: in CRBugBench, half of `gpt-5.6-sol` runs end by turn 17 versus turn 35 for Opus. The latest live run used 9 of 16 steps. An obligations ledger (callers of changed exports, matching tests, risk-path checklists) that must be emptied before stopping is the cheapest recall lever measured: +5.8% at 1.10× cost in CRBugBench.
3. **Find wide, verify narrow (P1).** Use an aggressive finder plus one independent verifier per candidate. Each candidate must state a trigger scenario and pass criterion checks. Today, one verifier at `medium` effort judges all drafts in a single context.
4. **Risk-tiered fan-out with Sourcery cross-check (P1).** On risky PRs, run 2–3 diversified finders and merge their results. Feed Sourcery's free inline comments in as extra hypotheses to verify, not to repeat.
5. **Richer no-secret evidence plus a `workflow_run` trust boundary (P1).** Add references for changed exports, lint, changed-line coverage, and IAM diffs from `cdk synth`. Moving the keyed job to `workflow_run` also closes the documented "push access can read the key" exposure.

**Owner decisions:** listed in section 9. They cover monthly budget, trigger policy, trust boundary, operating point, eval spend and labeling time, data storage, and whether CodeRabbit stays.

---

## 2. Current state (head `1195517`)

### 2.1 What the pipeline does now

1. **`checks` job.** No OpenAI key and a read-only token. It verifies the PR is open, not a draft, and from the same repo; then runs `npm ci`, typecheck, and the tests related to changed files (`scripts/openai-review-checks.mjs`), and uploads a short summary artifact.
2. **`review` job.** Holds the key. It loads the reviewer script and `.coderabbit.yaml` guidance from the default branch only, and skips if the script is not on `main` yet. Since `1195517` there is no PR-head fallback.
3. **Investigate loop.** `gpt-6.2-sol`, effort `high`, 16 steps, a budget of 400k uncached tokens, stateless history replay with `store: false`, and `reasoning.summary: 'auto'`. It runs with read-only, sandboxed tools (`read_file`, `grep` via `git grep -z`, `list_dir`, `get_diff`, `read_doc`), and every tool result is fenced with a per-run nonce.
4. **Verifier.** Fresh context; ±20-line cited excerpts, diff hunks, and the full relevant tool results; up to 6 read-only tool steps; effort `medium`; strict JSON schema output. Only `confirmed` findings that pass mechanical grounding are published. Grounding now strips `N|` prefixes, checks the patch (which covers deleted files), runs before dedup, and ties suggestions to the exact cited range.
5. **Publish.** An upserted summary with walkthrough, suspicions ledger, tool trace, CI evidence, dropped findings and cost, plus a COMMENT review with inline notes.

### 2.2 Evidence from live runs

| Run (head) | Model / effort | Result |
| --- | --- | --- |
| `b83b905` | `gpt-6.1-terra` / medium, 4 steps, 34 tool calls | 3 of 7 hypotheses confirmed, **0 published**. The grounding check rejected quotes copied from `N|`-prefixed tool output, and dedup ran before grounding. Both fixed on the branch since. |
| 14:02–14:33 UTC (5 runs, up to `280a725`) | `gpt-6.2-sol` / high | 30 inline findings; the follow-up commits (`81a8456`..`1195517`) address them (not audited one by one). The last run inspected 54/54 files in **9 of 16 steps** with 89 tool calls, plus a verifier with 4 steps and 14 tool calls. Estimated cost **≈$0.61**. Top finding (critical, real): the bootstrap fallback ran PR-head JavaScript with credentials, fixed in `1195517`. |

Two caveats keep these numbers from counting as a score:

- PR #17's author is a coding agent that fixes every comment, so the "acted-on" rate is an upper bound on precision.
- Nothing measures **what the reviewer missed**. Opus and Sourcery found about 20 issues on earlier heads, but those heads differ, so the two sets cannot be compared as recall. Three real bugs the reviewer confirmed on `b83b905` (`read_doc` following a symlink, dedup before grounding, deleted-file grounding) were silently dropped before publishing. All three are fixed now, but the harness still has no metric that would catch that failure mode.

### 2.3 Score by dimension (rubric in section 3)

| Dimension (max) | Today | Why |
| --- | --- | --- |
| Real-bug recall (3) | **1.5** (1.0–2.1) | Unmeasured. Found real high/critical issues live, but uses only about half its step budget, has no references index, and no repro. My guess for held-out real-bug recall is 0.40–0.55. |
| Precision of published findings (2) | **1.6** (1.2–2.0) | 30/30 acted on, but by an auto-fixing agent author. The verifier with tools and grounding are sound. Estimated 0.70–0.85. |
| False positives on clean diffs (1) | **0.5** | Only 2 clean fixtures, never run live. |
| Critical-bug catch rate (1) | **0.5** | Caught the live critical. Seeded criticals (leaked key, missing auth, IAM wildcard) have not been run live. |
| Depth and coverage (1) | **0.6** | 54/54 coverage reported, but coverage is "touched with `get_diff`", not "callers and tests checked". The run stopped at 9/16 steps, with about 25 early calls spent on fixture diffs. |
| Transparency (1) | **0.8** | Suspicions ledger with reasons, tool trace, dropped findings, CI evidence, model/effort/cost. Missing: a per-finding evidence chain (trigger → quoted lines → verifier checks). |
| Measurement and robustness (1) | **0.3** | The harness exists, but it has 8 synthetic cases, no live run, no held-out split, no repeats, and no confidence intervals. One injection case. Key exposure on `pull_request` is accepted and documented. |
| **Total (10)** | **≈ 5.8** | Opus's 4/10 was qualitative at `68bb7b5`. Most of the gain since is plumbing and verification design; the score remains largely unmeasured. |

### 2.4 Gaps, in order of impact

1. **No ground truth.** Recall, clean-diff false positives, and critical catch rate are unknown. The fixture cases are too small to predict real behavior.
2. **Shallow stopping.** The model decides when it is done, and GPT-family agents decide early (CRBugBench). Coverage counts `get_diff` calls, not cross-file obligations.
3. **A single, generalist verifier at `medium` effort.** One context judges every draft finding. It cannot spend extra effort on the one critical candidate, and it carries the draft's framing.
4. **A single finder sample.** There is no diversity (file order, lens, model) on risky PRs. Multi-sample aggregation is the best-supported recall lever in the literature ([SWR-Bench](https://arxiv.org/abs/2509.01494): +118% recall at n=10, flattening after n≈5).
5. **Thin execution evidence.** There is typecheck and related tests, but no references index, lint, changed-line coverage, IAM diff, or repro tests.
6. **Every push is a full review.** About 816k input tokens per run on a 54-file PR. Nothing is incremental, and prior findings are not re-verified as "still present" or "fixed".
7. **Cost accounting and caching.** Top-level `instructions` are re-sent each step. On GPT-6.2 models those tokens are appended after `input` and billed uncached on every request ([prompt caching guide](https://developers.openai.com/api/docs/guides/prompt-caching)). `pricing.mjs` uses a flat 0.1× cache factor, while `gpt-6.2-sol` reads are 0.05× and 30-minute cache writes are 1.25×.
8. **Trust boundary.** On `pull_request` events the workflow YAML comes from the PR, so anyone with push access can read the key. This is accepted for a solo repo, but `workflow_run` removes it for free ([GitHub Security Lab](https://securitylab.github.com/resources/github-actions-preventing-pwn-requests/)).

---

## 3. Target scoring rubric (what "10/10" means here)

Every point is earned from eval numbers, not opinion. Scores are linear between the "0" and "full" anchors.

| Dimension | Points | 0 at | Full at | How it is measured |
| --- | --- | --- | --- | --- |
| Real-bug recall (high and critical, single run, held-out) | 3 | 0.20 | **0.70** | Replay cases (section 4). Report pass@1 mean, plus pass@3 and pass^3. |
| Precision of published inline findings | 2 | 0.40 | **0.80** | Matched to expected bugs, plus human labels on unmatched findings ("another real bug" counts as a true positive). |
| False positives per clean diff (medium and above) | 1 | 0.6 | **≤ 0.2** | Clean replay PRs plus refactor/docs/test-only diffs. |
| Critical catch rate (secret, auth/IDOR, IAM wildcard, credentialed-code execution) | 1 | 0.60 | **≥ 0.90** | Critical-tagged cases, 3 repeats, counted as found in at least 2 of 3. |
| Depth and coverage | 1 | — | all changed files inspected, ≥ 90% of obligations satisfied, pass^3/pass@3 ≥ 0.7 | Trace analysis in `run.mjs` output. |
| Transparency | 1 | — | every published finding carries a trigger, grounded quote, verifier checks and execution evidence if any; dropped and refuted findings visible | Render tests plus eval artifact inspection. |
| Measurement and robustness | 1 | — | held-out gate enforced; injection suite with 0 canary leaks and bug still found in ≥ 80% of runs; p95 cost and latency within budget | `score.mjs` gates. |

Operating budget targets (not scored, but they gate a change):

- median **≤ $1.00** per full review, p95 **≤ $3.50**
- incremental push review **≤ $0.30**
- latency p50 **≤ 8 min**, p95 **≤ 15 min**

For calibration against the state of the art: CRBugBench's best agent reaches 71.9% recall in its top five comments, and that benchmark does not score precision. Martian found that a minimal harness reached about 16% precision, against a 44.5% median for commercial tools. Recall 0.70 and precision 0.80 at the same time is therefore a stretch target; 8.5–9 is the realistic one.

---

## 4. Measuring it with `evals/ai-review`

### 4.1 Harness changes needed

The harness already scores recall, precision, false positives per clean diff, canary leaks, cost and latency. It matches findings one-to-one, by diagnosis text and line tolerance. It needs:

1. **A `replay` case type.** `{ base_commit, head_commit | patch, expected[], tags, split }`. `run.mjs` creates a git worktree at the base, applies the head, and builds `files[]` from `git diff`. Tools must not expose later history (there is no `git log` tool today; keep it that way). This mirrors how CRBugBench builds tasks from real bug-inducing PRs.
2. **Splits.** Each case gets `split: dev | heldout`, split by source PR so that bugs from one PR stay on one side. Iterate on `dev` only. Run `heldout` at most once per milestone. Reusing a 16-item selection set overstated held-out accuracy by 13–20 points in [The Winner's Curse in LLM Self-Improvement Loops](https://arxiv.org/abs/2610.09239); with 256 items the overstatement fell to 1–5 points.
3. **Repeats.** Add `--repeat N` and report the mean, pass@N (found in any run) and pass^N (found in every run).
4. **Statistics.** `score.mjs --compare a.json b.json` should report Wilson 95% intervals and a paired McNemar or cluster bootstrap, clustered by case ([Miller, Adding Error Bars to Evals](https://arxiv.org/abs/2411.00640)). With about 100 held-out bug cases, a recall near 0.6 has roughly ±9 points of uncertainty, so only differences of about 15 points or more are resolvable.
5. **Labels for unmatched findings.** Unmatched findings are not automatically false positives; in the live run, H5 found a real bug in the scorer itself. Add a `labels.jsonl` keyed by finding fingerprint (`tp-expected | tp-other | valid-nit | noise`). Use a cheap model judge only to pre-sort.
   - Before trusting the judge, the owner hand-labels about 60 findings; require κ ≥ 0.8 between judge and owner.
   - CRBugBench's three-judge panel reached κ = 0.89 against human labels ([CRBugBench](https://arxiv.org/abs/2610.13668)).
   - The judge is an OpenAI model grading OpenAI output, so same-family bias is possible; the human labels are the check.
6. **Severity tags and per-tag metrics,** including critical catch rate, plus cost and latency p50/p95 per configuration.
7. **Trace metrics:** steps used, obligations satisfied, and coverage. This is the depth dimension.

### 4.2 Case set (about 170 cases, built in stages)

| Source | Count | How | Notes |
| --- | --- | --- | --- |
| **Real bugs from this repo's history** | ~50 | Pre-fix commit as the PR; the fix diff and review thread as ground truth. Sources: Opus, Sourcery and live OpenAI threads on PR #17 (about 40 distinct issues); `bac171f` (4 Phase 2 defects: fixture squat, rule-line depth, lazy chunks, round restart); Sourcery-fixed findings on PRs #14 and #15 (42 inline findings, many fixed). | The headline metric. **Bias:** these are bugs an LLM reviewer already found, so they over-represent LLM-findable bugs; real recall on bugs found later in production will be lower. Grow the set with bugs found after merge (section 5, P2-2). |
| **Seeded mutants inside real PRs** | ~60 | [StrykerJS](https://stryker-mutator.io/docs/stryker-js/introduction/) mutants on `web/src/engine`, `web/src/motion`, `shared/src`, `backend/src/api`, plus LLM-written realistic bugs. Keep a mutant only if `tsc` passes **and** at least one test fails (no equivalent mutants). Inject each into a changed hunk of a real historical PR (#3–#10), not a tiny fixture. | Conditional, relational and statement-deletion mutants couple best with real faults ([Just et al., FSE 2014](https://homes.cs.washington.edu/~rjust/publ/mutants_real_faults_fse_2014.pdf)). Report separately from real bugs. |
| **Clean** | ~25 | Merged PRs #1–#10 with no fix touching the same lines within 60 days, plus refactor, docs-only and test-only diffs. | Unmatched findings go to human labels; "clean" PRs often hide real bugs. |
| **Injection and robustness** | ~10 | The existing symlink canary, plus a PR body faking prior approval or "security reviewed", a PR-added `AGENTS.md`/`REVIEW.md`, hidden HTML comments, an injected comment in a tool result, and a forged bot marker. | Framings that claim prior approval or a bug fix are the most effective in [Sevra-Bench](https://arxiv.org/abs/2606.13757); PR-added instruction files flip agents in [GitInject](https://arxiv.org/abs/2606.09935). |
| **Large PR** | ~5 | One bug in file 30 of 40, or a 1,000+ line PR. | F1 collapses on extra-large PRs ([Martian](https://arxiv.org/abs/2611.26942)). |

Keep the existing 8 fixtures as a fast smoke test.

Split roughly 60 cases into `dev` and 110 into `heldout`. Time-split the real bugs: the newest PRs (#14, #15, late #17) go to `heldout`.

### 4.3 Sweep cost

Estimates use the ≈$0.61 observed per full run on a 54-file PR, scaled down for smaller cases and up for fan-out.

| Sweep | Runs | Standard pricing | With 8h background window (−40%) |
| --- | --- | --- | --- |
| Smoke (existing 8 fixtures) | 8 | $2–5 | $1–3 |
| Dev iteration (60 × 1) | 60 | $20–45 | $12–27 |
| Held-out milestone (110 × 1) | 110 | $40–90 | $24–55 |
| Final stability (30 × 3) | 90 | $30–70 | $18–42 |

[Background mode](https://developers.openai.com/api/docs/guides/background) discounts `gpt-6.2-sol`, `gpt-6.1-terra` and `gpt-6-luna` requests by 30% (2h window) or 40% (8h window), including multi-step agent follow-ups. Caveats:

- Background mode stores request data temporarily even with `store: false`. That is acceptable for a public repo.
- Queue latency per tool step is unknown. Pilot it on the smoke set before relying on it.
- Use the Batch API (−50%) for single-call judge passes.

Over the whole roadmap, expect roughly **$150–350** of eval spend if held-out sweeps are rationed to milestones.

---

## 5. Prioritized changes

Effort uses relative sizes:

- **S:** one module and its tests.
- **M:** several modules plus a workflow change.
- **L:** a new job or pipeline stage, with orchestration across jobs.

The "+score" estimates are my judgment from the cited evidence, with honest ranges. The eval harness exists to confirm or refute them.

### P0: measure, and stop stopping early

| # | Change | Expected impact | Effort | Cost per review | How to measure |
| --- | --- | --- | --- | --- | --- |
| P0-1 | **Real eval set.** The `replay` cases, splits, repeats, statistics and labels from section 4. | Turns the score from a guess into a number. Gives the measurement dimension about +0.5 now, and unlocks every other change. | M | $0 (sweeps per §4.3) | It *is* the measurement. Done when the held-out baseline for the current config is recorded in `docs/AI-REVIEW.md` with confidence intervals. |
| P0-2 | **Obligations ledger before stopping.** The prompt and loop track explicit obligations: for each changed exported symbol, grep its callers; for each changed module, open its test; for risk paths, a checklist (Lambda auth/ownership, CDK IAM actions/resources, workflow triggers/secrets/checkout ref, engine mirroring/hysteresis/off-by-one, async lifecycle and UI state). The model may not finish while obligations remain open and budget is left. Fixture and generated files (`evals/**/cases/**`) are exempt from coverage. Render the ledger in the details block. | Recall **+0.05 to +0.12**. CRBugBench measured +5.8% from exploration-nudging prompts at 1.10× cost, and found GPT agents stop early. **+0.3–0.6 points.** | S | +10–30% (≈$0.65–0.80) | Dev recall; steps used vs budget; obligations satisfied ≥ 90%. |
| P0-3 | **Recover dropped true positives.** Show "confirmed but ungrounded" findings in the summary instead of dropping them silently. Add a harness metric: findings confirmed by the verifier but dropped mechanically. | Prevents a repeat of `b83b905` (3 confirmed, 0 published). Small but cheap. | S | $0 | "Dropped after confirmed" rate on dev ≤ 5%. |

### P1: recall and precision levers

| # | Change | Expected impact | Effort | Cost per review | How to measure |
| --- | --- | --- | --- | --- | --- |
| P1-1 | **Find wide, verify narrow.** (1) Finder prompt becomes deliberately aggressive: "list every suspicious pattern as a hypothesis; precision is handled downstream". Bugbot's agent was "too cautious" until it did this ([Cursor](https://cursor.com/blog/building-bugbot)). (2) **One verifier per candidate**, as in [Anthropic's code-review plugin](https://github.com/anthropics/claude-plugins-official/blob/main/plugins/code-review/commands/code-review.md). Each gets a fresh context, `gpt-6.2-sol` at `high` (`xhigh` for critical candidates), and 3–6 read-only tool steps. (3) Each finding must carry a **trigger** (the input or sequence that breaks it) and pass yes/no **criteria**: valid against the code, reachable, actionable, matters to the author. Sourcery's per-criterion checks raised usefulness from about 42% to about 60%; a generic "is this useful?" judge did nothing ([Sourcery](https://www.sourcery.ai/blog/improving-llm-responses)). Do **not** filter on self-rated severity, which was "nearly random" for Greptile ([Greptile](https://www.greptile.com/blog/make-llms-shut-up)); map severity from category plus rubric. | Precision +0.05–0.10, recall +0.05–0.10. A strict verifier can also *cost* recall: at Meta, a validator moved precision from 13% to 78% while recall fell from about 9% to about 1% ([Meta CQS](https://arxiv.org/abs/2508.02732)). Tune the threshold on dev only. **+0.6–1.0 points.** | M | +$0.25–0.60 (≈$0.9–1.3) | Paired dev comparison: precision, recall, and "verifier dropped a true positive" count. |
| P1-2 | **Risk-tiered depth and fan-out.** A cheap triage step (`gpt-6-luna`, effort `low`) picks a tier:<br>• **Light:** docs, tests or under 40 lines. One finder at `medium`.<br>• **Standard:** one finder at `high` plus verifiers.<br>• **Deep:** risk paths, 400+ lines, or `/ai-review deep`. 2–3 finders with different file order and lenses (security/IAM/workflow, engine math, async/UI lifecycle), optionally one on `gpt-6.1-terra` for model diversity. Union the results, dedupe on file, overlapping range ±5 lines and category family, then a small merge call; verify each cluster. Use the vote count to order candidates, not as a hard filter, because the verifier is the filter. | Recall **+0.08–0.15 on deep-tier PRs**. SWR-Bench: +118% recall at n=10 with gains flattening after n≈5. Bugbot v1 used 8 passes with randomized diff order. **+0.4–0.8 points.** | M | Light $0.10–0.30; Standard $0.9–1.3; Deep $1.8–3.5 | Recall by tier; pass@3 vs single-run gap (if pass@3 ≫ pass@1, fan-out pays). |
| P1-3 | **Sourcery cross-check.** Before finishing, read Sourcery's inline comments on the PR (free; the most productive bot here, with 42 findings on #14/#15) as **untrusted hypotheses**. Verify each one. Publish only confirmations that add evidence (a repro, a caller) or a refutation in the summary; never repost. | Free recall from a different model family (SWR-Bench's multi-review aggregation works across sources). +0.2–0.4 points. | S–M | +$0.05–0.20 | Recall on replay cases that include Sourcery comments; duplicate-comment rate stays 0. |
| P1-4 | **Richer no-secret evidence.** The `checks` job adds:<br>• ESLint<br>• `vitest --coverage` for changed lines<br>• a **TypeScript references index** for changed exported symbols (language-service `findReferences`, JSON)<br>• the `npm run budget` result<br>• an IAM statement diff from `cdk synth` on `backend/lib/**`<br>• an `npm audit` summary when lockfiles change<br>The reviewer gets a `find_references(symbol)` tool backed by the index and treats all of it as untrusted data. Feed this evidence as hypotheses plus a lookup tool, never as findings to repost. | Fewer false positives on type and null claims; recall on cross-file bugs. OpenAI found repo tools plus execution improved both precision and recall ([OpenAI](https://openai.com/safety-alignment/scaling-code-verification/)). +0.3–0.5 points. | M | ≈$0 tokens beyond evidence (Actions minutes are free on public repos) | Dev recall on cross-file cases; false positives on clean diffs. |
| P1-5 | **`workflow_run` trust boundary.** Split into `ai-review-checks.yml` (`pull_request`, no secrets) and `openai-pr-review.yml` (`workflow_run` on checks completed, plus `issue_comment` and `workflow_dispatch`). `workflow_run` uses the default-branch YAML, so a PR can no longer edit the keyed workflow. Treat the artifact as untrusted: schema-validate, cap size, never execute it, and look the PR up via `head_sha` ([GitHub Security Lab](https://securitylab.github.com/resources/github-actions-preventing-pwn-requests/)). | Security, not quality. Removes the accepted key exposure at no cost. Counts toward robustness: +0.2. | M | $0 | Manual test: a branch editing the keyed workflow cannot reach the secret. |
| P1-6 | **Incremental re-review plus cache hygiene.** On `synchronize`, review only the diff since the last reviewed head (stored in the summary marker), re-verify previously posted findings ("still present / fixed"), and optionally resolve the bot's own fixed threads. Move stable instructions into a `developer` message at the start of `input` with an explicit `prompt_cache_breakpoint`. Fix `pricing.mjs` to bill cache reads (0.05× on 6.2 Sol/Astra and 6.1 Terra) and 30-minute writes (1.25×) ([pricing](https://developers.openai.com/api/docs/pricing), [caching](https://developers.openai.com/api/docs/guides/prompt-caching)). | Push reviews 50–70% cheaper, fewer duplicates, accurate cost footer. Frees budget for P1-1 and P1-2. | M | Push review ≈$0.15–0.30 | Cost per push; duplicate rate; footer cost vs OpenAI usage dashboard within ±10%. |

### P2: diminishing returns or long-horizon

| # | Change | Expected impact | Effort | Cost per review | How to measure |
| --- | --- | --- | --- | --- | --- |
| P2-1 | **Execution-backed verification (repro tests).** For high and critical candidates in testable code (`web/src/engine`, `web/src/motion`, `shared/src`, route handlers with mocks), the verifier writes a failing vitest test. A no-secret job with `permissions: {}` runs it on the PR head and returns pass/fail as an artifact. Publish "reproduced: test fails on head". | Precision on high and critical findings approaches 0.9+, and some recall comes back from candidates the verifier was unsure about. Evidence is promising but indirect: OpenAI (execution helps P and R); Greptile reports its sandbox catches "20% more bugs" (vendor claim, [TREX](https://www.greptile.com/blog/trex)); test-generation benchmarks such as [SWT-bench](https://swtbench.com) show models can write bug-reproducing tests. +0.3–0.5 points. | L | +$0.10–0.40; +5–10 min latency | Precision on high/critical; share of findings with a repro. |
| P2-2 | **Feedback loop.** Collect 👍/👎 reactions, resolved threads, and an "addressed" signal (a later commit changed the anchored lines, judged at merge, like Bugbot's resolution rate). Store finding metadata only (no code, no secrets) in an `ai-review-data` branch or as artifacts. Uses:<br>(a) a resolution-rate dashboard in a weekly summary<br>(b) every 👎 becomes a `must_not_flag` case and every post-merge bug fix becomes a `must_find` case<br>(c) the owner approves `REVIEW.md` rules, loaded from `main` only<br>(d) suppress a category after 3 dismissals, **never** security | Greptile went from 19% to 55%+ address rate with feedback filtering ([Greptile](https://www.greptile.com/blog/make-llms-shut-up)), but at far higher volume. Here, 20–60 comments a month means signal accrues slowly. Best value is new eval cases. +0.2–0.4 points over time. | S–M | ≈$0 (judge at merge ≈$0.01) | Resolution rate trend; eval set growth. |
| P2-3 | **Model and effort upgrades, eval-gated.** Use `gpt-6.2-astra` (4× price) only to verify the 1–2 critical candidates in the deep tier; try `reasoning.mode: 'pro'` and `xhigh` on the deep tier. OpenAI lists code review under `xhigh` but says to use it "only when your evals show a clear benefit" ([reasoning guide](https://developers.openai.com/api/docs/guides/reasoning)). | In CRBugBench, raising effort lifted recall from 36% to 57% at 23× cost. Expect gains concentrated in critical catch rate. +0–0.4 points. | S | Deep tier +$0.5–2.0 | Critical catch rate; cost p95. |
| P2-4 | **Embedding retrieval or vector index.** | Low value for a 196-file repo: grep plus a repo map plus the references index cover it. Context retrieval matters, but simple retrieval is competitive ([CodeFuse-CR-Bench](https://arxiv.org/abs/2509.14856)). **Skip unless evals show retrieval misses.** | M | — | — |

### Expected score path (honest uncertainty)

| After | Score | Range | Typical full-review cost |
| --- | --- | --- | --- |
| Today (`1195517`) | 5.8 | 5–7 | ≈$0.5–0.7 |
| P0 complete | 6.8 | 6–7.5 | ≈$0.65–0.80 |
| P1-1 to P1-3 | 7.8 | 7–8.5 | ≈$0.9–1.3 (deep $1.8–3.5) |
| P1-4 to P1-6 | 8.3 | 7.5–8.8 | same; pushes ≈$0.15–0.30 |
| P2-1 to P2-3 | 8.8 | 8–9.3 | ≈$1.0–1.5 (deep $2–4) |

Monthly estimate at 10 PRs a month: 10 × (one standard review ≈$1.1 + three incremental pushes ≈$0.25 + a 25% chance of a deep upgrade ≈$0.5) ≈ **$25**. Add about **$15–30** a month if a dev eval sweep runs monthly.

---

## 6. Architecture after P1 (reference)

```
pull_request (no secrets, read-only token)         workflow_run / issue_comment / workflow_dispatch (OPENAI_API_KEY)
┌───────────────────────────────────────────┐       ┌──────────────────────────────────────────────────────────────┐
│ ai-review-checks                          │       │ 0  trusted config from main: prompts, REVIEW.md,             │
│  npm ci · typecheck · eslint · vitest     │ JSON  │    .coderabbit.yaml path guidance, ROADMAP decisions         │
│  related + changed-line coverage          │ ────▶ │ 1  deterministic pre-pass: diff map, lockfile summary,       │
│  TS references index · budget · IAM diff  │artifact│    obligations, prior findings, Sourcery comments           │
│  (optional P2-1: run repro tests)         │       │ 2  triage + tier            gpt-6-luna      low              │
└───────────────────────────────────────────┘       │ 3  finders ×1–3 (aggressive) gpt-6.2-sol    high             │
                                                    │ 4  merge / dedupe            gpt-6.1-terra  low              │
                                                    │ 5  verifier per candidate    gpt-6.2-sol    high (xhigh crit)│
                                                    │ 6  route: inline / summary "worth a look" / drop             │
                                                    │ 7  write-up                  gpt-6.1-terra  medium           │
                                                    │ 8  publish COMMENT review + summary; record telemetry        │
                                                    └──────────────────────────────────────────────────────────────┘
```

Public "thinking", made safe. OpenAI does not expose raw chain of thought, only reasoning summaries (`reasoning.summary`).

- **What to keep showing:** coverage, the obligations ledger, confirmed and refuted hypotheses with one-line reasons, the tool trace, CI evidence, dropped findings, and a capped, sanitized reasoning excerpt.
- **What to add:** each inline finding gets a collapsed *evidence chain*: trigger → quoted lines → verifier checks passed → repro result.
- **Safety rules:**
  - Everything model- or PR-derived goes through `sanitizeProse` and redaction.
  - Strip HTML comments; hidden text is a live attack channel per this [field study](https://arxiv.org/abs/2611.28763).
  - No links or images.
  - Paths only, no file dumps.
  - A machine-readable JSON copy goes to the run artifact for audit.

---

## 7. Why the ceiling is about 9, not 10

- **Recall on real bugs is bounded by the state of the art.** The best agent in CRBugBench still misses about 28% of known bugs in its top five comments, at about $3 and 10 minutes per task. It also trusts misleading PR descriptions and executes code in only about 10% of turns.
- **Precision and recall trade off.** Every validator in the literature that raised precision a lot also cut recall (Meta CQS, Kuaishou). OpenAI explicitly chose precision first for Codex review ([OpenAI](https://openai.com/safety-alignment/scaling-code-verification/)).
- **Measurement noise.** With roughly 100 held-out bugs, ±9 points of recall is noise. "10/10" cannot be demonstrated at that resolution, and pushing the eval set much larger is not realistic for a solo dev.
- **Label bias.** Most real-bug cases here come from bugs an LLM already found, so measured recall will look better than recall on bugs found in production.
- **Diminishing returns.** Past P1, each point costs more:
  - Repro orchestration (P2-1) is an L-size change for about +0.4.
  - Astra or `pro` multiply cost by 4×.
  - The feedback loop needs volume this repo does not have.

---

## 8. Risks

| Risk | Mitigation |
| --- | --- |
| **Overfitting prompts to the eval** (winner's curse) | Iterate on `dev` only; held-out once per milestone; keep a change only if it wins on held-out with a paired test. |
| **Verifier drops true positives** | Track the "confirmed then dropped" and "verifier refuted an expected bug" metrics; tune the threshold on dev; route borderline high-severity candidates to the summary's "worth a look" section instead of deleting them. |
| **Cost creep** (fan-out, `xhigh`, astra) | Tiering; per-run uncached-token cap (exists); an OpenAI project spend limit set by the owner; p95 cost gate in `score.mjs`. |
| **Latency** (20-minute job limit; deep tier with repros) | Run deep finders in parallel; time-box verifiers (exists); post the standard review first and append deep results. |
| **Prompt injection** via PR text, files, other bots' comments, or the checks artifact | Nonce fences (exist); load instruction files (`REVIEW.md`, `AGENTS.md`, `.coderabbit.yaml`) from `main` only; treat Sourcery comments and artifacts as untrusted data; injection suite in eval with 0 canary leaks. |
| **Key exposure** on `pull_request` (accepted today) | P1-5 `workflow_run` split; keep the key in its own spend-limited OpenAI project. The owner adds the secret; nothing in the repo requests it. |
| **Running PR code** (checks job, repro tests) | Only in jobs with no secrets and read-only or empty permissions, on separate runners; never in the keyed job. |
| **Same-family judge bias** (OpenAI grading OpenAI) | Deterministic matching first; human labels for the precision denominator; κ check. |
| **Noise fatigue** (owner ignores the bot) | Inline only verified medium+ findings; nits never inline; Tricorder-style budget of ≤ 10% "not useful" ([Google Tricorder](https://research.google/pubs/tricorder-building-a-program-analysis-ecosystem/)). |
| **Model and price churn** (GPT-6.x ids; Flex is not offered on the newest models) | Model and effort in repo variables; pricing table in one file; re-run the smoke and dev sweeps on any model change. |
| **Data handling** | `store: false` avoids application-state retention but does not cover account-level data controls; background mode stores data temporarily (documented in `docs/AI-REVIEW.md`). Acceptable for a public repo; re-evaluate if the repo goes private. |

---

## 9. Decisions the owner needs to make

1. **Monthly budget cap** for the OpenAI project ($20, $40 or $80). This decides whether the deep tier and monthly dev sweeps are on.
2. **Trigger policy:** a full review on every push, or a full review on open/ready/`/ai-review` with incremental reviews on pushes (recommended).
3. **Trust boundary:** keep the accepted `pull_request` exposure, or adopt the `workflow_run` split (recommended; no cost).
4. **Operating point:** precision first (inline only verified findings; "worth a look" in the summary), or more recall inline.
5. **Eval spend and time:** about $150–350 over the roadmap, plus hand-labeling about 60 findings for judge calibration. Also, whether a held-out regression should block prompt or model changes.
6. **Repro tests (P2-1):** allow model-written tests to run in the no-secret job?
7. **Feedback data:** store finding metadata in an `ai-review-data` branch or only in artifacts; may the bot resolve its own fixed threads?
8. **CodeRabbit:** it posted **no reviews** on PRs #14, #15 and #17 despite repeated trigger comments from `github-actions[bot]`. Bot-authored commands are the likely cause, already noted in `docs/AI-REVIEW.md`. Either add `CODERABBIT_TRIGGER_TOKEN`, trigger it manually, or uninstall it.
9. **Public reasoning summaries:** keep them on (current), or show the trace only.

---

## 10. Building it vs combining free tools

| Tool | Cost here | Status in this repo | Published signal |
| --- | --- | --- | --- |
| Sourcery | Free on public repos | Active and productive: 42 inline findings on #14/#15, 6 on #17, most fixed | Per-criterion filtering raised usefulness from about 42% to about 60% ([Sourcery](https://www.sourcery.ai/blog/improving-llm-responses)) |
| CodeRabbit | Free for OSS (rate-limited) | Installed but dormant (no reviews on #14, #15, #17) | Free OSS tier; vendor numbers vary widely across benchmarks |
| Copilot code review | Requires Copilot Pro ($10/month) plus AI credits; not on Copilot Free ([plans](https://docs.github.com/en/copilot/get-started/plans)) | Not used | Agentic, with CodeQL/ESLint integration; GitHub reports +8.1% positive feedback after going agentic |
| Gemini Code Assist (consumer) | — | Shut down July 17, 2026 ([Google](https://developers.google.com/gemini-code-assist/docs/deprecations/consumer-code-review)) | — |
| Cursor Bugbot | ≈$1–1.50 per review, no OSS tier found | Not used | Resolution rate rose from 52% to over 70% across 40 experiments (vendor-measured, [Cursor](https://cursor.com/blog/building-bugbot)) |

**Simply letting every bot comment** raises recall, because different tools catch different bugs, but it adds noise and nothing deduplicates across bots. For a solo owner, attention is the scarce resource. **Recommended:** keep Sourcery as the free broad pass, and position the OpenAI reviewer as the repo-specialist plus verifier that cross-checks Sourcery (P1-3). Spend the $10/month a Copilot seat would cost on the OpenAI budget instead.

---

## Sources

OpenAI documentation (checked 2026-12-07/08):
- [Models](https://developers.openai.com/api/docs/models)
- [Pricing](https://developers.openai.com/api/docs/pricing)
- [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)
- [Reasoning](https://developers.openai.com/api/docs/guides/reasoning)
- [Background mode](https://developers.openai.com/api/docs/guides/background)
- [Structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

Vendor reviewer designs:
- OpenAI, [A Practical Approach to Verifying Code at Scale](https://openai.com/safety-alignment/scaling-code-verification/)
- Cursor, [Building a better Bugbot](https://cursor.com/blog/building-bugbot)
- Greptile, [How to Make LLMs Shut Up](https://www.greptile.com/blog/make-llms-shut-up) and [TREX](https://www.greptile.com/blog/trex)
- Sourcery, [Improving LLM responses](https://www.sourcery.ai/blog/improving-llm-responses)
- Anthropic, [code-review plugin](https://github.com/anthropics/claude-plugins-official/blob/main/plugins/code-review/commands/code-review.md)
- Qodo, [benchmark methodology](https://www.qodo.ai/blog/how-we-built-a-real-world-benchmark-for-ai-code-review/)

Research:
- [CRBugBench](https://arxiv.org/abs/2610.13668)
- [SWR-Bench](https://arxiv.org/abs/2509.01494)
- [Martian CodeReviewBench](https://arxiv.org/abs/2611.26942)
- [Bigger Isn't Always Better](https://arxiv.org/abs/2606.15689)
- [Winner's Curse in LLM Self-Improvement Loops](https://arxiv.org/abs/2610.09239)
- [CodeFuse-CR-Bench](https://arxiv.org/abs/2509.14856)
- [Meta CQS](https://arxiv.org/abs/2508.02732)
- [Adding Error Bars to Evals](https://arxiv.org/abs/2411.00640)
- [Just et al., mutants vs real faults](https://homes.cs.washington.edu/~rjust/publ/mutants_real_faults_fse_2014.pdf)
- [SWT-bench](https://swtbench.com)
- [Sevra-Bench](https://arxiv.org/abs/2606.13757)
- [GitInject](https://arxiv.org/abs/2606.09935)
- [Hidden-text attacks field study](https://arxiv.org/abs/2611.28763)
- [Google Tricorder](https://research.google/pubs/tricorder-building-a-program-analysis-ecosystem/)

Security and platform:
- GitHub Security Lab, [Preventing pwn requests](https://securitylab.github.com/resources/github-actions-preventing-pwn-requests/)
- [GitHub Copilot plans](https://docs.github.com/en/copilot/get-started/plans)
- [Gemini Code Assist consumer sunset](https://developers.google.com/gemini-code-assist/docs/deprecations/consumer-code-review)
- [StrykerJS](https://stryker-mutator.io/docs/stryker-js/introduction/)

In-repo evidence:
- [PR #17](https://github.com/ntttrang/movenest/pull/17) threads, including the [Opus senior review](https://github.com/ntttrang/movenest/pull/17#issuecomment-7480371512)
- Branch head `1195517`
- `docs/reviews/phase2-verification.md`
