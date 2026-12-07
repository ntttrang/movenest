# How MoveNest was built with AI

This is a real account of the workflow used on this repo — not a generic “AI coding tips” page. Numbers below come from commands run in this tree (`npm test`, `npm run eval:coach`, `npm run synth`, `npm run build`).

## Roles

| Role | What it did here |
| --- | --- |
| **Opus + pstack (`/poteto-mode`)** | Multi-phase planning only. Produced [PLAN.md](../PLAN.md): architecture shapes, rejected alternatives, PR dependency graph, day cut-lines, and cost guardrails. No feature implementation in that pass. |
| **Default implementation model (this agent)** | Executed the plan offline: workspaces, CDK synth, API/coach/evals, then product UI phases (history, activities, auth shell, coach UI). |
| **Owner** | AWS account, GitHub remote, Bedrock access, Cognito demo family — see [SETUP-AWS.md](./SETUP-AWS.md). Not required for local guest mode. |

## Verifiable phases

Work landed as small units that can each be checked without AWS credentials:

1. **Shared domain + leaderboard ranking** — pure functions + Vitest; Saigon week bounds for “this week”.
2. **History / leaderboard UI** — reads any `SessionStore` (guest `LocalSessionStore` or signed-in `ApiSessionStore`).
3. **Activity registry + Touch Targets** — `ActivityModule` seam; 60s round, wrist–disk hits, spawn interval speeds up over time.
4. **Yoga ×3** — joint-angle table, hold while accuracy ≥ 0.8, best hold + average accuracy saved.
5. **Amplify Auth wiring** — `createAuthClient` is a guest no-op without `config.json`; with pool IDs it configures Amplify and swaps to `ApiSessionStore` on sign-in.
6. **Coach UI** — POST report → poll job → render structured report + 7-day plan; HTTP 429 shown as a quota message.
7. **Plan Lab UI + Dodge** — side-by-side plan candidates; duck/jump minigame on the same activity seam.

Each phase keeps `npm test`, `npm run build`, `npm run synth`, and `npm run eval:coach` green before the next.

## Bugs agents caught (and fixed) in this repo

These showed up while implementing, not from invented QA:

- **Demo stream teardown race** — stopping the camera without clearing `stopDemo` left the image canvas writer running; bind/unbind now always clears the previous demo stop handle.
- **TypeScript `erasableSyntaxOnly` vs parameter properties** — constructor param properties failed under the shared TS settings; rewritten to explicit fields.
- **Shared ESM exports** — workspace imports needed `.js` extensions in compiled shared packages so Node and Vite resolve the same graphs.
- **CDK nag / HTTP API throttle / output shape** — stack tests failed until acknowledgements, throttling, and CloudFormation outputs matched what the web `config.json` expects.
- **Bedrock client typing** — Converse tool-loop casts tightened so `tsc` and the offline eval harness agree.
- **Vite workspace root** — `npm run dev` must target `@movenest/web` (root script does); running Vite from the monorepo root resolves the wrong `index.html`.

## Real numbers from this checkout

Captured with the offline toolchain (no AWS credentials):

| Check | Result |
| --- | --- |
| Unit tests | **97** passing (`shared` 8 + `web` 32 + `backend` 57) |
| Coach evals | **5/5** fixtures passed (`new`, `consistent`, `lapsed`, `child`, `two-player`) on the offline rule-based model |
| Eval budgets | p95 latency on that offline run was **5 ms** (budget 25 000 ms); per-report input tokens stayed under the **15 000** budget (highest fixture in that run: `consistent` at 2852 input / 335 output tokens, 2 model calls) |
| CDK | `npm run synth` succeeds with **cdk-nag** AwsSolutions checks and no unacknowledged findings |
| Production web build | Vite build succeeds; Amplify Auth is code-split into separate chunks so guest mode does not pay the auth bundle until sign-in |

Live Bedrock (`npm run eval:coach -- --live`) is optional and needs the owner’s AWS setup — it is not required for CI green.

## What AI did not replace

- Account plan / Bedrock Marketplace / OIDC trust to a real GitHub repo
- Judging whether Haiku 4.5 vs a newer Haiku SKU is callable from `ap-southeast-1`
- A real multi-person squat session in front of a physical webcam (demo/fake-camera verification only in the cloud VM)
