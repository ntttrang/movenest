#!/usr/bin/env bash
# CDK bootstrap ap-southeast-1 only if CDKToolkit stack is missing.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/common.sh
source "${SCRIPT_DIR}/lib/common.sh"

usage() {
  cat <<'EOF'
Usage: scripts/bootstrap.sh [--dry-run]

Runs `cdk bootstrap` for the movenest profile account in ap-southeast-1
only when the CDKToolkit CloudFormation stack is absent.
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

require_cmd aws
require_cmd npx
cdk_env

info "Checking for CDKToolkit in ${AWS_REGION}"

stack_status=""
if [[ "$DRY_RUN" == "1" ]]; then
  log "  [dry-run] aws cloudformation describe-stacks --stack-name CDKToolkit"
else
  stack_status="$(aws --profile "$AWS_PROFILE" --region "$AWS_REGION" cloudformation describe-stacks \
    --stack-name CDKToolkit \
    --query 'Stacks[0].StackStatus' \
    --output text 2>/dev/null || true)"
fi

if [[ -n "$stack_status" && "$stack_status" != "None" ]]; then
  info "CDKToolkit already present (${stack_status}) — skipping bootstrap"
  exit 0
fi

info "Bootstrapping aws://${CDK_DEFAULT_ACCOUNT}/${AWS_REGION}"
(
  cd "$(backend_dir)"
  run_cmd npx cdk bootstrap "aws://${CDK_DEFAULT_ACCOUNT}/${AWS_REGION}" --profile "$AWS_PROFILE"
)

info "Bootstrap complete"
