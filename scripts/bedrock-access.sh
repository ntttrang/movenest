#!/usr/bin/env bash
# Ensure Claude Haiku 4.5 is invokable via Bedrock (use-case form + agreement + test invoke).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib/common.sh
source "${SCRIPT_DIR}/lib/common.sh"

usage() {
  cat <<'EOF'
Usage: scripts/bedrock-access.sh [--dry-run]

Checks inference-profile availability for Claude Haiku 4.5, submits the Anthropic
first-time use form via CLI when needed, creates the model agreement if missing,
and runs a tiny Converse test invoke.

Optional env (for put-use-case-for-model-access):
  BEDROCK_COMPANY_NAME      default: Personal
  BEDROCK_COMPANY_WEBSITE   default: https://github.com/ntttrang/movenest
  BEDROCK_INDUSTRY          default: Technology
  BEDROCK_INTENDED_USERS    default: 1  (0=internal 1=external 2=both)
  BEDROCK_USE_CASES         default: short MoveNest portfolio description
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

: "${BEDROCK_COMPANY_NAME:=Personal}"
: "${BEDROCK_COMPANY_WEBSITE:=https://github.com/ntttrang/movenest}"
: "${BEDROCK_INDUSTRY:=Technology}"
: "${BEDROCK_INTENDED_USERS:=1}"
: "${BEDROCK_USE_CASES:=Portfolio demo: MoveNest family fitness coach using Bedrock Converse with Claude Haiku 4.5. Low volume, non-production.}"

info "Bedrock model: inference profile ${INFERENCE_PROFILE_ID}"
info "Foundation model id: ${FOUNDATION_MODEL_ID}"

list_haiku_profiles() {
  aws_probe bedrock list-inference-profiles \
    --query "inferenceProfileSummaries[?contains(inferenceProfileId, 'haiku-4-5')].inferenceProfileId" \
    --output text
}

get_availability_status() {
  # Prints agreementAvailability.status or empty.
  aws_probe bedrock get-foundation-model-availability \
    --model-id "$FOUNDATION_MODEL_ID" \
    --query 'agreementAvailability.status' \
    --output text 2>/dev/null || true
}

get_use_case() {
  aws_probe bedrock get-use-case-for-model-access --output json 2>/dev/null || true
}

submit_use_case() {
  local tmp encoded
  tmp="$(mktemp)"
  cat >"$tmp" <<EOF
{
  "companyName": "$(printf '%s' "$BEDROCK_COMPANY_NAME" | sed 's/"/\\"/g')",
  "companyWebsite": "$(printf '%s' "$BEDROCK_COMPANY_WEBSITE" | sed 's/"/\\"/g')",
  "intendedUsers": "${BEDROCK_INTENDED_USERS}",
  "industryOption": "$(printf '%s' "$BEDROCK_INDUSTRY" | sed 's/"/\\"/g')",
  "otherIndustryOption": "",
  "useCases": "$(printf '%s' "$BEDROCK_USE_CASES" | sed 's/"/\\"/g')"
}
EOF
  encoded="$(b64_encode_file "$tmp")"
  rm -f "$tmp"
  info "Submitting Anthropic first-time use form via put-use-case-for-model-access"
  aws_cli bedrock put-use-case-for-model-access --form-data "$encoded"
}

ensure_agreement() {
  local token status
  status="$(get_availability_status)"
  if [[ "$DRY_RUN" == "1" ]]; then
    log "  [dry-run] would ensure foundation model agreement for ${FOUNDATION_MODEL_ID}"
    return 0
  fi
  if [[ "$status" == "AVAILABLE" ]]; then
    info "Model agreement already AVAILABLE"
    return 0
  fi
  if [[ "$status" == "PENDING" ]]; then
    warn "Model agreement is PENDING — wait for the Marketplace email (up to ~15 min), then re-run this step"
    return 0
  fi

  info "Creating foundation model agreement for ${FOUNDATION_MODEL_ID}"
  token="$(aws --profile "$AWS_PROFILE" --region "$AWS_REGION" bedrock list-foundation-model-agreement-offers \
    --model-id "$FOUNDATION_MODEL_ID" \
    --query 'offers[0].offerToken' \
    --output text 2>/dev/null || true)"
  if [[ -z "$token" || "$token" == "None" ]]; then
    warn "No agreement offer token found. Manual fallback:"
    log "  1. Console → Bedrock → Model catalog → Claude Haiku 4.5 (region ${AWS_REGION})"
    log "  2. Submit Anthropic first-time use form if prompted"
    log "  3. Enable access / accept agreement"
    log "  4. Re-run: bash scripts/bedrock-access.sh"
    return 1
  fi
  if ! aws_cli bedrock create-foundation-model-agreement \
    --model-id "$FOUNDATION_MODEL_ID" \
    --offer-token "$token"; then
    warn "create-foundation-model-agreement failed (may already exist). Continuing to availability check."
  fi
}

test_invoke() {
  local tmp
  tmp="$(mktemp)"
  cat >"$tmp" <<'EOF'
{
  "modelId": "MODEL_ID_PLACEHOLDER",
  "messages": [
    {
      "role": "user",
      "content": [{ "text": "Reply with exactly: ok" }]
    }
  ],
  "inferenceConfig": { "maxTokens": 32 }
}
EOF
  # Avoid sed issues: rewrite file with the real model id.
  if command -v python3 >/dev/null 2>&1; then
    python3 - "$tmp" "$INFERENCE_PROFILE_ID" <<'PY'
import json, sys
path, model = sys.argv[1], sys.argv[2]
with open(path) as f:
    data = json.load(f)
data["modelId"] = model
with open(path, "w") as f:
    json.dump(data, f)
PY
  else
    # Fallback: simple replace
    content="$(cat "$tmp")"
    printf '%s\n' "${content/MODEL_ID_PLACEHOLDER/$INFERENCE_PROFILE_ID}" >"$tmp"
  fi

  info "Test invoke via bedrock-runtime converse → ${INFERENCE_PROFILE_ID}"
  if [[ "$DRY_RUN" == "1" ]]; then
    log "  [dry-run] aws bedrock-runtime converse --cli-input-json file://${tmp}"
    rm -f "$tmp"
    return 0
  fi

  if aws --profile "$AWS_PROFILE" --region "$AWS_REGION" bedrock-runtime converse \
    --cli-input-json "file://${tmp}" \
    --query 'output.message.content[0].text' \
    --output text; then
    info "Bedrock test invoke succeeded"
    rm -f "$tmp"
    return 0
  fi
  rm -f "$tmp"
  return 1
}

# --- main flow ---
info "Listing Haiku 4.5 inference profiles"
profiles="$(list_haiku_profiles || true)"
if [[ "$DRY_RUN" != "1" ]]; then
  if [[ -z "${profiles// /}" || "$profiles" == "None" ]]; then
    warn "No haiku-4-5 inference profiles listed (CLI may still work after agreement)."
  else
    log "  Found: ${profiles}"
  fi
fi

if [[ "$DRY_RUN" == "1" ]]; then
  info "Dry-run: would check use-case, agreement, and test invoke"
  submit_use_case || true
  ensure_agreement || true
  test_invoke
  info "Bedrock dry-run complete"
  exit 0
fi

usecase="$(get_use_case || true)"
if [[ -z "$usecase" ]] || printf '%s' "$usecase" | grep -qi 'ResourceNotFoundException\|have not filled'; then
  info "No Anthropic use-case on file — submitting via CLI"
  if ! submit_use_case; then
    warn "CLI form submission failed. Manual steps:"
    log "  Console (${AWS_REGION}) → Amazon Bedrock → Model catalog → Claude Haiku 4.5"
    log "  Complete Anthropic first-time use form, then re-run this script."
    log "  Docs: https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html"
    exit 1
  fi
else
  info "Anthropic use-case already present (get-use-case-for-model-access)"
fi

ensure_agreement || true

status="$(get_availability_status)"
log "  agreementAvailability.status=${status:-unknown}"

if ! test_invoke; then
  warn "Test invoke failed."
  log "If you just submitted the form/agreement, wait up to 15 minutes for Marketplace"
  log "subscription, confirm payment method, then re-run: bash scripts/bedrock-access.sh"
  log "Manual playground check: Bedrock Chat with ${INFERENCE_PROFILE_ID}"
  exit 1
fi

info "Bedrock access OK"
