ARG BUILD_FROM=ghcr.io/home-assistant/amd64-base:latest
FROM ${BUILD_FROM}

ARG BUILD_ARCH=amd64
ARG XTERM_VERSION=5.5.0
ARG XTERM_FIT_VERSION=0.10.0
ARG FONTSOURCE_VERSION=5.3.1

RUN apk add --no-cache \
        bash bash-completion coreutils curl git jq less nano openssh-client tmux vim \
        python3 py3-aiohttp \
    && mkdir -p /usr/share/ha-shell/web/vendor \
    && cd /tmp \
    && curl -fsSL "https://registry.npmjs.org/@xterm/xterm/-/xterm-${XTERM_VERSION}.tgz" | tar xz \
    && cp package/lib/xterm.js package/css/xterm.css /usr/share/ha-shell/web/vendor/ \
    && rm -rf package \
    && curl -fsSL "https://registry.npmjs.org/@xterm/addon-fit/-/addon-fit-${XTERM_FIT_VERSION}.tgz" | tar xz \
    && cp package/lib/addon-fit.js /usr/share/ha-shell/web/vendor/ \
    && rm -rf package \
    && sed -i '/^\/\/# sourceMappingURL/d' /usr/share/ha-shell/web/vendor/*.js \
    && mkdir -p /usr/share/ha-shell/web/fonts \
    && for font in jetbrains-mono fira-code source-code-pro ubuntu-mono; do \
        version="${FONTSOURCE_VERSION}"; [ "${font}" = source-code-pro ] && version=5.3.2; \
        curl -fsSL "https://registry.npmjs.org/@fontsource/${font}/-/${font}-${version}.tgz" | tar xz \
        && cp package/files/${font}-latin-400-normal.woff2 package/files/${font}-latin-700-normal.woff2 \
            /usr/share/ha-shell/web/fonts/ \
        && rm -rf package || exit 1; \
    done \
    && curl -fsSL -o /usr/bin/ha \
        "https://github.com/home-assistant/cli/releases/latest/download/ha_${BUILD_ARCH}" \
    && chmod a+x /usr/bin/ha

COPY rootfs /
RUN chmod a+x /usr/local/bin/hs-run /usr/local/bin/hs-launch /usr/share/ha-shell/hs-session

CMD ["/usr/local/bin/hs-run"]
