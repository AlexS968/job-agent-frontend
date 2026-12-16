# Supply a reviewed node:24.10.0-bookworm-slim ARM64 digest. Empty build context.
ARG NODE_BASE
FROM ${NODE_BASE}
ARG CHROMIUM_PACKAGE
RUN test "$(dpkg --print-architecture)" = arm64 && test -n "$CHROMIUM_PACKAGE" \
 && apt-get update && apt-get install -y --no-install-recommends \
    "chromium=$CHROMIUM_PACKAGE" "chromium-common=$CHROMIUM_PACKAGE" \
    "chromium-sandbox=$CHROMIUM_PACKAGE" fonts-liberation \
 && rm -rf /var/lib/apt/lists/* \
 && sha256sum /usr/lib/chromium/chromium
ENV HOME=/tmp LANG=C.UTF-8
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/node"]
CMD ["-e", "setInterval(()=>{},60000)"]
