ARG UBUNTU_IMAGE
ARG DOCKER_CLI_IMAGE
ARG PLAYWRIGHT_IMAGE
FROM ${DOCKER_CLI_IMAGE} AS docker-cli
FROM ${PLAYWRIGHT_IMAGE} AS browsers
RUN rm -rf /ms-playwright/firefox-* /ms-playwright/webkit-*

FROM ${UBUNTU_IMAGE}
ARG RUNNER_VERSION
ARG RUNNER_URL
ARG RUNNER_SHA256
ARG NODE_URL
ARG NODE_SHA256
ARG PNPM_VERSION
ARG PNPM_SHA512
ARG PLAYWRIGHT_VERSION
ARG PLAYWRIGHT_SHA512
ARG PLAYWRIGHT_CORE_SHA512
ENV DEBIAN_FRONTEND=noninteractive \
    COREPACK_HOME=/opt/corepack \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    RUNNER_TOOL_CACHE=/opt/hostedtoolcache

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl git build-essential openssl openssh-client jq \
    unzip xz-utils libicu74 libssl3t64 libkrb5-3 zlib1g liblttng-ust1t64 \
    libunwind8 libcurl4t64 libuuid1 python3 && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 2375 ci-docker \
    && userdel ubuntu \
    && groupadd --gid 1000 ci && useradd --uid 1000 --gid ci --groups ci-docker --create-home ci

COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker-cli /usr/local/libexec/docker/cli-plugins/ /usr/local/libexec/docker/cli-plugins/
COPY --from=browsers /ms-playwright/ /ms-playwright/

RUN curl --fail --location --retry 3 "$NODE_URL" -o /tmp/node.tar.xz \
    && printf '%s  /tmp/node.tar.xz\n' "$NODE_SHA256" | sha256sum --check --strict \
    && tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1 \
    && rm /tmp/node.tar.xz \
    && corepack enable \
    && corepack prepare "pnpm@${PNPM_VERSION}+sha512.${PNPM_SHA512}" --activate \
    && chown -R ci:ci /opt/corepack \
    && mkdir -p /opt/playwright \
    && curl --fail --location --retry 3 "https://registry.npmjs.org/playwright/-/playwright-${PLAYWRIGHT_VERSION}.tgz" -o /tmp/playwright.tgz \
    && curl --fail --location --retry 3 "https://registry.npmjs.org/playwright-core/-/playwright-core-${PLAYWRIGHT_VERSION}.tgz" -o /tmp/playwright-core.tgz \
    && printf '%s  /tmp/playwright.tgz\n%s  /tmp/playwright-core.tgz\n' "$PLAYWRIGHT_SHA512" "$PLAYWRIGHT_CORE_SHA512" | sha512sum --check --strict \
    && npm install --prefix /opt/playwright --ignore-scripts --no-audit --no-fund /tmp/playwright-core.tgz /tmp/playwright.tgz \
    && node /opt/playwright/node_modules/playwright/cli.js install-deps chromium \
    && rm /tmp/playwright*.tgz && rm -rf /var/lib/apt/lists/* \
    && chmod -R a+rX /ms-playwright \
    && chown -R ci:ci /ms-playwright

RUN mkdir -p /opt/runner-dist /opt/actions-runner /opt/hostedtoolcache \
    && curl --fail --location --retry 3 "$RUNNER_URL" -o /tmp/runner.tar.gz \
    && printf '%s  /tmp/runner.tar.gz\n' "$RUNNER_SHA256" | sha256sum --check --strict \
    && tar -xzf /tmp/runner.tar.gz -C /opt/runner-dist \
    && rm /tmp/runner.tar.gz \
    && printf '%s\n' "$RUNNER_VERSION" > /opt/runner-dist/.pinned-version \
    && chown ci:ci /opt/actions-runner /opt/hostedtoolcache

COPY runner-seed.sh /usr/local/bin/runner-seed
COPY runner-entrypoint.sh /usr/local/bin/runner-entrypoint
COPY runner-cleanup.sh /usr/local/bin/runner-cleanup.sh
RUN chmod 755 /usr/local/bin/runner-seed /usr/local/bin/runner-entrypoint /usr/local/bin/runner-cleanup.sh
USER ci
WORKDIR /opt/actions-runner
ENTRYPOINT ["/usr/local/bin/runner-entrypoint"]
