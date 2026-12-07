# MoveNest AWS setup checklist

You already have an AWS account and credits. This guide gets MoveNest from this repo to a live CloudFront URL in **ap-southeast-1 (Singapore)**. Follow the steps in order. Each step ends with a **Check** you can verify before continuing.

Estimated time: 60–90 minutes the first time.

---

## 0. What you will create

| Piece | Purpose |
| --- | --- |
| IAM Identity Center user (or admin IAM user) | Day-to-day login; never use the root user |
| CDK bootstrap in `ap-southeast-1` | Lets `cdk deploy` publish assets |
| GitHub OIDC deploy role | GitHub Actions deploys without long-lived keys |
| Budgets $10 alert | Emails you before spend surprises you |
| Bedrock access to Claude Haiku 4.5 | Powers the AI coach |
| First `cdk deploy` | Hosts the app + API |
| Demo family user | Recruiter login (password in SSM, not in git) |

Default domain: CloudFront `*.cloudfront.net` (no custom domain).

---

## 1. Console access (do not use root day-to-day)

1. Sign in to the [AWS Management Console](https://console.aws.amazon.com/) with a user that can create IAM/Identity Center resources.
2. Prefer **IAM Identity Center**: enable it in your home Region (Singapore is fine), create a user for yourself, attach permission set **AdministratorAccess**, and give yourself console + AWS access portal credentials.
3. Install the [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) on your laptop.
4. Configure SSO:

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

## 2. Billing guardrails (do this before Bedrock)

1. Open **Billing → Billing preferences**. Enable **Receive Free Tier usage alerts** if shown.
2. Open **Billing → Budgets → Create budget**.
3. Budget type: **Cost budget**. Period: **Monthly**. Amount: **10 USD**.
4. Alerts: email at **50%** and **80%** actual, and **100%** forecasted. Use an email you read.
5. (Optional, also done by CDK later) Leave a note that the stack will recreate/manage a budget named like `MoveNest-Monthly`.

**Check:** Budgets list shows a $10 monthly budget; you receive the confirmation email if AWS sends one.

---

## 3. Enable Claude Haiku 4.5 on Bedrock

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

---

## 4. Create the GitHub repository

1. On GitHub, create **public** repo `ntttrang/movenest` (empty: no README, no license — this repo already has them).
2. From your laptop (or ask the agent once the remote exists):

```bash
cd /path/to/movenest
git remote add origin git@github.com:ntttrang/movenest.git
# or: https://github.com/ntttrang/movenest.git
git push -u origin main
```

3. In the repo: **Settings → Secrets and variables → Actions → Variables**  
   - Leave `AWS_DEPLOY_ENABLED` unset or `false` until step 7.  
   - Later set `AWS_DEPLOY_ROLE_ARN`, `BUDGET_EMAIL`.

**Check:** `https://github.com/ntttrang/movenest` shows this code; Actions CI runs on the push.

---

## 5. Bootstrap CDK in Singapore

On your laptop, with Node 22+:

```bash
cd movenest
npm ci
npm run build -w @movenest/shared
npm run build -w @movenest/backend

export AWS_PROFILE=movenest
export CDK_DEFAULT_REGION=ap-southeast-1
# account is detected from the profile:
export CDK_DEFAULT_ACCOUNT=$(aws sts get-caller-identity --query Account --output text)

npx cdk bootstrap aws://$CDK_DEFAULT_ACCOUNT/ap-southeast-1 --profile movenest
```

Run from `backend/` if your CDK app entry expects that (`npm run synth -w @movenest/backend` first to confirm).

**Check:** CloudFormation stack `CDKToolkit` is `CREATE_COMPLETE` in `ap-southeast-1`.

---

## 6. First manual deploy (before OIDC)

Still with `AWS_PROFILE=movenest`:

```bash
cd movenest
export BUDGET_EMAIL=you@example.com   # the email from step 2
npm run build
npm run synth -w @movenest/backend
npx cdk deploy --all --require-approval never --profile movenest
# if the CDK app lives under backend/:
#   (cd backend && npx cdk deploy --all --require-approval never --profile movenest)
```

When it finishes, copy stack outputs:

- `CloudFrontURL`
- `ApiUrl`
- `UserPoolId`
- `UserPoolClientId`

Open `CloudFrontURL` over HTTPS. Click **Try demo pose** — the skeleton should draw (same as local). Guest mode still uses localStorage until you sign up.

**Check:**

```bash
curl -sI "$CloudFrontURL" | head -n 1    # HTTP/2 200
curl -s "$CloudFrontURL/config.json"     # apiBaseUrl and Cognito ids filled
```

---

## 7. GitHub OIDC deploy role

The CDK `BootstrapStack` (or equivalent) creates:

- OIDC provider `token.actions.githubusercontent.com` (if not already in the account)
- Role `movenest-gha-deploy` trusted only for  
  `repo:ntttrang/movenest:ref:refs/heads/main`  
  with permission to **assume CDK bootstrap roles only** (`cdk-hnb659fds-*`).

If you deployed before the GitHub repo existed, update the trust `sub` condition to match `ntttrang/movenest`, then redeploy that stack.

In GitHub → **Settings → Variables**:

| Variable | Value |
| --- | --- |
| `AWS_DEPLOY_ROLE_ARN` | ARN of `movenest-gha-deploy` |
| `BUDGET_EMAIL` | your alert email |
| `AWS_DEPLOY_ENABLED` | `true` |

**Check:** Actions → **Deploy** workflow on `main` configures AWS via OIDC (no `AWS_ACCESS_KEY_ID` secret exists) and `cdk deploy` succeeds. A no-op commit should redeploy cleanly.

---

## 8. Seed the demo family (recruiter login)

Never commit the password.

1. Pick an email like `demo@movenest.app` and a strong password (password manager).
2. Create the Cognito user (console **Cognito → User pools → Users → Create user**, or CLI):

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
```

3. Store credentials in SSM (SecureString), not in git. CDK does **not** create this parameter (CloudFormation cannot create SecureString values); you must run:

```bash
aws ssm put-parameter \
  --name /movenest/demo-family \
  --type SecureString \
  --value '{"email":"demo@movenest.app","password":"REPLACE_WITH_STRONG_PASSWORD"}' \
  --overwrite \
  --region ap-southeast-1 --profile movenest
```

4. Optionally seed two players and a few squat sessions via the API with a temporary token (or use the app UI once signed in as demo).
5. For recruiters: share the CloudFront URL + demo email/password out of band (1Password, email). Rotate the password after the job search wave.

**Check:** Sign in on the live site with the demo user; history/leaderboard/coach work; `aws ssm get-parameter --name /movenest/demo-family --with-decryption` works for you and is **not** in the repo.

---

## 9. Smoke the AI coach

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

## 10. Tear down (when you are done demoing)

```bash
aws ssm delete-parameter --name /movenest/demo-family --region ap-southeast-1 --profile movenest
npx cdk destroy --all --profile movenest
# Confirm CloudFront, S3, DynamoDB, Cognito, Lambdas are gone
```

Empty S3 buckets may need a manual empty if destroy complains.

---

## Troubleshooting

| Symptom | Likely fix |
| --- | --- |
| `AccessDeniedException` from Bedrock | Finish Anthropic FTU form; wait for Marketplace subscription; confirm Paid/credits account can use Marketplace |
| Camera blocked on CloudFront | Must be HTTPS (CloudFront is); check browser site settings |
| GitHub deploy cannot assume role | Trust `sub` must match `repo:ntttrang/movenest:ref:refs/heads/main`; role policy must allow assuming `cdk-hnb659fds-*` |
| Deploy workflow “skips” | Set `AWS_DEPLOY_ENABLED=true` |
| Coach jobs stuck `pending` | Check `coachWorker` logs; reserved concurrency / Bedrock permissions on inference profile ARN |
| CORS errors from localhost → API | Use the CloudFront origin or add localhost to HTTP API CORS for local API testing |

---

## Reference links

- [Bedrock model access](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html)
- [Claude Haiku 4.5 global CRIS from Singapore](https://aws.amazon.com/blogs/machine-learning/global-cross-region-inference-for-latest-anthropic-claude-opus-sonnet-and-haiku-models-on-amazon-bedrock-in-thailand-malaysia-singapore-indonesia-and-taiwan/)
- [GitHub OIDC → AWS credentials](https://github.com/aws-actions/configure-aws-credentials)
- [CDK bootstrap](https://docs.aws.amazon.com/cdk/v2/guide/bootstrapping.html)
- Architecture and PR sequence: [PLAN.md](../PLAN.md)
