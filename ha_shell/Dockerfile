ARG BUILD_FROM=ghcr.io/home-assistant/amd64-base:latest
FROM ${BUILD_FROM}

ARG BUILD_ARCH=amd64
ARG XTERM_VERSION=5.5.0
ARG XTERM_FIT_VERSION=0.10.0

RUN apk add --no-cache \
        bash bash-completion coreutils curl git jq nano openssh-client tmux ttyd vim \
    && mkdir -p /usr/share/ha-shell/vendor \
    && cd /tmp \
    && curl -fsSL "https://registry.npmjs.org/@xterm/xterm/-/xterm-${XTERM_VERSION}.tgz" | tar xz \
    && cp package/lib/xterm.js package/css/xterm.css /usr/share/ha-shell/vendor/ \
    && rm -rf package \
    && curl -fsSL "https://registry.npmjs.org/@xterm/addon-fit/-/addon-fit-${XTERM_FIT_VERSION}.tgz" | tar xz \
    && cp package/lib/addon-fit.js /usr/share/ha-shell/vendor/ \
    && rm -rf package \
    && sed -i '/^\/\/# sourceMappingURL/d' /usr/share/ha-shell/vendor/*.js \
    && curl -fsSL -o /usr/bin/ha \
        "https://github.com/home-assistant/cli/releases/latest/download/ha_${BUILD_ARCH}" \
    && chmod a+x /usr/bin/ha

COPY rootfs /
RUN chmod a+x /usr/local/bin/hs-run /usr/local/bin/hs-launch /usr/local/bin/hs-build-page

CMD ["/usr/local/bin/hs-run"]
