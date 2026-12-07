#!/usr/bin/env bash
# Destroy the MoveNest CDK stack (with confirmation). Notes retained resources.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/common.sh
source "${SCRIPT_DIR}/lib/common.sh"

YES=0

usage() {
  cat <<'EOF'
Usage: scripts/teardown.sh [--dry-run] [--yes]

Deletes SSM /movenest/demo-family (if present) and runs `cdk destroy --all`.
Prompts for confirmation unless --yes is passed.

Retained after destroy (not removed by this script):
  - CDKToolkit bootstrap stack (S3 assets bucket, ECR repo, IAM roles)
  - GitHub OIDC provider in the account (shared; may be used by other stacks)
  - GitHub Actions repository variables (AWS_DEPLOY_* / BUDGET_EMAIL)
  - Bedrock model agreements / Anthropic use-case (account-level)
  - Any manually emptied-or-not S3 objects if destroy fails mid-way

Empty S3 buckets may need a manual empty if CloudFormation complains.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --yes|-y) YES=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 1 ;;
  esac
done

require_cmd aws
require_cmd npx
cdk_env

log "This will destroy CloudFormation stack '${STACK_NAME}' in ${AWS_REGION} (profile ${AWS_PROFILE})."
log "Retained: CDKToolkit, account OIDC provider, Bedrock agreements, GitHub variables."
log ""

if [[ "$YES" -ne 1 && "$DRY_RUN" != "1" ]]; then
  printf "Type 'destroy' to confirm: "
  read -r confirm
  if [[ "$confirm" != "destroy" ]]; then
    die "Aborted (confirmation did not match 'destroy')"
  fi
fi

info "Deleting SSM parameter ${DEMO_SSM_PARAM} (ignore if missing)"
if [[ "$DRY_RUN" == "1" ]]; then
  log "  [dry-run] aws ssm delete-parameter --name ${DEMO_SSM_PARAM}"
else
  aws --profile "$AWS_PROFILE" --region "$AWS_REGION" ssm delete-parameter \
    --name "$DEMO_SSM_PARAM" >/dev/null 2>&1 || true
fi

info "cdk destroy --all"
(
  cd "$(backend_dir)"
  if [[ "$DRY_RUN" == "1" ]]; then
    log "  [dry-run] npx cdk destroy --all --force --profile ${AWS_PROFILE}"
  else
    # --force skips the CDK interactive prompt; we already confirmed above.
    npx cdk destroy --all --force --profile "$AWS_PROFILE"
  fi
)

if [[ -f "$OUTPUTS_FILE" ]]; then
  if [[ "$DRY_RUN" == "1" ]]; then
    log "  [dry-run] rm ${OUTPUTS_FILE}"
  else
    rm -f "$OUTPUTS_FILE"
    info "Removed ${OUTPUTS_FILE}"
  fi
fi

info "Teardown finished"
log "Optional cleanup:"
log "  - gh variable delete AWS_DEPLOY_ENABLED --repo ${GITHUB_REPO}  (and other AWS_* vars)"
log "  - Leave CDKToolkit unless you are sure nothing else needs it"
log "  - Console → CloudFormation: confirm MoveNest is DELETE_COMPLETE"
