#!/usr/bin/env bash
# Check local tooling and AWS profile movenest before any mutating setup.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/common.sh
source "${SCRIPT_DIR}/lib/common.sh"

usage() {
  cat <<'EOF'
Usage: scripts/preflight.sh [--dry-run]

Checks node/npm/aws/cdk/gh, AWS profile "movenest", and region ap-southeast-1.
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

min_node_major=20
ok=1

check_version_line() {
  local name="$1" cmd="$2"
  if ! command -v "$cmd" >/dev/null 2>&1; then
    warn "Missing: ${name} (${cmd})"
    ok=0
    return 1
  fi
  local ver
  ver="$("$cmd" --version 2>&1 | head -n1)"
  log "  ${name}: ${ver}"
}

info "Tooling"
check_version_line "node" node || true
check_version_line "npm" npm || true
check_version_line "aws" aws || true
check_version_line "gh" gh || true

if command -v npx >/dev/null 2>&1; then
  if [[ "$DRY_RUN" == "1" ]]; then
    log "  cdk: [dry-run] would run: npx --yes aws-cdk@2 --version (from backend)"
  else
    cdk_ver="$(cd "$(backend_dir)" && npx --no-install cdk --version 2>/dev/null || npx cdk --version 2>/dev/null || echo missing)"
    log "  cdk: ${cdk_ver}"
    if [[ "$cdk_ver" == "missing" ]]; then
      warn "CDK CLI not available via npx in backend/ (run npm ci first)"
      ok=0
    fi
  fi
else
  warn "Missing: npx"
  ok=0
fi

if command -v node >/dev/null 2>&1; then
  node_major="$(node -p "process.versions.node.split('.')[0]")"
  if [[ "$node_major" -lt "$min_node_major" ]]; then
    warn "Node ${node_major} is below required >=${min_node_major} (repo engines: >=20.19)"
    ok=0
  fi
fi

info "AWS profile '${AWS_PROFILE}'"
if [[ "$DRY_RUN" == "1" ]]; then
  log "  [dry-run] aws sts get-caller-identity --profile ${AWS_PROFILE}"
  log "  [dry-run] aws configure get region --profile ${AWS_PROFILE}"
  info "Preflight dry-run complete"
  exit 0
fi

if ! command -v aws >/dev/null 2>&1; then
  die "Install AWS CLI v2, then re-run. See scripts/aws-config.example and docs/SETUP-AWS.md"
fi

identity_err=""
if ! identity="$(aws sts get-caller-identity --profile "$AWS_PROFILE" --output json 2>&1)"; then
  identity_err="$identity"
  warn "aws sts get-caller-identity failed for profile '${AWS_PROFILE}'"
  log ""
  log "Next steps if this is SSO:"
  log "  1. Ensure ~/.aws/config has a [profile movenest] block (see scripts/aws-config.example)"
  log "  2. aws sso login --profile movenest"
  log "  3. Re-run: npm run setup:aws:preflight"
  log ""
  log "AWS said:"
  log "$identity_err"
  exit 1
fi

account="$(printf '%s' "$identity" | sed -n 's/.*"Account"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1)"
arn="$(printf '%s' "$identity" | sed -n 's/.*"Arn"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1)"
log "  Account: ${account:-unknown}"
log "  Arn: ${arn:-unknown}"

profile_region="$(aws configure get region --profile "$AWS_PROFILE" 2>/dev/null || true)"
log "  Profile region: ${profile_region:-<unset>}"
if [[ -n "$profile_region" && "$profile_region" != "$AWS_REGION" ]]; then
  warn "Profile region is '${profile_region}', expected '${AWS_REGION}'. Scripts force --region ${AWS_REGION}."
fi

# Confirm CLI can call the target region (lightweight).
if ! aws ec2 describe-regions --region "$AWS_REGION" --profile "$AWS_PROFILE" --query "Regions[?RegionName=='${AWS_REGION}'].RegionName" --output text >/dev/null 2>&1; then
  warn "Could not query region ${AWS_REGION} (permissions may still be fine for CDK)."
fi

if [[ "$ok" -ne 1 ]]; then
  die "Preflight found missing tools. Fix the warnings above, then retry."
fi

info "Preflight OK — next: npm run setup:aws  (or --step bedrock)"
