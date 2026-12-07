#!/usr/bin/env bash
# Build and cdk deploy MoveNest; save CloudFormation outputs to a gitignored file.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/common.sh
source "${SCRIPT_DIR}/lib/common.sh"

usage() {
  cat <<'EOF'
Usage: scripts/deploy.sh [--dry-run]

Requires BUDGET_EMAIL in the environment or .env.local.
Deploys the MoveNest CDK stack and writes outputs to .movenest-outputs.env
(gitignored).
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
require_cmd npm
require_cmd npx
cdk_env
export BUDGET_EMAIL

info "Building workspaces (shared → web → backend)"
if [[ "$DRY_RUN" == "1" ]]; then
  log "  [dry-run] npm run build -w @movenest/shared"
  log "  [dry-run] npm run build -w @movenest/web"
  log "  [dry-run] npm run build -w @movenest/backend"
else
  (cd "$ROOT" && npm run build -w @movenest/shared)
  (cd "$ROOT" && npm run build -w @movenest/web)
  (cd "$ROOT" && npm run build -w @movenest/backend)
fi

info "Deploying stack ${STACK_NAME} (BUDGET_EMAIL=${BUDGET_EMAIL})"
(
  cd "$(backend_dir)"
  run_cmd npx cdk deploy --all --require-approval never --profile "$AWS_PROFILE"
)

info "Fetching stack outputs"
fetch_stack_outputs
write_outputs_file

log ""
log "CloudFrontURL=${CloudFrontURL:-}"
log "ApiUrl=${ApiUrl:-}"
log "UserPoolId=${UserPoolId:-}"
log "UserPoolClientId=${UserPoolClientId:-}"
log "DeployRoleArn=${DeployRoleArn:-}"
log ""
info "Deploy complete — open CloudFrontURL over HTTPS and try demo pose"
