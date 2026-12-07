#!/usr/bin/env bash
# Create/reset the demo Cognito user and store credentials in SSM SecureString.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/common.sh
source "${SCRIPT_DIR}/lib/common.sh"

usage() {
  cat <<'EOF'
Usage: scripts/seed-demo.sh [--dry-run] [--print-password]

Creates or resets demo@movenest.app in the deployed Cognito user pool,
generates a strong password, and stores {"email","password"} in SSM
SecureString /movenest/demo-family.

The password is never printed unless --print-password is passed.
EOF
}

if ! parse_common_args "$@"; then
  usage
  exit 0
fi
if [[ ${#REMAINING_ARGS[@]} -gt 0 ]]; then
  usage >&2
  exit 1
fi

load_env_file
require_cmd aws
require_cmd openssl

# Prefer cached outputs; fall back to CloudFormation.
if ! load_outputs_file; then
  info "No ${OUTPUTS_FILE} — reading UserPoolId from CloudFormation"
  fetch_stack_outputs
fi

[[ -n "${UserPoolId:-}" && "${UserPoolId}" != "None" ]] || die "UserPoolId missing; deploy the stack first"

generate_password() {
  # Cognito policy: min 8, upper, lower, digit, symbol.
  local raw
  raw="$(openssl rand -base64 18 | tr -d '/+=' | head -c 18)"
  printf 'Mn!%s9a\n' "$raw"
}

password="$(generate_password)"
# Trim trailing newline from command substitution already handled; ensure no newline in value.
password="${password//$'\n'/}"

info "Ensuring Cognito user ${DEMO_EMAIL} in pool ${UserPoolId}"

user_exists=0
if [[ "$DRY_RUN" == "1" ]]; then
  log "  [dry-run] aws cognito-idp admin-get-user --user-pool-id ${UserPoolId} --username ${DEMO_EMAIL}"
else
  if aws --profile "$AWS_PROFILE" --region "$AWS_REGION" cognito-idp admin-get-user \
    --user-pool-id "$UserPoolId" \
    --username "$DEMO_EMAIL" >/dev/null 2>&1; then
    user_exists=1
  fi
fi

if [[ "$user_exists" -eq 0 ]]; then
  info "Creating user ${DEMO_EMAIL}"
  aws_cli cognito-idp admin-create-user \
    --user-pool-id "$UserPoolId" \
    --username "$DEMO_EMAIL" \
    --user-attributes "Name=email,Value=${DEMO_EMAIL}" "Name=email_verified,Value=true" \
    --message-action SUPPRESS
else
  info "User already exists — resetting password"
fi

info "Setting permanent password"
if [[ "$DRY_RUN" == "1" ]]; then
  log "  [dry-run] aws cognito-idp admin-set-user-password --user-pool-id ${UserPoolId} --username ${DEMO_EMAIL} --password <redacted> --permanent"
else
  aws --profile "$AWS_PROFILE" --region "$AWS_REGION" cognito-idp admin-set-user-password \
    --user-pool-id "$UserPoolId" \
    --username "$DEMO_EMAIL" \
    --password "$password" \
    --permanent
fi

ssm_value="$(printf '{"email":"%s","password":"%s"}' "$DEMO_EMAIL" "$password")"

info "Writing SSM SecureString ${DEMO_SSM_PARAM}"
if [[ "$DRY_RUN" == "1" ]]; then
  log "  [dry-run] aws ssm put-parameter --name ${DEMO_SSM_PARAM} --type SecureString --value <redacted-json> --overwrite"
else
  aws --profile "$AWS_PROFILE" --region "$AWS_REGION" ssm put-parameter \
    --name "$DEMO_SSM_PARAM" \
    --type SecureString \
    --value "$ssm_value" \
    --overwrite
fi

if [[ "$PRINT_SECRETS" == "1" ]]; then
  log "Demo credentials (printed because --print-password was set):"
  log "  email: ${DEMO_EMAIL}"
  log "  password: ${password}"
else
  info "Password stored in SSM only (pass --print-password to show it once)"
  log "  Retrieve later: aws ssm get-parameter --name ${DEMO_SSM_PARAM} --with-decryption --profile ${AWS_PROFILE} --region ${AWS_REGION}"
fi

info "Demo family seed complete"
