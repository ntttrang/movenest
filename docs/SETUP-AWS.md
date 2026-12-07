# MoveNest AWS setup checklist

You already have an AWS account and credits. This guide gets MoveNest from this repo to a live CloudFront URL in **ap-southeast-1 (Singapore)**.

**Preferred path:** run the idempotent scripts under `scripts/` (see below). Manual console/CLI steps remain as fallback and explanation.

Estimated time: ~15–30 minutes with scripts after SSO works; 60–90 minutes the first time if you also create Identity Center by hand.

---

## What cannot be automated

Do these yourself (browser / account owner actions). The scripts will stop with clear next steps if they are missing:

| Manual step | Why |
| --- | --- |
| Create the AWS account (and attach credits) | Account root / billing ownership |
| Enable **IAM Identity Center**, create your user, attach **AdministratorAccess** | Org/IdC setup is console-first |
| Browser **SSO login** (`aws sso login --profile movenest`) | Needs interactive IdP login |
| Optional: Billing → Free Tier usage alerts | Console preference toggle |

Everything after a working `movenest` AWS profile is scripted and safe to re-run (skips what already exists).

---

## 0. What you will create

| Piece | Purpose |
| --- | --- |
| IAM Identity Center user (or admin IAM user) | Day-to-day login; never use the root user |
| CDK bootstrap in `ap-southeast-1` | Lets `cdk deploy` publish assets |
| GitHub OIDC deploy role | GitHub Actions deploys without long-lived keys |
| Budgets $10 alert | Emails you before spend surprises you (CDK stack) |
| Bedrock access to Claude Haiku 4.5 | Powers the AI coach |
| First `cdk deploy` | Hosts the app + API |
| Demo family user | Recruiter login (password in SSM, not in git) |

Default domain: CloudFront `*.cloudfront.net` (no custom domain).

---

## Scripted setup (primary)

### Prerequisites (manual)

1. Install [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html), Node 22+, and [GitHub CLI](https://cli.github.com/) (`gh auth login`).
2. Enable IAM Identity Center; create your user + AdministratorAccess permission set.
3. Add an SSO profile named `movenest` — copy from [`scripts/aws-config.example`](../scripts/aws-config.example) into `~/.aws/config` and fill placeholders (or run `aws configure sso`).
4. Log in:

```bash
aws sso login --profile movenest
```

5. In the repo:

```bash
cd movenest
npm ci
cp .env.example .env.local   # set BUDGET_EMAIL=you@example.com
```

### One command

```bash
npm run setup:aws
# equivalent: bash scripts/setup-aws.sh
```

This runs, in order:

| Step | Script | What it does |
| --- | --- | --- |
| `preflight` | `scripts/preflight.sh` | Checks node/npm/aws/cdk/gh; `sts get-caller-identity` on profile `movenest`; region `ap-southeast-1` |
| `bedrock` | `scripts/bedrock-access.sh` | Ensures Anthropic FTU form + Haiku 4.5 agreement via CLI; tiny Converse test invoke |
| `bootstrap` | `scripts/bootstrap.sh` | `cdk bootstrap` only if `CDKToolkit` is missing |
| `deploy` | `scripts/deploy.sh` | Build + `cdk deploy`; writes gitignored `.movenest-outputs.env` |
| `seed-demo` | `scripts/seed-demo.sh` | Create/reset `demo@movenest.app`; store password in SSM `/movenest/demo-family` (not printed) |
| `github-setup` | `scripts/github-setup.sh` | `gh variable set` `AWS_DEPLOY_ROLE_ARN`, `BUDGET_EMAIL`, `AWS_DEPLOY_ENABLED=true` |

Useful variants:

```bash
npm run setup:aws -- --dry-run          # print commands; no AWS mutations
npm run setup:aws -- --step preflight   # single step
npm run setup:aws -- --list-steps
npm run setup:aws:seed -- --print-password   # show demo password once
bash scripts/teardown.sh                # cdk destroy (prompts unless --yes)
```

npm aliases: `setup:aws:preflight`, `setup:aws:bedrock`, `setup:aws:bootstrap`, `setup:aws:deploy`, `setup:aws:seed`, `setup:aws:github`.

**Checks after a full run**

```bash
aws sts get-caller-identity --profile movenest
cat .movenest-outputs.env          # CloudFrontURL, ApiUrl, Cognito ids, DeployRoleArn
curl -sI "$(grep CloudFrontURL .movenest-outputs.env | cut -d= -f2-)" | head -n 1
gh variable list --repo ntttrang/movenest
```

Sign in on the live site with the demo user (password from SSM). Ask Coach once a squat session exists.

---

## Manual fallback (same order as the scripts)

Use this if a script cannot run in your environment, or to understand what each step is doing.

### 1. Console access (do not use root day-to-day)

1. Sign in to the [AWS Management Console](https://console.aws.amazon.com/) with a user that can create IAM/Identity Center resources.
2. Prefer **IAM Identity Center**: enable it in your home Region (Singapore is fine), create a user for yourself, attach permission set **AdministratorAccess**, and give yourself console + AWS access portal credentials.
3. Install the [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) on your laptop.
4. Configure SSO (see also `scripts/aws-config.example`):

```bash
aws configure sso
# SSO start URL: from the Identity Center portal
# SSO Region: ap-southeast-1 (or your Identity Center Region)
# Account + role: the AdministratorAccess assignment
# CLI default Region: ap-southeast-1
# Profile name: movenest
```

**Check:**

```bash
aws sts get-caller-identity --profile movenest
aws configure get region --profile movenest
# expect: ap-southeast-1
```

Fallback if Identity Center is blocked: create an IAM user with MFA, AdministratorAccess, and access keys; put them only in `~/.aws/credentials` under profile `movenest`. Delete the keys after GitHub OIDC deploy works.

---

### 2. Billing guardrails (optional console; CDK also creates a $10 budget)

1. Open **Billing → Billing preferences**. Enable **Receive Free Tier usage alerts** if shown.
2. Open **Billing → Budgets → Create budget** (optional duplicate of the stack budget).
3. Budget type: **Cost budget**. Period: **Monthly**. Amount: **10 USD**.
4. Alerts: email at **50%** and **80%** actual, and **100%** forecasted. Use an email you read.

The CDK stack creates/manages a budget named `MoveNest-Monthly` using `BUDGET_EMAIL`.

**Check:** Budgets list shows a $10 monthly budget; you receive the confirmation email if AWS sends one.

---

### 3. Enable Claude Haiku 4.5 on Bedrock

Prefer: `npm run setup:aws:bedrock` (submits `put-use-case-for-model-access`, creates the foundation model agreement when needed, test-invokes the inference profile).

Manual console path:

1. Switch the console Region to **Asia Pacific (Singapore) `ap-southeast-1`**.
2. Open **Amazon Bedrock → Model catalog** (or Model access).
3. Find **Claude Haiku 4.5** (Anthropic).
4. Submit Anthropic’s **first-time use** form if prompted (required for Anthropic models earlier than Opus 4.7 on the classic runtime path).
5. Ensure your IAM principal can subscribe via Marketplace: `aws-marketplace:Subscribe`, `ViewSubscriptions`, `Unsubscribe` (admins already have this).
6. Open the Bedrock **Chat / Playground**, select inference profile  
   `global.anthropic.claude-haiku-4-5-20251001-v1:0`, send “Say hello in one sentence.”

**Check:**

```bash
aws bedrock list-inference-profiles \
  --region ap-southeast-1 \
  --profile movenest \
  --query "inferenceProfileSummaries[?contains(inferenceProfileId, 'haiku-4-5')].inferenceProfileId" \
  --output text
```

You should see a global Haiku 4.5 profile id. Playground must return text without `AccessDeniedException`.

If access fails for 15 minutes after the form: wait for the Marketplace subscription email, re-check payment method on the account, then retry.

The app reads `MODEL_ID` from the Lambda environment (default `global.anthropic.claude-haiku-4-5-20251001-v1:0`). You can later point it at Nova or Haiku 5.5 without code changes beyond config.

Optional env for the scripted form: `BEDROCK_COMPANY_NAME`, `BEDROCK_COMPANY_WEBSITE`, `BEDROCK_INDUSTRY`, `BEDROCK_INTENDED_USERS` (`0`/`1`/`2`), `BEDROCK_USE_CASES` — see `.env.example`.

---

### 4. Create the GitHub repository

Already done for this project (`ntttrang/movenest`). For a fork, update CDK context `githubOwner` / `githubRepo` and the deploy role trust before `github-setup`.

In the repo: **Settings → Secrets and variables → Actions → Variables** — the `github-setup` script sets `AWS_DEPLOY_ROLE_ARN`, `BUDGET_EMAIL`, and `AWS_DEPLOY_ENABLED=true`. Leave `AWS_DEPLOY_ENABLED` unset until the first local deploy has created the OIDC role.

---

### 5. Bootstrap CDK in Singapore

Prefer: `npm run setup:aws:bootstrap` (no-ops if `CDKToolkit` exists).

```bash
cd movenest
npm ci
npm run build -w @movenest/shared
npm run build -w @movenest/backend

export AWS_PROFILE=movenest
export CDK_DEFAULT_REGION=ap-southeast-1
export CDK_DEFAULT_ACCOUNT=$(aws sts get-caller-identity --query Account --output text)

npx cdk bootstrap aws://$CDK_DEFAULT_ACCOUNT/ap-southeast-1 --profile movenest
# from backend/: npm run synth -w @movenest/backend first to confirm the app entry
```

**Check:** CloudFormation stack `CDKToolkit` is `CREATE_COMPLETE` in `ap-southeast-1`.

---

### 6. First manual deploy (before OIDC)

Prefer: `npm run setup:aws:deploy` (reads `BUDGET_EMAIL` from env / `.env.local`, writes `.movenest-outputs.env`).

```bash
cd movenest
export BUDGET_EMAIL=you@example.com
export AWS_PROFILE=movenest
npm run build
npm run synth -w @movenest/backend
(cd backend && npx cdk deploy --all --require-approval never --profile movenest)
```

When it finishes, copy stack outputs:

- `CloudFrontURL`
- `ApiUrl`
- `UserPoolId`
- `UserPoolClientId`
- `DeployRoleArn`

Open `CloudFrontURL` over HTTPS. Click **Try demo pose** — the skeleton should draw (same as local). Guest mode still uses localStorage until you sign up.

**Check:**

```bash
curl -sI "$CloudFrontURL" | head -n 1    # HTTP/2 200
curl -s "$CloudFrontURL/config.json"     # apiBaseUrl and Cognito ids filled
```

---

### 7. GitHub OIDC deploy role

The CDK stack creates:

- OIDC provider `token.actions.githubusercontent.com` (if not already in the account)
- Role `movenest-gha-deploy` trusted only for  
  `repo:ntttrang/movenest:ref:refs/heads/main`  
  with permission to **assume CDK bootstrap roles only** (`cdk-hnb659fds-*`).

Prefer: `npm run setup:aws:github` to set repository variables from stack outputs.

| Variable | Value |
| --- | --- |
| `AWS_DEPLOY_ROLE_ARN` | ARN of `movenest-gha-deploy` (`DeployRoleArn` output) |
| `BUDGET_EMAIL` | your alert email |
| `AWS_DEPLOY_ENABLED` | `true` |

**Check:** Actions → **Deploy** workflow on `main` configures AWS via OIDC (no `AWS_ACCESS_KEY_ID` secret exists) and `cdk deploy` succeeds. A no-op commit should redeploy cleanly.

---

### 8. Seed the demo family (recruiter login)

Prefer: `npm run setup:aws:seed` (password only printed with `--print-password`).

Never commit the password.

```bash
POOL_ID=...   # from stack output UserPoolId
REGION=ap-southeast-1

aws cognito-idp admin-create-user \
  --user-pool-id "$POOL_ID" \
  --username demo@movenest.app \
  --user-attributes Name=email,Value=demo@movenest.app Name=email_verified,Value=true \
  --message-action SUPPRESS \
  --region "$REGION" --profile movenest

aws cognito-idp admin-set-user-password \
  --user-pool-id "$POOL_ID" \
  --username demo@movenest.app \
  --password 'REPLACE_WITH_STRONG_PASSWORD' \
  --permanent \
  --region "$REGION" --profile movenest

aws ssm put-parameter \
  --name /movenest/demo-family \
  --type SecureString \
  --value '{"email":"demo@movenest.app","password":"REPLACE_WITH_STRONG_PASSWORD"}' \
  --overwrite \
  --region ap-southeast-1 --profile movenest
```

CDK does **not** create this parameter (CloudFormation cannot create SecureString values).

For recruiters: share the CloudFront URL + demo email/password out of band (1Password, email). Rotate the password after the job search wave.

**Check:** Sign in on the live site with the demo user; `aws ssm get-parameter --name /movenest/demo-family --with-decryption` works for you and is **not** in the repo.

---

### 9. Smoke the AI coach

1. Sign in (your family or demo).
2. Save at least one squat session.
3. Click **Ask Coach** (when the UI is wired) or:

```bash
# after obtaining a JWT from Cognito (Hosted UI or amplify sign-in)
curl -X POST "$ApiUrl/coach/reports" \
  -H "Authorization: Bearer $ID_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"playerId":"PLAYER_ID","days":14}'
# → 202 {"jobId":"..."}
# poll GET /coach/reports/{jobId} until status=done
```

**Check:** Job becomes `done` with a JSON report whose `evidence.sessionIds` exist in your history. CloudWatch log group for `coachWorker` shows token usage metrics.

---

### 10. Tear down

Prefer: `bash scripts/teardown.sh` (confirmation prompt; `--yes` to skip; `--dry-run` supported).

```bash
aws ssm delete-parameter --name /movenest/demo-family --region ap-southeast-1 --profile movenest
(cd backend && npx cdk destroy --all --profile movenest)
```

**Retained on purpose:** `CDKToolkit` bootstrap stack, account-level GitHub OIDC provider, Bedrock agreements / Anthropic use-case, GitHub Actions variables. Empty S3 buckets may need a manual empty if destroy complains.

---

## Troubleshooting

| Symptom | Likely fix |
| --- | --- |
| Preflight: SSO / credentials error | `aws sso login --profile movenest`; check `scripts/aws-config.example` |
| `AccessDeniedException` from Bedrock | Re-run `setup:aws:bedrock`; wait for Marketplace subscription; confirm Paid/credits account can use Marketplace |
| Camera blocked on CloudFront | Must be HTTPS (CloudFront is); check browser site settings |
| GitHub deploy cannot assume role | Trust `sub` must match `repo:ntttrang/movenest:ref:refs/heads/main`; role policy must allow assuming `cdk-hnb659fds-*` |
| Deploy workflow “skips” | Set `AWS_DEPLOY_ENABLED=true` (`setup:aws:github`) |
| Coach jobs stuck `pending` | Check `coachWorker` logs; reserved concurrency / Bedrock permissions on inference profile ARN |
| CORS errors from localhost → API | Use the CloudFront origin or add localhost to HTTP API CORS for local API testing |

---

## Reference links

- [Bedrock model access](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html) (`PutUseCaseForModelAccess`, agreements)
- [Claude Haiku 4.5 global CRIS from Singapore](https://aws.amazon.com/blogs/machine-learning/global-cross-region-inference-for-latest-anthropic-claude-opus-sonnet-and-haiku-models-on-amazon-bedrock-in-thailand-malaysia-singapore-indonesia-and-taiwan/)
- [GitHub OIDC → AWS credentials](https://github.com/aws-actions/configure-aws-credentials)
- [CDK bootstrap](https://docs.aws.amazon.com/cdk/v2/guide/bootstrapping.html)
- Architecture and PR sequence: [PLAN.md](../PLAN.md)
