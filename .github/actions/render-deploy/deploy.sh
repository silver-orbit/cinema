#!/usr/bin/env bash
# Deploys $IMAGE to the Render service named $SERVICE, then polls the deploy until it is live
# (exit 0) or ends in another state (exit 1). Render keeps the previous deploy running when a new
# one fails, so a failure here never takes the service down.
set -euo pipefail

render() {
  curl -fsS -H "Authorization: Bearer $RENDER_API_KEY" -H 'accept: application/json' "$@"
}
api=https://api.render.com/v1

name=$(jq -rn --arg v "$SERVICE" '$v | @uri')
service=$(render "$api/services?name=$name&limit=20" |
  jq -r --arg name "$SERVICE" '[.[].service | select(.name == $name) | .id] | if length == 1 then .[0] else empty end')
if [[ -z "$service" ]]; then
  echo "::error::No single Render service is named $SERVICE."
  exit 1
fi

deploy=$(render -X POST -H 'content-type: application/json' "$api/services/$service/deploys" \
  -d "$(jq -n --arg image "$IMAGE" '{imageUrl: $image}')" | jq -r '.id // .deploy.id // empty')
if [[ -z "$deploy" ]]; then
  echo "::error::Render returned no deploy id for $SERVICE."
  exit 1
fi
echo "Render deploy $deploy of $SERVICE started: $IMAGE"

status=unknown
deadline=$((SECONDS + TIMEOUT_MINUTES * 60))
while ((SECONDS < deadline)); do
  # A failed request (network, rate limit) is retried on the next round.
  status=$(render "$api/services/$service/deploys/$deploy" | jq -r '.status' || echo unknown)
  case "$status" in
    live)
      echo "Render deploy $deploy is live."
      exit 0
      ;;
    build_failed | update_failed | pre_deploy_failed | canceled | deactivated)
      echo "::error::Render deploy $deploy ended as $status. The previous deploy keeps running; see the service logs on Render."
      exit 1
      ;;
  esac
  sleep 10
done

echo "::error::Render deploy $deploy is not live after $TIMEOUT_MINUTES minutes (last status: $status)."
exit 1
