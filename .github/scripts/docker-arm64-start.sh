#!/usr/bin/env bash
# Starts a loaded arm64 server image and checks that it serves the server's page on port 6001 and runs as arm64.
# Usage: docker-arm64-start.sh <image>
set -euo pipefail

image="${1:?image tag required}"

id="$(docker run -d --pull never --platform linux/arm64 -p 127.0.0.1:6001:6001 "$image")"

cleanup() {
    docker logs --tail 100 "$id" || true
    docker rm -f "$id" || true
}
trap cleanup EXIT

deadline=$((SECONDS + ${START_WAIT_SECONDS:-180}))
until body="$(curl -fsS --max-time 5 http://127.0.0.1:6001/)"; do
    if ((SECONDS >= deadline)); then
        echo "server did not answer on port 6001" >&2
        exit 1
    fi
    sleep 1
done

# Only the node server adds this marker to the page it serves.
if [[ "$body" != *__NODE__* ]]; then
    echo "the page was not served by the node server" >&2
    exit 1
fi

arch="$(docker exec "$id" node -p process.arch)"
if [[ "$arch" != "arm64" ]]; then
    echo "node runs as $arch, expected arm64" >&2
    exit 1
fi
