# MoveNest plan: days 2–5 (AWS + Bedrock portfolio build)

> **Current `main`:** The AWS day plan below is implemented in code. Product phases **1–14** and the **OpenAI PR reviewer** (PR #17) are merged — see [README.md](./README.md). Inspiration naming map: [docs/DESIGN-NOTES.md](./docs/DESIGN-NOTES.md). Monthly cost estimate remains **≈ $3–7**. This file stays as the original architecture decisions log.

**Goal.** Turn the day-1 browser prototype into a small, deployed, well-architected AWS app with a Bedrock AI coach. It should show recruiters and clients real AWS and GenAI engineering, not a hello-world. Budget is about 4.5 working days. There is no external deadline.

**What changes.** Pose inference stays in the browser. Sessions, scores, players, skeleton recordings and coach requests move to a serverless AWS backend: CloudFront + S3 hosting, Cognito, API Gateway HTTP API, Lambda, DynamoDB, S3, and Bedrock. All of it is defined in AWS CDK and deployed from GitHub Actions through OIDC. *(Original day-plan product scope was slim: squat, 1–2 minigames, 3 yoga poses, leaderboard, coach, Plan Lab. The shipped catalog is the full parity set in ROADMAP-PARITY.)*

Written with the pstack plugin's `/poteto-mode` Multi-phase plan playbook and the `architect` skill, both loaded in this session. The principles applied are listed at the end.

---

## 1. Architecture decisions

### Shapes considered (architect step)

| | Shape A: CDK + HTTP API + Lambda + DynamoDB + explicit Bedrock tool loop | Shape B: Amplify Gen 2 + AppSync + Amplify AI kit |
| --- | --- | --- |
| Time to first deploy | Slower (about half a day more) | Faster |
| What a reviewer sees | Every IAM policy, route, table key and Bedrock call in plain TypeScript | Generated GraphQL, managed conversation routes; the AWS work is mostly hidden |
| Fit for "prove AWS skills" | Strong: CDK is the transferable IaC skill | Weak: shows Amplify, not AWS design |
| Coach agent | Hand-written Converse tool loop (~100 lines), unit-testable with fixtures | AI kit conversation route; less control over tools, evals and cost |

**Pick: Shape A.** Each piece of state has one owner: DynamoDB owns sessions, players and coach jobs; S3 owns recordings; Cognito owns identity. Each task has one path, the single `api` Lambda router. The browser only needs to know one base URL plus the Cognito IDs, delivered as `config.json` at deploy time.

### Service choices

| Concern | Choice | Why (and the rejected option) |
| --- | --- | --- |
| IaC | **AWS CDK v2 (TypeScript)** | Same language as the app, the most transferable AWS IaC skill, and it shows explicit least-privilege IAM. Amplify Gen 2 is built on CDK but hides it, and SST adds a third-party layer a reviewer has to learn. |
| Hosting | **S3 (private) + CloudFront with Origin Access Control**, deployed by CDK `BucketDeployment` | One `cdk deploy` ships infra and web together. HTTPS from CloudFront is required for `getUserMedia` off localhost. Amplify Hosting is easier to click through, but it splits deploys across two systems. |
| API | **API Gateway HTTP API** with a Cognito **JWT authorizer**, routes → one `api` Lambda | Built-in JWT auth, CORS and per-route throttling, which is the Bedrock cost guard. Lambda function URLs have no authorizer or throttling. REST API costs more per request and isn't needed. |
| Long AI calls | **Async job**: `POST /coach/reports` → 202 + `jobId`; the `api` Lambda async-invokes `coachWorker`; the browser polls `GET /coach/reports/{jobId}` | HTTP API integrations time out at 30 s and don't support response streaming ([AWS re:Post](https://repost.aws/articles/ARMM7uZe_5S0ywxn3TPbE1HA/how-do-i-overcome-api-gateway-integration-timeout-constraints-with-response-streaming)). An agent loop with tools can exceed that. Polling a DynamoDB job item is simple, retry-safe and observable. |
| Data | **DynamoDB, one on-demand table** (`PK`/`SK`, no GSI at first) | Family-scoped access patterns fit one partition per family. ULID sort keys give time ordering for free. |
| Recordings | **S3 bucket**, presigned PUT, gzip JSON of **landmarks only** (never video/images), SSE-S3, Block Public Access, 30-day lifecycle expiry | Privacy story for a family/kids app. The coach can read movement stats from it. |
| Auth | **Cognito user pool**, one login per family (parent's email); players are profiles inside the family. Guest mode stays local-only (localStorage). | Protects Bedrock spend and family data. 10,000 MAU/month free on Lite/Essentials ([Cognito pricing](https://aws.amazon.com/cognito/pricing/)). A shared "family code" is weaker and teaches nothing. |
| AI | **Amazon Bedrock Converse API** with client-side tools, from `coachWorker` | Model-agnostic (swap the model ID in config) and shows the tool-use loop, structured output and evals. Bedrock Agents / AgentCore would hide the loop; listed as a stretch topic, not used. |
| Model | **Claude Haiku 4.5** via global inference profile `global.anthropic.claude-haiku-4-5-20251001-v1:0`, called from `ap-southeast-1` (verified available, [AWS ML blog](https://aws.amazon.com/blogs/machine-learning/global-cross-region-inference-for-latest-anthropic-claude-opus-sonnet-and-haiku-models-on-amazon-bedrock-in-thailand-malaysia-singapore-indonesia-and-taiwan/)). **Check in P0:** Claude Haiku 5.5 is listed at about 1/10 the price and needs no first-time-use form, but I could not confirm it is callable from Singapore ([model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-5-5.html)). | The model ID is one config value; P0 decides. |
| Region | **ap-southeast-1 (Singapore)** for everything; CloudFront is global | Closest full-service Region to Vietnam. Bedrock Claude is reached through a cross-Region (global) profile from there. |
| Observability | **Powertools for AWS Lambda (TypeScript)**: structured Logger, EMF Metrics (tokens, latency, tool calls, job outcome), optional Tracer/X-Ray; one CloudWatch dashboard; alarms → SNS email; 14-day log retention | Visible, cheap, and what an AWS reviewer looks for. |
| Cost guardrails | AWS Budgets monthly budget with email alerts (free without actions, [Budgets pricing](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/)); HTTP API throttling; `coachWorker` reserved concurrency 2; per-family daily coach quota (conditional write in DynamoDB); `maxTokens` cap per Bedrock call | Bounds the worst-case bill if the demo URL leaks. |
| CI/CD | **GitHub Actions** with `aws-actions/configure-aws-credentials` via **OIDC**. The deploy role may only assume the CDK bootstrap roles ([pattern](https://cuppy.io/aws/doc/patterns/github-actions-to-cdk-deploy)); the trust policy is pinned to `repo:<owner>/movenest:ref:refs/heads/main` ([action README](https://github.com/aws-actions/configure-aws-credentials/blob/main/README.md)). | No long-lived AWS keys in GitHub. |

### Account plan constraint (important)

New AWS accounts choose a **Free plan** or a **Paid plan**. Both get up to $200 in credits ([AWS Free Tier](https://aws.amazon.com/free/), [Choosing a plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html)). The Free plan states "Multi-Region or cross-Region features are not supported for any services" ([supported services](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html)), and it restricts Marketplace offers that can incur charges. From Singapore, Claude on Bedrock is reached through a cross-Region profile. Anthropic models also need a Marketplace subscription with a valid payment method, plus a one-time first-time-use form for models earlier than Claude Opus 4.7 ([model access](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html)). **So plan on the Paid plan** (credits still apply), guarded by the Budgets alarm. This is open decision 2.

### Target diagram

```mermaid
flowchart LR
  subgraph Browser["Browser (laptop / TV)"]
    Cam[Webcam] --> MP["MediaPipe Pose Landmarker<br/>on-device, lite, 2 people"]
    MP --> Acts["Activities<br/>squat · targets · yoga"]
    Acts --> Store[SessionStore]
  end
  Browser -->|HTTPS| CF[CloudFront] --> Web[("S3 web bucket<br/>OAC, private")]
  Browser -->|sign in| Cog[Cognito user pool]
  Store -->|JWT| API["API Gateway HTTP API<br/>JWT authorizer + throttling"]
  API --> Fn["Lambda api<br/>router"]
  Fn --> DDB[("DynamoDB<br/>single table")]
  Fn -->|presigned PUT| Rec[("S3 recordings<br/>landmarks only, 30-day expiry")]
  Fn -->|async invoke| W["Lambda coachWorker<br/>reserved concurrency 2"]
  W -->|"Converse + tools"| BR["Amazon Bedrock<br/>Claude Haiku"]
  W --> DDB
  W --> Rec
  Fn --> CW["CloudWatch<br/>logs · EMF metrics · alarms"]
  W --> CW
  GH[GitHub Actions] -->|OIDC| CDK["CDK deploy<br/>CloudFormation"]
```

---

## 2. Types and module boundaries (settled before code)

### Repo layout (npm workspaces)

```
web/        Vite + TS app (today's src/ moves here unchanged)
shared/     domain types + zod schemas used by web and backend
backend/    CDK app (bin/, lib/stacks) + Lambda handlers (src/api, src/coach) + evals/
.github/workflows/  ci.yml (PRs), deploy.yml (main)
```

### Shared domain (`shared/src/domain.ts`)

Day 1's `SessionRecord` (`exercise: 'squat'`, `reps`, inline `landmarksSample`) is redesigned. One discriminated `Score` covers every activity, and landmarks move to S3.

```ts
type Brand<T, B extends string> = T & { readonly __brand: B }
export type FamilyId = Brand<string, 'FamilyId'>     // Cognito sub, from the JWT only
export type PlayerId = Brand<string, 'PlayerId'>     // ULID
export type SessionId = Brand<string, 'SessionId'>   // ULID, created by the browser (idempotent PUT)
export type JobId = Brand<string, 'JobId'>           // ULID

export type YogaPoseId = 'tree' | 'warrior2' | 'chair'
export type Activity =
  | { kind: 'squat' }
  | { kind: 'targets' }
  | { kind: 'dodge' }
  | { kind: 'yoga'; pose: YogaPoseId }

export type Score =
  | { kind: 'reps'; reps: number }
  | { kind: 'points'; points: number; hits: number; misses: number }
  | { kind: 'hold'; bestHoldMs: number; avgAccuracy: number } // accuracy 0..1

export interface SessionResult {
  id: SessionId
  playerId: PlayerId
  activity: Activity
  score: Score
  startedAt: string // ISO
  endedAt: string
  recordingKey?: string // S3 key, set after upload
}

export interface CoachReport {
  summary: string
  wins: string[]
  focus: { area: string; why: string; cue: string }[]          // max 3
  weeklyPlan: { day: 'Mon'|'Tue'|'Wed'|'Thu'|'Fri'|'Sat'|'Sun'; activity: Activity | { kind: 'rest' }; target: string; minutes: number }[]
  evidence: { claim: string; sessionIds: SessionId[] }[]       // enables the groundedness check
}

export type Job<T> =
  | { status: 'pending'; jobId: JobId; createdAt: string }
  | { status: 'done'; jobId: JobId; createdAt: string; result: T; usage: { inputTokens: number; outputTokens: number; toolCalls: number } }
  | { status: 'failed'; jobId: JobId; createdAt: string; error: string }
```

zod schemas for each type live next to them. Each schema parses data at exactly one boundary: request bodies in `api`, Bedrock tool inputs and the final model output in `coachWorker`, and API responses in `web`.

### Web boundaries

- `SessionStore` evolves into `save(SessionResult)`, `list({ playerId?, limit })` and `leaderboard(activity, period)`. It gets two implementations: `LocalSessionStore` (guest) and `ApiSessionStore` (signed in). The UI is chosen once at sign-in and never branches on the store type.
- `ActivityModule<S>` replaces the hard-wired squat loop: `{ id, init(players), step(state, poses, nowMs), result(state): Score, hud(state) }`. Squat (today's pure `squatCounter`), targets, dodge and yoga are rows in one registry.
- Yoga scoring is a table: `{ pose, joints: [{ a, b, c, targetDeg, toleranceDeg }] }`, with accuracy = mean of `max(0, 1 − |angle − target| / tolerance)`. Hold time counts while accuracy ≥ 0.8. It reuses `angleDegrees`.

### Backend boundaries

- DynamoDB single table `MoveNest`, `PK = FAMILY#<familyId>`:

| SK | Item | Access pattern |
| --- | --- | --- |
| `PLAYER#<playerId>` | name, color | list players (`begins_with`) |
| `SESSION#<sessionId ULID>` | `SessionResult` | history (newest first, limit); week leaderboard (`BETWEEN` ULID bounds for the week) aggregated in Lambda |
| `JOB#<jobId ULID>` | `Job<CoachReport \| PlanLab>` | poll by id |
| `QUOTA#<yyyy-mm-dd>` | counter + TTL | daily coach quota (conditional `ADD`, `count < N`) |

- `familyId` comes only from the JWT `sub`; it is never read from the request body.
- `POST /sessions` uses a conditional put on `attribute_not_exists(SK)` with the client's ULID, so retries are safe.
- Routes: `GET/POST /players`, `POST /sessions`, `GET /sessions`, `GET /leaderboard`, `POST /sessions/{id}/recording-url`, `POST /coach/reports`, `GET /coach/reports/{jobId}`, `POST /coach/plan-lab`, `GET /coach/plan-lab/{jobId}`.
- Coach tools (Converse `toolConfig`): `get_player_profile`, `get_sessions(playerId, days)`, and `get_movement_stats(sessionId)`, which reads the S3 recording and returns depth and tempo per rep using pure functions from `shared`. The final answer is a `CoachReport` JSON parsed with zod; one repair retry, then the job fails.
- IAM (least privilege): `api` gets read/write on the table, `s3:PutObject` on `recordings/families/${familyId}/*` (via presign), and `lambda:InvokeFunction` on `coachWorker`. `coachWorker` gets read on the table plus write limited to `JOB#` and `QUOTA#` items (a `dynamodb:LeadingKeys` condition isn't possible because the key is per family, so the scope is enforced in code and tested), `s3:GetObject` on recordings, and `bedrock:InvokeModel` on the inference-profile ARN plus the foundation-model ARNs it routes to.

### AI-native replacement for "compare 2–3 training plans" (Plan Lab)

**Keep it, as a cut-line feature.** It is the most "GenAI engineering" feature in scope. One job (1) generates 3 weekly plans under named strategies (`consistency`, `challenge`, `play-first`) from the same history. (2) Deterministic checks run as pure, unit-tested functions: total minutes within the age-appropriate band, at least 1 rest day, no activity the family hasn't unlocked. (3) A separate **evaluator** call scores each plan against the history with a rubric (adherence likelihood, progression, balance, fun) and explains its choice. The UI shows the three plans side by side with scores and the recommended one. This replaces disk branching with generate → verify → judge, a pattern recruiters recognize.

---

## 3. PRs in landing order and dependency graph

| PR | Title | Depends on | May touch | Review-gated (interaction change) |
| --- | --- | --- | --- | --- |
| P0 | AWS account + model access + GitHub repo (owner checklist, no code) | none | none | no |
| P1 | Workspaces + shared domain types | none (branches from trunk) | `web/**` (move), `shared/**`, root `package.json`, `.github/workflows/ci.yml` | no |
| P2 | CDK foundation: hosting + budget + OIDC deploy role | P0, P1 | `backend/bin`, `backend/lib/{hosting,bootstrap,budget}*`, `web/src/config.ts` | no |
| P3 | CI/CD deploy via OIDC | P2 | `.github/workflows/deploy.yml` | no |
| P4 | Auth + API + DynamoDB + `ApiSessionStore` | P2 | `backend/lib/api*`, `backend/src/api/**`, `shared/**`, `web/src/{auth,storage}/**` | **yes** (sign-in flow) |
| P5 | Leaderboard + history UI | P4 | `backend/src/api/leaderboard*`, `web/src/ui/{leaderboard,history}*` | **yes** |
| P6 | Activity registry + Touch Targets minigame | P1 | `web/src/activities/**`, `web/src/main.ts`, `web/src/ui/**` | **yes** |
| P7 | Yoga: 3 poses scored by joint angles | P6 | `web/src/activities/yoga/**`, `shared/src/yoga*` | **yes** |
| P8 | AI coach (Bedrock tool loop, async jobs, quota, evals) | P4 | `backend/lib/coach*`, `backend/src/coach/**`, `backend/evals/**`, `shared/src/coach*`, `web/src/ui/coach*` | **yes** |
| P9 | Skeleton recordings to S3 + `get_movement_stats` tool | P4, P8 | `backend/lib/recordings*`, `backend/src/api/recording*`, `backend/src/coach/tools/movement*`, `web/src/storage/recording*` | no |
| P10 | Observability: dashboard, alarms, X-Ray (optional) | P4, P8 | `backend/lib/observability*`, Powertools wiring in handlers | no |
| P11 | Plan Lab (generate → verify → judge) | P8 | `backend/src/coach/planLab/**`, `shared/src/planLab*`, `web/src/ui/planLab*` | **yes** |
| P12 | Dodge minigame | P6 | `web/src/activities/dodge/**` | **yes** |
| P13 | Portfolio package: README showcase, ADRs, diagram, demo video, LinkedIn post | all landed | `README.md`, `docs/**` | no |

```mermaid
flowchart TD
  P0 --> P2
  P1 --> P2 --> P3
  P2 --> P4 --> P5
  P4 --> P8 --> P9
  P4 --> P10
  P8 --> P10
  P8 --> P11
  P1 --> P6 --> P7
  P6 --> P12
  P5 & P7 & P9 & P10 & P11 --> P13
```

Independent tracks: the **web track** (P6 → P7 → P12) needs only P1 and can run in parallel with the **cloud track** (P2 → P3 → P4 → P5/P8 → P9/P10/P11).

---

## 4. Day-by-day schedule, cut-lines

| Day | Deliverables | Day pass/fail check |
| --- | --- | --- |
| Rest of day 1 | P0 (owner), P1 | Account on Paid plan with a $10 budget alert; a Bedrock playground call to the chosen model returns text in `ap-southeast-1`; `npm test` and `npm run build` pass from the workspace root; the GitHub repo exists with CI green. |
| Day 2 | P2, P3, P4 | The CloudFront URL serves the app over HTTPS and shows the skeleton in demo mode. A push to `main` deploys with no stored AWS keys. Sign up → save a squat session → reload → it is still listed. |
| Day 3 | P8 (coach core + evals), P5 | `npm run eval:coach` passes all fixtures. A signed-in family gets a coach report in under 30 s that cites real session IDs. The leaderboard ranks 2 players correctly for this week. |
| Day 4 | P6, P7, P10, P9 if on time | Touch Targets and 3 yoga poses playable and saving sessions; the dashboard shows coach tokens/latency; an alarm test email arrives. |
| Day 5 | P11 if on time, P13, buffer | Live demo URL, README with diagram and ADRs, 2–3 min video, LinkedIn post draft. |

**Cut order if behind** (cut the first item first): P12 dodge → P11 Plan Lab (keep its design in an ADR) → P9 recordings (the coach works from session scores only) → X-Ray in P10 (keep logs, metrics, alarms) → yoga down to 2 poses.
**Never cut:** P2–P4 (hosting, CI/CD OIDC, auth + API + DynamoDB), P8 coach with evals, the budget alarm, P13 README + diagram + video.

---

## 5. PR sections

Each PR is one change with its own evidence. "Live" means driving the deployed surface (or the dev server for web-only PRs) with the stated scenario. "Perf" names the metric, the probe, the baseline to measure on trunk first, and the failing number.

### P0: AWS account, model access, GitHub repo (owner checklist)

- [ ] Depends on: none.
- [ ] Root user: strong password + MFA; never used day to day.
- [ ] Plan: **Paid plan** (see section 1). Payment method on file (required for Bedrock Marketplace models).
- [ ] Human access: enable **IAM Identity Center**, create user `trang` with the `AdministratorAccess` permission set, and run `aws configure sso` → profile `movenest`. Fallback if Identity Center is a blocker: an IAM user with console + MFA and CLI keys, deleted once P3 lands.
- [ ] Default Region `ap-southeast-1` in the profile and console.
- [ ] Budgets: monthly cost budget **$10** with email alerts at 50% and 80% actual and 100% forecast. Turn on Free Tier usage alerts in Billing preferences. (P2 also defines the budget in CDK so it's in code.)
- [ ] Bedrock in `ap-southeast-1`: open the model catalog → Claude Haiku 4.5 → submit Anthropic's first-time-use form → run one playground prompt with the global profile.
- [ ] Model check: `aws bedrock list-inference-profiles --region ap-southeast-1 --query "inferenceProfileSummaries[].inferenceProfileId" | grep -i haiku`. If `global.anthropic.claude-haiku-5-5` is listed and a playground call succeeds, use it (cheaper, no form). Otherwise keep Haiku 4.5.
- [ ] `npx cdk bootstrap aws://<account>/ap-southeast-1 --profile movenest`.
- [ ] GitHub: create public repo `movenest`, push `main` (this agent could not create it: no GitHub credentials in the VM).
- [ ] **Pass:** the playground answers, `cdk bootstrap` stack is `CREATE_COMPLETE`, a budget alert test email arrives, `git push` to GitHub works. **Fail:** `AccessDeniedException` from Bedrock after 15 min → check plan type, payment method, and the form state with `GetFoundationModelAvailability`.

### P1: Workspaces + shared domain types

- [ ] Depends on: none.
- [ ] Edits: `git mv` of `src/ public/ index.html vite.config.ts tsconfig.json` → `web/`; new `shared/` with the section 2 types + zod; root workspaces; `ci.yml` (install, test, build on PRs).
- [ ] One change: the day-1 app now lives in a workspace and uses `SessionResult`/`Score` from `shared`. `LocalSessionStore` migrates the v1 localStorage key once.
- [ ] Result you see: the same app, unchanged.
- [ ] Unit: day-1 tests pass plus schema tests (valid/invalid `SessionResult`, `Score` variants) and the v1→v2 migration test.
- [ ] Live: `npm run dev -w web`, click **Try demo pose** → skeleton drawn, knee angle shown; **Reset reps** → one v2 session in localStorage (Playwright smoke script, committed as `web/e2e/smoke.mjs`).
- [ ] Perf: main JS gzip size from `vite build`. Baseline 49.8 kB (day 1). Fails above 60 kB.

### P2: CDK foundation (hosting, budget, OIDC deploy role)

- [ ] Depends on: P0, P1.
- [ ] Edits: `backend/bin/app.ts`; `BootstrapStack` (GitHub OIDC provider + `movenest-gha-deploy` role allowed only `sts:AssumeRole`/`sts:TagSession` on `cdk-hnb659fds-*`, trust pinned to `main`); `WebStack` (private S3, CloudFront OAC, `BucketDeployment` of `web/dist` + `config.json` via `Source.jsonData`); `BudgetStack` (`CfnBudget`, $10, email).
- [ ] One change: the app is live on a CloudFront URL, deployed from code.
- [ ] Result you see: `https://<id>.cloudfront.net` loads MoveNest; camera prompt works (HTTPS).
- [ ] Unit: CDK assertions: bucket blocks public access; distribution uses OAC; deploy role policy contains only the two STS actions; budget exists.
- [ ] Live: the committed smoke script against the CloudFront URL → skeleton renders in demo mode; `curl -I` on the bucket's direct URL → 403.
- [ ] Perf: time from page load to first skeleton on the CloudFront URL (smoke script). Baseline: same probe on `vite preview` locally. Fails if more than 2 s slower than baseline.

### P3: CI/CD via OIDC

- [ ] Depends on: P2.
- [ ] Edits: `deploy.yml`: on push to `main`: test → build → `configure-aws-credentials` (OIDC, `role-to-assume`) → `cdk deploy --all --require-approval never`.
- [ ] One change: merges to `main` deploy themselves.
- [ ] Result you see: a green deploy run; the CloudFront URL shows the new build.
- [ ] Unit: `cdk synth` runs in the PR workflow.
- [ ] Live: change the tagline on a branch → merge → the deployed page shows it in under 10 min. The repo has **no** `AWS_ACCESS_KEY_ID` secret. A workflow run from a non-`main` branch fails to assume the role (proves the trust pin).
- [ ] Perf: deploy workflow duration. Baseline: first green run. Fails above 15 min.

### P4: Auth + API + DynamoDB + ApiSessionStore (review-gated)

- [ ] Depends on: P2.
- [ ] Edits: `ApiStack` (Cognito user pool + app client, HTTP API + JWT authorizer + route throttling, `api` Lambda via `NodejsFunction`, table); `backend/src/api` (router, handlers, zod parsing at the edge); `web/src/auth` (`aws-amplify/auth` sign-up/sign-in only); `ApiSessionStore`, players UI.
- [ ] One change: a family can sign in, manage players, and their sessions persist in DynamoDB.
- [ ] Result you see: sign up → add "Mom" and "Bin" → play squats as 2 players → reload on another browser → history shows both.
- [ ] Unit: handler tests with an in-memory DynamoDB fake: `familyId` taken from claims, not the body; duplicate `POST /sessions` with the same ULID → 200 with no second item; invalid body → 400 with zod issues.
- [ ] Live: a scripted run against the deployed API: no token → 401; token A cannot read family B's sessions (404); create, then list round-trips.
- [ ] Perf: p95 latency of `POST /sessions` from Vietnam, 50 warm requests (script). Baseline: first deploy. Fails above 400 ms.

### P5: Leaderboard + history UI (review-gated)

- [ ] Depends on: P4.
- [ ] One change: `GET /leaderboard?activity&period=week|all` plus history and leaderboard screens.
- [ ] Unit: a pure `rankPlayers(sessions, activity, period)` with ties, empty weeks and week boundaries in Asia/Saigon time.
- [ ] Live: seed 2 players × 5 sessions → the leaderboard order matches the script's expected ranking.
- [ ] Perf: leaderboard response size and latency for 500 sessions. Fails above 500 ms p95.

### P6: Activity registry + Touch Targets (review-gated)

- [ ] Depends on: P1.
- [ ] One change: `ActivityModule` registry; squat refactored into it; Touch Targets (60 s, wrists hit circles, points/hits/misses).
- [ ] Unit: the squat module gives the same reps as the day-1 tests; target hit-testing on mirrored coordinates; the round timer ends and yields a `points` score.
- [ ] Live: demo mode + a scripted wrist-landmark replay → points increase; the session saves with `activity.kind = 'targets'`.
- [ ] Perf: pose loop FPS on the owner's laptop with 2 people (built-in FPS counter). Baseline: day-1 squat screen. Fails if more than 10% lower.

### P7: Yoga, 3 poses (review-gated)

- [ ] Depends on: P6.
- [ ] One change: tree, warrior II and chair, scored from the joint-angle table, with a hold timer and on-screen accuracy.
- [ ] Unit: table-driven accuracy for synthetic landmarks at, near and far from the target.
- [ ] Live: the bundled `sample-pose.jpg` (a warrior-II-like stance) in demo mode → warrior II accuracy ≥ 0.6 and tree < 0.4.
- [ ] Perf: same FPS probe as P6.

### P8: AI coach (review-gated)

- [ ] Depends on: P4.
- [ ] Edits: `CoachStack` (`coachWorker` Lambda, reserved concurrency 2, Bedrock IAM); `backend/src/coach` (Converse tool loop, max 6 turns, `maxTokens` cap, zod parse + one repair retry, quota check, job writes); `backend/evals` (fixtures + runner); coach UI (request, poll, render report + weekly plan).
- [ ] One change: "Ask Coach" returns structured feedback and a 7-day plan grounded in the player's history.
- [ ] Result you see: a report card with wins, up to 3 focus areas, a weekly plan, and "based on sessions …" links.
- [ ] Unit: tool-loop tests with a scripted fake Bedrock client: a tool call is dispatched; an invalid final JSON triggers one repair; a second failure marks the job failed; the quota blocks the 6th request of the day.
- [ ] Eval (`npm run eval:coach`, live Bedrock, 5 fixture families: new, consistent, lapsed, child, two-player): 5/5 schema-valid; 100% of `evidence.sessionIds` exist in the fixture; every plan has at least 1 rest day; no diagnosis/medical-advice terms (deny-list); prints tokens and latency per case. **Pass = all checks on all fixtures.**
- [ ] Live: the seeded family on the deployed app → report in under 30 s; a 6th request the same day → 429 with a friendly message.
- [ ] Perf: job latency p95 and input tokens per report (from the eval run and EMF metrics). Baseline: first eval run. Fails if latency p95 > 25 s or input tokens > 15k.

### P9: Skeleton recordings to S3 + movement-stats tool

- [x] Depends on: P4, P8.
- [x] One change: sessions upload gzipped landmark samples through a presigned PUT; the coach can call `get_movement_stats`.
- [x] Unit: `repStats(landmarkFrames)` (depth, tempo) from shared fixtures; the presign key is always under the caller's family prefix.
- [ ] Live: play a squat session → the object exists under `families/<sub>/sessions/<id>.json.gz`; a coach report on that player cites depth/tempo. (needs deployed stack)
- [ ] Perf: recording size per minute of play. Fails above 200 kB/min gzipped. (needs live capture)

### P10: Observability

- [x] Depends on: P4, P8.
- [x] One change: Powertools Logger/Metrics (X-Ray left optional / off); a CloudWatch dashboard (API 4xx/5xx, Lambda errors/duration, coach tokens, job outcomes); alarms on 5xx > 5 in 5 min and coach failures → SNS email; 14-day log retention; coach DLQ.
- [x] Unit: CDK assertions for alarms, retention and dashboard widgets.
- [ ] Live: trigger a forced coach failure (bad model ID through a test flag) → the alarm email arrives; the dashboard shows the spike. (needs deployed stack)
- [ ] Perf: cold start p95 of `api`. Baseline: before Powertools. Fails if more than 300 ms worse. (needs live probe)

### P11: Plan Lab (review-gated, cut-line)

- [ ] Depends on: P8.
- [ ] One change: 3 strategy plans → deterministic checks → evaluator ranking, with a side-by-side UI.
- [ ] Unit: the deterministic checks (minutes band, rest day, unlocked activities) as pure functions.
- [ ] Eval: on the 5 fixtures, every candidate passes the deterministic checks or is dropped with a reason; the evaluator's pick is stable across 3 runs on at least 4 of 5 fixtures.
- [ ] Perf: job latency p95 under 45 s; cost per run printed.

### P12: Dodge minigame (review-gated, first to cut)

- [ ] Depends on: P6.
- [ ] One change: obstacles high/low; duck = nose below the standing baseline by more than X, jump = hips above the baseline.
- [ ] Unit: the baseline calibration and duck/jump detector on synthetic sequences.
- [ ] Live: a scripted landmark replay clears 5/5 obstacles.

### P13: Portfolio package

- [ ] Depends on: everything that landed.
- [ ] See section 7.

---

## 6. Cost estimate (estimate, not a quote)

Assumed demo traffic per month: 10 families, 500 sessions, 20k API requests, 60 coach reports, 15 Plan Lab runs, 50 eval-run reports, 2 GB served. Prices are list prices for us-east-1 or Singapore where I found them; Singapore-sourced Bedrock prices may differ.

| Service | Basis | Est. / month |
| --- | --- | --- |
| Bedrock, Claude Haiku 4.5 (global profile, about $1 in / $5 out per 1M tokens, [price list](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrockFoundationModels/current/us-east-1/index.csv)) | report ≈ 12k in + 2k out ≈ $0.022; Plan Lab ≈ $0.06; 110 reports + 15 labs | **≈ $3.3** (≈ $0.35 on Haiku 5.5 if usable) |
| Lambda | always-free 1M requests + 400k GB-s ([Lambda pricing](https://aws.amazon.com/lambda/pricing/)) | $0 |
| API Gateway HTTP API | $1.25 per 1M in Singapore ([source](https://clowdey.ai/aws-bill/api-gateway/apigatewayhttprequest/)) | ≈ $0.03 |
| DynamoDB on-demand | a few thousand writes, tens of thousands of reads, < 1 GB | < $0.10 |
| S3 (web + recordings) | < 1 GB, few requests | < $0.10 |
| CloudFront | pay-as-you-go always-free 1 TB + 10M requests ([CloudFront pricing](https://aws.amazon.com/cloudfront/pricing/)) | $0 |
| Cognito | 10k MAU free (Lite/Essentials) | $0 |
| CloudWatch | logs < 1 GB, about 6 custom metrics, 1 dashboard, 2 alarms | ≈ $0–3 (verify on the CloudWatch pricing page) |
| Budgets | monitoring budgets are free | $0 |
| **Total** | | **≈ $3–7 / month**, covered by sign-up credits |

Worst case if the URL leaks: throttling, the per-family quota (5 reports/day) and reserved concurrency 2 bound Bedrock spend. The $10 budget emails before it matters.

### Full parity (phases 4–14)

The extra games, Rooftop Rush, and Phone Cam do not add a priced line. Pose still runs in the browser. The Three.js chunk and the MediaPipe model are static files on CloudFront, inside the 1 TB free tier already in the table. Phone Cam reuses this HTTP API: four unauthenticated routes at 2 requests per second, a 10-minute `PAIR#` item, and no TURN server and no WebSocket API. Game and party recordings stay off unless the family opts in. A daily alarm fires when Bedrock input tokens pass 1,000,000, about $1 at the Haiku 4.5 input price above. The monthly estimate stays **≈ $3–7**.

---

## 7. Portfolio deliverables

- [ ] **Public GitHub repo** `movenest` (MIT), green CI badge, no secrets, sensible commit history (one commit per PR above).
- [ ] **Live demo URL** (CloudFront). Guest mode works without sign-up; a signed-in family unlocks the coach.
- [ ] **Architecture diagram** (the mermaid in section 1, rendered in README) plus a sequence diagram of the coach job (POST → 202 → worker → Bedrock tool calls → DynamoDB → poll).
- [ ] **README showcase**: the problem, a 20-second GIF, the architecture, and "Decisions and trade-offs" linking short ADRs in `docs/adr/`: CDK vs Amplify Gen 2; HTTP API + async jobs vs streaming; single-table DynamoDB; landmarks-only privacy; hand-written Converse tool loop vs Bedrock Agents; model choice + cost; OIDC CI/CD. Add an "AI engineering" section: tool design, structured output + repair, groundedness evals, cost per report, guardrails.
- [ ] **Cost and ops page** (`docs/operations.md`): the budget, the dashboard screenshot, the alarm list, how to tear down (`cdk destroy`).
- [ ] **2–3 min demo video**: 0:00 hook (family squats; skeletons for 2 people) → 0:30 minigame + yoga → 1:00 leaderboard/history → 1:20 Ask Coach, the report cites real sessions → 1:50 Plan Lab (if built) → 2:10 architecture and CI/CD in 30 s (diagram, GitHub Actions run, dashboard) → 2:40 close.
- [ ] **LinkedIn post outline**:
  1. Hook: "My kids now ask to do squats. Here's the AWS + GenAI stack behind it."
  2. What it is, in one line + the video.
  3. Three engineering decisions: pose runs on-device (privacy, zero inference cost); an async Bedrock tool-using coach with groundedness evals; IaC + OIDC CI/CD with budget guardrails.
  4. One number: cost per coach report and monthly running cost.
  5. What I learned moving from AWS certs to hands-on (honest, specific).
  6. Links: repo, live demo; ask for feedback.

---

## 8. Open decisions for the owner

1. **GitHub repo**: create `movenest` (public) under your account, or give this agent access. Nothing has been pushed yet.
2. **AWS account plan**: Paid plan (recommended; needed for cross-Region Bedrock profiles and Marketplace models) vs staying on the Free plan (the coach would need a different Region/model and may still be blocked).
3. **Model**: Claude Haiku 4.5 (verified from Singapore, needs the form) vs Haiku 5.5 (about 10× cheaper, Singapore availability unverified; P0 checks it) vs Amazon Nova (first-party, no Anthropic form).
4. **Auth UX**: Cognito email sign-up + local guest mode (recommended) vs also publishing a demo family login for recruiters (convenient; raises abuse risk, mitigated by quota and budget).
5. **Plan Lab**: keep as the stretch feature (recommended) or cut now to protect polish time.
6. **Region**: ap-southeast-1 (recommended) vs us-east-1 (every model in-Region; about 200 ms more API latency from Vietnam).
7. **Custom domain**: CloudFront default domain (free) vs a Route 53 domain (yearly fee, nicer portfolio link).
8. **Family data policy**: store first names/nicknames only and landmarks only, never images. Confirm, and pick the recording retention (30 days proposed).

---

## Principles applied (pstack)

- **Foundational Thinking**: types (`SessionResult`, discriminated `Score`, `Job<T>`, `CoachReport.evidence`) are fixed before any phase. That is why P1 lands first and the day-1 `SessionRecord` is redesigned rather than extended.
- **Boundary Discipline**: zod parsing only at the edges (API bodies, Bedrock tool inputs and final output, API responses in web). `familyId` comes only from the JWT. Rep, yoga and plan checks stay pure functions.
- **Type System Discipline**: branded IDs keep `PlayerId` and `SessionId` from being swapped; `Job<T>` makes "done without result" unrepresentable.
- **Laziness Protocol**: one `api` Lambda router instead of one per route, a single table with no GSI, `BucketDeployment` + `config.json` instead of a second deploy pipeline, async polling instead of a streaming REST API.
- **Sequence Work into Verifiable Units**: one PR per change, each with unit, live and perf boxes and a pass/fail line; the web and cloud tracks are independent so either can slip without blocking the other.

## What stays unproven until executed

- Claude Haiku 5.5 callability from `ap-southeast-1` (P0 check).
- Real-webcam squat counting with a moving person. Day 1 was verified with a still photo through both demo mode and Chrome's fake camera; rep counting is covered only by unit tests.
- The exact Bedrock IAM resource list for global inference profiles (P8 live box).
- All latency and cost numbers above are estimates until the P4 and P8 perf boxes measure them.
