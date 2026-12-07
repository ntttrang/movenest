#!/usr/bin/env bash
# Set GitHub Actions repository variables for OIDC deploy.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/common.sh
source "${SCRIPT_DIR}/lib/common.sh"

usage() {
  cat <<'EOF'
Usage: scripts/github-setup.sh [--dry-run]

Uses `gh` to set repository variables on ntttrang/movenest:
  AWS_DEPLOY_ROLE_ARN  (from stack output DeployRoleArn)
  BUDGET_EMAIL         (from env / .env.local)
  AWS_DEPLOY_ENABLED   = true

Requires: gh auth'd with admin access to the repo.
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
ensure_budget_email
require_cmd gh

if ! load_outputs_file; then
  info "No ${OUTPUTS_FILE} — reading DeployRoleArn from CloudFormation"
  fetch_stack_outputs
fi

[[ -n "${DeployRoleArn:-}" && "${DeployRoleArn}" != "None" ]] || die "DeployRoleArn missing; deploy the stack first"

info "Setting GitHub variables on ${GITHUB_REPO}"

set_var() {
  local name="$1" value="$2"
  if [[ "$DRY_RUN" == "1" ]]; then
    log "  [dry-run] gh variable set ${name} --repo ${GITHUB_REPO} --body <value>"
    return 0
  fi
  gh variable set "$name" --repo "$GITHUB_REPO" --body "$value"
  log "  set ${name}"
}

set_var AWS_DEPLOY_ROLE_ARN "$DeployRoleArn"
set_var BUDGET_EMAIL "$BUDGET_EMAIL"
set_var AWS_DEPLOY_ENABLED "true"

info "GitHub Actions deploy gate enabled"
log "  Verify: gh variable list --repo ${GITHUB_REPO}"
log "  Next push to main (or workflow_dispatch) should run a real Deploy job"
