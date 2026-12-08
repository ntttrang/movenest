# MoveNest

**Your body is the controller.**

MoveNest is a browser app where a family plays games and works out by moving in front of a laptop webcam. There's nothing to install and no controller. Pose tracking runs entirely in the browser with MediaPipe. Laptop camera frames stay on the laptop; optional Phone Cam streams phone video over the local network to the laptop for inference and does **not** send video to AWS.

It is a portfolio project: a real-time computer-vision front end plus hands-on **AWS serverless** and **Amazon Bedrock GenAI** engineering — original names, characters (Kip, Pia, Tock, Chef Bao), and procedurally generated art.

**Credit.** Gameplay ideas inspired by [Fire Motion](https://devpost.com/software/fire-motion) (Devpost hackathon project, Fire TV). MoveNest is an independent, from-scratch web implementation with original code, names, characters and procedurally generated art, plus its own AWS + AI backend.

## Highlights

- **Serverless AWS** in CDK: Cognito, HTTP API, Lambda, DynamoDB, S3, CloudFront, CloudWatch (plus Budgets and Bedrock IAM)
- **AI coach** on Amazon Bedrock (Claude Haiku 4.5) — async Converse tool loop, Plan Lab, offline eval harness (`npm run eval:coach`, 8/8 fixtures)
- **In-browser pose engine** — MediaPipe, torso-length normalization (`L`), mirror-invariant pose matching, one-cue form coaching
- **Phone Cam** — WebRTC from phone to laptop (STUN; no TURN); inference stays on the laptop
- **Quality bar** — **609** unit tests (`npm test`), **55 kB** first-load gzip gate (`npm run budget`; measured **54.96 kB**), GitHub Actions CI + gated OIDC deploy
- **AI PR-review agent** — OpenAI Responses loop with self-check, CodeRabbit / Sourcery alongside; eval harness under `evals/ai-review/`
- **Cost** — about **$3–7 / month** for light demo use ([PLAN.md](./PLAN.md#6-cost-estimate-estimate-not-a-quote))

## Status

Product UI, offline backend, and CI are green on `main`. Guest mode needs no AWS. Deploy waits on your account steps in [docs/SETUP-AWS.md](./docs/SETUP-AWS.md). How it was built with AI: [docs/AI-WORKFLOW.md](./docs/AI-WORKFLOW.md). Observability: [docs/OBSERVABILITY.md](./docs/OBSERVABILITY.md).

| Layer | In the tree |
| --- | --- |
| Product | Nest Party, Breathe & Bend, Nest Gym, focused arcade (5 games), Bedrock coach / Plan Lab, Phone Cam (QR), Ready Check, carousel home |
| AWS | CDK stack above; deploy gated until `AWS_DEPLOY_ENABLED=true` |
| CI | Unit + e2e + bundle gate + CDK synth; see [CI and AI review](#ci-and-ai-review) for reviewer triggers and prerequisites |

## What you can play

Demo beats: [docs/DEMO-SCRIPT.md](./docs/DEMO-SCRIPT.md). Design notes (inspiration → MoveNest names): [docs/DESIGN-NOTES.md](./docs/DESIGN-NOTES.md).

| Kind | In the catalog |
| --- | --- |
| **Nest Party** | Seeded 3 / 5 rounds from the five focused games (Dumpling Catch, Jelly Bonk, Statue Stop, Dragon Paddle, Rooftop Rush). Marathon stays gated until nine games are visible again |
| **Breathe & Bend** | Visible sessions: Little Tree Adventure, Sunrise Stretch, Moon Breath. Visible poses: Mountain, Tree, Chair, Warrior II, Goddess. Ghost outline turns green limb by limb; holds need match + stillness |
| **Nest Gym** | Visible singles: Squat, Jumping Jack, High Knees. Circuits: Wake-Up Five, Family Circuit (2P). One cue at a time. Hidden exercises still run as steps inside those circuits |
| **Arcade** | Five focused games: Dumpling Catch, Rooftop Rush (Tock / Three.js lazy), Statue Stop, Jelly Bonk, Dragon Paddle. Other arcade titles stay in code with `hidden: true` — flip the flag (or `?showHidden=1`) to re-enable |
| **Coach** | Async Bedrock Converse tool loop over sessions, catalog, programs, and match history. Plans that misstate catalog minutes are dropped. Plan Lab ranks alternatives via the deployed Bedrock coach (sign-in required) |
| **Phone Cam** | Laptop shows a scannable QR + 6-digit code. Without AWS, the laptop serves pairing and the QR uses its LAN address. With Cognito configured, pairing stays on the AWS `/pair` routes. Video is WebRTC STUN only (no TURN) |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    Phone[Phone Cam STUN] --> Cam[Webcam or phone stream]
    Cam --> MP["MediaPipe Pose<br/>on-device"]
    MP --> Acts["Activities<br/>party · gym · yoga · rooftop · comet"]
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
  Fn --> CW[CloudWatch<br/>dashboard + alarms]
  W --> CW
  GH[GitHub Actions] -->|OIDC| CDK[AWS CDK deploy]
```

Phone video stays on the LAN peer connection — it is not uploaded. Pairing is a few HTTP polls that exchange SDP (which can include ICE/network-address metadata) with a short TTL. Key decisions and rejected alternatives: [PLAN.md](./PLAN.md). ADRs: [docs/adr](./docs/adr).

- **Pose stays in the browser.** Cloud sync (when signed in) stores sessions, scores, player names, match records, landmark recordings, coach jobs, and short-lived Phone Cam pairing payloads — never video frames.
- **CDK (TypeScript)** owns Cognito, the HTTP API, Lambdas, DynamoDB, S3 (web + recordings), CloudFront, Bedrock IAM, Budgets, and CloudWatch.
- **Bedrock AI coach** is an async job with schema / groundedness / safety evals (`npm run eval:coach`).
- **Guardrails:** Cognito JWT, API throttling, per-family coach quota, Lambda reserved concurrency, $10/month Budgets **email** alerts, least-privilege IAM, Bedrock token **alarm** (notify; they do not hard-stop spend by themselves).

## Tech stack

| Area | Choice (resolved in this checkout) |
| --- | --- |
| Runtime | Node.js ≥ 20.19 (CI uses 22); TypeScript 5.9; Vite 6.4; Vitest 3.2 |
| Front end | MediaPipe Pose Landmarker 0.10.35 (vendored WASM, CDN fallback); Amplify Auth 6.22; Three.js 0.170 (Rooftop Rush only); zod 4.x |
| AWS | CDK 2.27x / CLI 2.1149; API Gateway HTTP API; Lambda (Powertools); DynamoDB; S3; Cognito; CloudFront; Bedrock Claude Haiku 4.5; CloudWatch |
| Region | `ap-southeast-1` (Singapore); CloudFront global |

## Repo layout

```
shared/     Domain, catalog, recordings, leaderboard ranking (workspace package)
web/        Vite app: camera, pose, engine, activities, home, Phone Cam, auth UI
backend/    CDK stack + Lambda api / coachWorker + coach evals
scripts/    AWS setup, bundle budget, MediaPipe vendor, OpenAI PR reviewer
evals/      OpenAI reviewer eval harness (manual; not normal CI)
docs/       Setup, design notes, ADRs, demo script, reviews, observability
.github/    CI, deploy (gated), CodeRabbit trigger, OpenAI review (+ eval)
```

## Run locally

Requires Node.js 20.19+ or 22.12+ and a desktop browser with a webcam (Chrome or Edge recommended).

```bash
npm install
npm run build -w @movenest/shared
npm run vendor:mediapipe # optional; web prebuild also vendors WASM for offline/CDN-free loads
npm run dev              # http://127.0.0.1:5173 (guest / localStorage)
npm test                 # shared + web + backend + OpenAI reviewer unit tests
npm run build            # shared, web, backend
npm run budget           # first-load gzip gate (needs web build)
npm run synth            # CDK synth (no AWS credentials)
npm run eval:coach       # coach harness vs mocked Bedrock
npm run eval:motion      # motion primitive evals
npx playwright install chromium
npm run test:e2e         # Playwright fixture smokes (CI sets RUN_E2E=1)
```

AWS account setup (Identity Center, Bedrock Haiku 4.5, CDK bootstrap, OIDC deploy, demo family): **[docs/SETUP-AWS.md](./docs/SETUP-AWS.md)**.

```bash
aws sso login --profile movenest
npm run setup:aws              # or step through:
npm run setup:aws:preflight
npm run setup:aws:bedrock
npm run setup:aws:bootstrap
npm run setup:aws:deploy
npm run setup:aws:seed
npm run setup:aws:github
npm run teardown:aws           # destroy when finished
```

Camera access needs a secure context (`localhost` or HTTPS). **Try demo pose** / `?camera=fixture:*` exercise the pipeline without a webcam.

### Phone Cam on your Wi-Fi (no AWS)

Guest mode can pair a phone without Cognito or a deployed API. The laptop is the signaling point. Video stays peer-to-peer (STUN only, no TURN). When `config.json` has `apiBaseUrl`, `userPoolId`, and `userPoolClientId`, the laptop keeps using the AWS `/pair` routes. If any of those is missing, pairing stays on the laptop.

```bash
npm install
npm run build -w @movenest/shared
npm run dev:phone          # https://localhost:5173 and https://<lan-ip>:5173
```

On the laptop, open that URL, open an activity such as Squats (the home screen does not show the button), and press **Use phone camera**. One QR and a 6-digit code appear. The QR points at the laptop's LAN address, not `localhost`, so the phone can open it. Scan it (or type the address under the code). On the phone, tap **Start phone camera** and leave the page open. Both devices need the same Wi-Fi.

`npm run dev` stays on `http://127.0.0.1:5173` for the laptop webcam and does not advertise a LAN address. A phone cannot use that loopback URL. `npm run preview:phone` serves a production build the same way (`npm run build` first). If the laptop joins a different Wi-Fi, stop the server and start it again so the certificate includes the new address.

The dev server generates a self-signed certificate in `web/.phone-cam-cert/` (gitignored; the private key is not committed). OpenSSL must be on `PATH` (macOS, most Linux, and Git for Windows). The terminal prints the certificate SHA-256 fingerprint. Phone browsers only allow the camera on HTTPS, and they do not trust this certificate yet. Accept the warning **once** on the phone, and stop if the fingerprint the phone shows is different:

- **Android Chrome:** Advanced → Proceed to the address (unsafe).
- **iPhone Safari:** Show Details → visit this website. If iOS will not continue, open the same address in Safari, accept the warning, then scan the QR again.

The laptop browser shows the same warning for `https://localhost:5173`. After it is accepted, the phone page can start the camera.

### Troubleshooting

**`Cannot find module @rollup/rollup-darwin-arm64` (Apple Silicon / other OS)** — npm can prune platform optionalDependencies from `package-lock.json` when the lockfile is regenerated with `node_modules` already present ([npm/cli#4828](https://github.com/npm/cli/issues/4828)). Prefer `npm ci` from a clean tree. If `npm run dev` still fails after a pull:

```bash
rm -rf node_modules package-lock.json
npx npm@11 install          # rewrite the lock with every OS/CPU optional package
npm ci                      # or npm install
```

`npm test` runs `scripts/check-lockfile-platforms.mjs` so the darwin/linux/win rollup and esbuild entries cannot disappear unnoticed.

### Environment and secrets

Local setup copies [`.env.example`](./.env.example) → `.env.local` (gitignored) for non-secret values such as `BUDGET_EMAIL`. **No secrets belong in the README or in git.**

| Name | Where | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | GitHub **repository secret** (owner adds) | OpenAI PR reviewer (skips green if unset) and the **manual** `openai-review-eval` / `eval:ai-review` harness (requires the key; fails if missing). See [docs/AI-REVIEW.md](./docs/AI-REVIEW.md) |
| `CODERABBIT_TRIGGER_TOKEN` | Optional repo secret | Human-authored `@coderabbitai review` trigger |
| `AWS_DEPLOY_ENABLED` | Repo **variable** | Must be `true` before the deploy workflow touches AWS |
| Deploy role / account IDs | Secrets/vars from SETUP-AWS | OIDC deploy only; no long-lived AWS access keys |

## CI and AI review

| Workflow / bot | Role |
| --- | --- |
| [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) | `npm ci` → shellcheck → `npm test` → web build → **`npm run budget`** → backend build → CDK synth → Playwright |
| [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml) | OIDC `cdk deploy` on `main`, gated by `AWS_DEPLOY_ENABLED` |
| **CodeRabbit** | GitHub App + [`.coderabbit.yaml`](./.coderabbit.yaml); [coderabbit-trigger.yml](./.github/workflows/coderabbit-trigger.yml) posts `@coderabbitai review` |
| **Sourcery** | Free GitHub App on public PRs (inline findings; no config in this repo) |
| **OpenAI PR reviewer** ([PR #17](https://github.com/ntttrang/movenest/pull/17)) | Agentic Responses loop → self-check → COMMENT-only review on **same-repo, non-draft** PRs to `main` when `OPENAI_API_KEY` is set (forks/drafts skipped). Manual eval: `openai-review-eval.yml` / `npm run eval:ai-review` (key required) |

Details, risk notes, and key setup: [docs/AI-REVIEW.md](./docs/AI-REVIEW.md). Roadmap toward a stronger reviewer: [docs/reviews/ai-review-10-of-10.md](./docs/reviews/ai-review-10-of-10.md).

## Tests, bundle, coach eval

Measured in this checkout (build shared first, same order as CI):

| Check | Command | Result |
| --- | --- | --- |
| Unit tests | `npm test` | **609** passing — shared 40, web 396, backend 83, OpenAI reviewer 77, reviewer-eval 13 |
| First-load JS | `npm run build -w @movenest/web && npm run budget` | **54.96 kB** gzip (entry 28.38 + zod 26.58); gate **≤ 55 kB** |
| Coach eval | `npm run eval:coach` | **8/8** offline fixtures PASS; p95 latency 5 ms (budget 25 000 ms) |

Chunk history: [docs/PERF.md](./docs/PERF.md). Live Bedrock is opt-in after SETUP-AWS — forward the flag into the workspace script:

```bash
npm run eval:coach -w @movenest/backend -- --live
```

(`npm run eval:coach -- --live` from the root does **not** pass `--live` through today.)

## Cost

Estimate for light demo use (details in [PLAN.md](./PLAN.md#6-cost-estimate-estimate-not-a-quote)): **≈ $3–7 / month**, mostly Bedrock tokens, covered by sign-up credits when present. Phone Cam adds no TURN and no WebSocket API. A $10 Budgets alert and a daily Bedrock input-token alarm **notify** (email/SNS); quotas and throttling are the hard spend bounds.

## Docs

| Doc | Contents |
| --- | --- |
| [docs/DESIGN-NOTES.md](./docs/DESIGN-NOTES.md) | Inspiration → MoveNest naming / design mapping |
| [docs/DEMO-SCRIPT.md](./docs/DEMO-SCRIPT.md) | ~3 min demo script and extra beats |
| [docs/reviews/](./docs/reviews/) | Phase notes and AI-review roadmap |
| [docs/SETUP-AWS.md](./docs/SETUP-AWS.md) | Account, Bedrock, CDK, OIDC, seed family |
| [docs/OBSERVABILITY.md](./docs/OBSERVABILITY.md) | Dashboard, alarms, Powertools |
| [docs/AI-REVIEW.md](./docs/AI-REVIEW.md) | CodeRabbit + OpenAI reviewer |
| [PLAN.md](./PLAN.md) | Architecture decisions and cost table |

## Known limitations

- **No live Bedrock check in this environment** — offline coach eval is green; `--live` needs your account.
- **No physical phone in CI** — local `/pair` routes, the LAN QR, and a two-browser WebRTC exchange (fake camera) are covered. A handset was not on the Wi-Fi, so the certificate warning was not tapped on a real phone.
- **No demo video yet** — [docs/DEMO-SCRIPT.md](./docs/DEMO-SCRIPT.md) and fixture Playwright shots stand in.
- Verified with demo pose / Chrome fake camera / fixtures more than with a person on a real webcam; GPU FPS on a laptop is unmeasured here.
- MediaPipe prefers vendored WASM under `web/public/vendor/mediapipe/`; CDN (jsDelivr / Google Storage) is the runtime fallback.
- Cognito, cloud sync, live coach, and Plan Lab need a deployed stack and `config.json`; guest mode works without them.

## License

[MIT](./LICENSE)
