#!/usr/bin/env bash
set -euo pipefail

if [[ ! -f /opt/actions-runner/.pinned-version ]] ||
   ! cmp -s /opt/runner-dist/.pinned-version /opt/actions-runner/.pinned-version; then
    cp -a /opt/runner-dist/. /opt/actions-runner/
fi
chown -R 1000:1000 /opt/actions-runner /opt/hostedtoolcache
