# MoveNest

**Your body is the controller.**

MoveNest is a browser app where a family plays games and works out by moving in front of a laptop webcam. There's nothing to install and no controller. Pose tracking runs entirely in the browser with MediaPipe, so camera frames never leave the device.

It is a slim take on the idea behind Fire Motion, built as a portfolio project to show hands-on **AWS serverless** and **Amazon Bedrock GenAI** engineering on top of a real-time computer-vision front end.

## Status

| Day | Scope | State |
| --- | --- | --- |
| 1 | Webcam + MediaPipe pose (2 people), skeleton overlay, FPS, squat counter with smoothing + hysteresis, local session storage, unit tests | Done |
| 2–5 | AWS backend (CDK, Cognito, API Gateway, Lambda, DynamoDB, S3, CloudFront), Bedrock AI coach, minigames, yoga, leaderboard, history, coach/Plan Lab UI, Amplify Auth wiring, CI/CD via OIDC | Product UI + offline backend green. **P9** skeleton recordings (presigned S3 upload + History replay) and **P10** CloudWatch dashboard/alarms/Powertools logs are in code — see [docs/OBSERVABILITY.md](./docs/OBSERVABILITY.md). Deploy waits on your AWS steps in [docs/SETUP-AWS.md](./docs/SETUP-AWS.md). How it was built with AI: [docs/AI-WORKFLOW.md](./docs/AI-WORKFLOW.md). |

## Parity

Original names and art only (Kip, Pia, Tock, Chef Bao). Fire TV, Vega, Unity, and an Android app are out of scope. Every row in [the roadmap inventory](./docs/ROADMAP-PARITY.md#23-inventory-table) links to the pull request that landed it. Phases 4–14 are [PR #18](https://github.com/ntttrang/movenest/pull/18).

**Tests:** 515 unit tests (`shared` 40, `web` 392, `backend` 83), plus Playwright fixture smokes. The target was at least 500.

| Kind | What you can play | Commit |
| --- | --- | --- |
| Party | Nest Party, 3, 5, or 9 rounds. Dumpling Catch, Jelly Bonk, Statue Stop, Rain Maker, Pancake Stack, Dragon Paddle, Lantern Keeper, Chef's Order, UFO Weave. Touch Targets and Duck & Jump stay in the 3- and 5-round mix | `08d295b`, `a4f7ba1` |
| Yoga | 28 poses and 9 sessions, including Moon Breath and Starlight Rest. The outline turns green limb by limb | `ed7ce63`, `13280b6` |
| Gym | Ten exercises. Floor push-up, plank, and glute bridge are the standing wall push-up, standing plank, and standing hip hinge. Wake-Up Five, Leg Day Lite, Cardio Burst, Core Builder, and a two-player Family Circuit. Blocks use the catalog minutes | `58c9f8a`, `13280b6` |
| Arcade | Rooftop Rush (Tock fills the empty lane) and Comet Patrol | `7444d90`, `484297b` |
| Coach | Catalog, program, and match-history tools. A plan that misstates a workout’s minutes is dropped | `172cc71` |
| Phone | Phone Cam. The laptop shows a scannable QR plus a 6-digit code and URL; the phone sends video over STUN. Inference stays on the laptop | `2372112` |

```mermaid
flowchart LR
  phone[Phone camera] -->|STUN on the LAN| cam[Laptop webcam or phone stream]
  cam --> pose[MediaPipe on the laptop]
  pose --> runtime[Activity runtime]
  runtime --> party[Nest Party]
  runtime --> yoga[Breathe and Bend]
  runtime --> gym[Nest Gym]
  runtime --> rush[Rooftop Rush]
  runtime --> comet[Comet Patrol]
  runtime --> api[HTTP API]
  api --> db[(DynamoDB)]
  api --> coach[Bedrock coach]
```

Phone video does not go to AWS. Pairing is a few HTTP polls. Decisions: [docs/adr](./docs/adr). Demo beats: [docs/DEMO-SCRIPT.md](./docs/DEMO-SCRIPT.md). Sizes: [docs/PERF.md](./docs/PERF.md). Notes: [docs/reviews/phases-4-14-notes.md](./docs/reviews/phases-4-14-notes.md).

## Run it locally

Requires Node.js 20.19+ or 22.12+ and a desktop browser with a webcam (Chrome or Edge recommended).

```bash
npm install
npm run build -w @movenest/shared
npm run dev          # http://localhost:5173 (guest / local storage)
npm test             # shared + web + backend unit tests
npm run build        # shared, web, backend
npm run synth        # CDK synth (no AWS credentials required)
npm run eval:coach   # coach eval harness against a mocked Bedrock client
```

AWS account setup (Identity Center, Bedrock Haiku 4.5, CDK bootstrap, OIDC deploy, demo family): **[docs/SETUP-AWS.md](./docs/SETUP-AWS.md)** — prefer `npm run setup:aws` after `aws sso login --profile movenest` (see `scripts/`).

Click **Start camera** and allow access. Stand back far enough that hips, knees and ankles are visible; up to two people are tracked, each with their own color and rep counter. **Try demo pose** runs the pipeline on a bundled photo when no webcam is available. **Reset reps** saves the current session and starts a new one.

Camera access needs a secure context: `localhost` works for development, and any deployed copy must be served over HTTPS.

## How it works (day 1)

```
src/
  camera/webcam.ts           getUserMedia with mapped permission/busy/missing errors; demo stream from an image
  pose/landmarker.ts         MediaPipe Pose Landmarker (lite model, VIDEO mode, numPoses = 2)
  pose/drawSkeleton.ts       per-player skeleton on a canvas aligned with the mirrored video
  logic/angles.ts            pure: joint angle, EMA smoothing, knee angle from hip-knee-ankle
  logic/squatCounter.ts      pure: rep state machine (standing ↔ down) with hysteresis
  storage/                   SessionStore interface + localStorage and in-memory implementations
  ui/render.ts               large-type HUD: rep count, "Go lower" / "Good rep!" cues, status
  main.ts                    wiring: camera → pose → counters → HUD → SessionStore
```

- **Squat detection.** The knee angle is the hip–knee–ankle angle, averaged over the sides whose landmarks are visible, then smoothed with an exponential moving average. A rep starts when the smoothed angle drops below 100° and counts when it rises back above 155°. The gap between the two thresholds stops jitter from double counting.
- **Pure logic first.** Angle math and the rep state machine have no DOM or MediaPipe dependency and are covered by Vitest.
- **Storage seam.** Sessions go through `SessionStore` (`save`, `list`, `get`, `clear`). Guest mode uses localStorage; after Cognito sign-in the app swaps in `ApiSessionStore` without branching game code on the store type.
- **Activities.** Squats, Touch Targets, yoga (tree / warrior II / chair) and Duck & Jump share one `ActivityModule` registry. History, leaderboard, coach and Plan Lab panels sit below the stage.

## Target architecture (days 2–5)

```mermaid
flowchart LR
  subgraph Browser
    Phone[Phone Cam STUN] --> Cam[Webcam or phone stream]
    Cam --> MP["MediaPipe Pose<br/>on-device"]
    MP --> Acts["Activities<br/>party · gym · yoga · rooftop"]
    Acts --> Store[SessionStore]
  end
  Browser -->|HTTPS| CF[CloudFront] --> Web[(S3 web bucket)]
  Browser -->|sign in| Cog[Cognito]
  Store -->|JWT| API[API Gateway HTTP API]
  API --> Fn[Lambda api]
  Fn --> DDB[(DynamoDB)]
  Fn -->|presigned PUT| Rec[("S3 recordings<br/>landmarks only")]
  Fn -->|async| W[Lambda coachWorker]
  W -->|Converse + tools| BR[Amazon Bedrock]
  W --> DDB
  GH[GitHub Actions] -->|OIDC| CDK[AWS CDK deploy]
```

Key decisions, each with its reasoning and rejected alternatives in [PLAN.md](./PLAN.md):

- **AWS CDK (TypeScript)** for all infrastructure, so every IAM policy and resource is reviewable code.
- **Pose inference stays in the browser.** Only sessions, scores, landmark recordings and coach requests reach AWS.
- **Bedrock AI coach** as an async job: a hand-written Converse tool-use loop over the family's session history returns a structured report and weekly plan, checked by schema, groundedness and safety evals.
- **Plan Lab** (stretch): generate three alternative weekly plans, verify them with deterministic checks, and let an evaluator model rank them against the player's history.
- **Guardrails**: Cognito JWT auth, API throttling, a per-family coach quota, Lambda reserved concurrency, an AWS Budgets alert, and least-privilege IAM.
- **CI/CD**: GitHub Actions deploys through OIDC, so no long-lived AWS keys are stored.

## Roadmap

Full phase plan, with dependency graph, pass/fail checks, cut-lines and cost estimate: **[PLAN.md](./PLAN.md)**.

- **Day 2** – CDK foundation: S3 + CloudFront hosting, Budgets alert, GitHub OIDC deploy role; CI/CD; Cognito + HTTP API + Lambda + DynamoDB with an API-backed `SessionStore`.
- **Day 3** – Bedrock AI coach (tool use, structured output, async jobs, quota) with an eval harness; family leaderboard and history.
- **Day 4** – Activity registry, Touch Targets minigame, three yoga poses scored by joint angles; **CloudWatch dashboard and alarms (done in code)**; **skeleton recordings to S3 + History replay (done in code)**.
- **Day 5** – Plan Lab if on schedule, the portfolio package (README showcase, ADRs, diagrams, 2–3 min demo video, LinkedIn post) and buffer.

## Coach eval results

Offline harness (`npm run eval:coach`) runs the Bedrock tool loop against a rule-based stand-in and checks schema, groundedness, rest-day and safety rules on five family fixtures from [PLAN.md](./PLAN.md):

| Fixture | Result (offline) |
| --- | --- |
| `new` | PASS |
| `consistent` | PASS |
| `lapsed` | PASS |
| `child` | PASS |
| `two-player` | PASS |

Last offline run in this checkout: **5/5** passed; p95 latency **5 ms** (budget 25 000 ms); highest input token use **2852** on `consistent` (budget 15 000). Live Bedrock is opt-in: `npm run eval:coach -- --live` after [SETUP-AWS.md](./docs/SETUP-AWS.md).

Unit tests in the same checkout: **113** passing (`shared` 12, `web` 35, `backend` 66).

## Known limitations

- Verified in a cloud VM with a still photo, both through demo mode and through Chrome's fake camera. It has not yet been tested with a real webcam and a person squatting; rep counting and yoga holds are covered by unit tests plus demo/fake-camera UI checks.
- Frame rate in the VM was 2–4 FPS on software WebGL; real laptops with GPU acceleration should be much faster, but this is unmeasured.
- Multi-person identity is by detection order, so players can swap counters if they cross paths.
- The MediaPipe WASM runtime and model load from public CDNs (jsDelivr, Google Cloud Storage) at startup.
- `public/sample-pose.jpg` comes from MediaPipe's public test assets; confirm its license before a public launch or replace it.
- Cognito sign-in, cloud session sync, live coach and Plan Lab need a deployed stack and `config.json` from CDK; guest mode keeps working without them.

## License

[MIT](./LICENSE)
