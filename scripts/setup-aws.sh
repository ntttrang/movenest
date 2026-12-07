#!/usr/bin/env bash
# Orchestrate one-time / repeatable MoveNest AWS setup.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/common.sh
source "${SCRIPT_DIR}/lib/common.sh"

STEPS=(preflight bedrock bootstrap deploy seed-demo github-setup)
STEP=""

usage() {
  cat <<'EOF'
Usage: scripts/setup-aws.sh [--dry-run] [--step NAME] [--list-steps]

Runs the MoveNest AWS setup pipeline in order:
  preflight → bedrock → bootstrap → deploy → seed-demo → github-setup

Options:
  --dry-run       Print commands; skip mutating AWS/GitHub calls
  --step NAME     Run a single step (see --list-steps)
  --list-steps    Print step names and exit
  -h, --help      Show this help

Environment:
  AWS_PROFILE     default: movenest
  AWS_REGION      default: ap-southeast-1
  BUDGET_EMAIL    required for deploy + github-setup (.env.local ok)
  BEDROCK_*       optional form fields for Anthropic FTU (see bedrock-access.sh)

Cannot be automated (do these first — see docs/SETUP-AWS.md):
  - Creating the AWS account / enabling IAM Identity Center
  - Browser SSO login: aws sso login --profile movenest
  - Optional console billing preferences / Free Tier emails

Teardown is separate: bash scripts/teardown.sh
EOF
}

list_steps() {
  local s
  for s in "${STEPS[@]}"; do
    printf '%s\n' "$s"
  done
}

run_step() {
  local name="$1"
  local script
  case "$name" in
    preflight) script="${SCRIPT_DIR}/preflight.sh" ;;
    bedrock) script="${SCRIPT_DIR}/bedrock-access.sh" ;;
    bootstrap) script="${SCRIPT_DIR}/bootstrap.sh" ;;
    deploy) script="${SCRIPT_DIR}/deploy.sh" ;;
    seed-demo) script="${SCRIPT_DIR}/seed-demo.sh" ;;
    github-setup) script="${SCRIPT_DIR}/github-setup.sh" ;;
    *) die "Unknown step: ${name} (try --list-steps)" ;;
  esac
  info "──── step: ${name} ────"
  local args=()
  [[ "$DRY_RUN" == "1" ]] && args+=(--dry-run)
  bash "$script" "${args[@]+"${args[@]}"}"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --step)
      [[ $# -ge 2 ]] || die "--step requires a name"
      STEP="$2"
      shift 2
      ;;
    --list-steps) list_steps; exit 0 ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 1 ;;
  esac
done

if [[ -n "$STEP" ]]; then
  run_step "$STEP"
  info "Requested step '${STEP}' finished"
  exit 0
fi

info "MoveNest AWS setup (profile=${AWS_PROFILE} region=${AWS_REGION} dry_run=${DRY_RUN})"
for STEP_NAME in "${STEPS[@]}"; do
  run_step "$STEP_NAME"
done

info "All setup steps finished"
log "Open CloudFrontURL from ${OUTPUTS_FILE} (or stack outputs) and sign in with the demo user from SSM."
log "Manual leftovers: billing Free Tier alerts, recruiter password sharing out-of-band."
