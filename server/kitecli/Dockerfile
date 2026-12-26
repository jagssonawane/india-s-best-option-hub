# The official kite program of Zerodha, checked against the release's checksums. To update it, change the
# version and both sums (checksums.txt of the release).
FROM node:24-alpine AS kite
ARG KITE_VERSION=0.2.11
ARG SHA_AMD64=4dbbee359da2383a7515d9d4fe4e1ae0deb3a72c3440f495fba4cf13cfa50374
ARG SHA_ARM64=9fac7085f9929a4f80c3ebd85a74fe5162d423de625e6a4e1ec07f97a7973096
WORKDIR /dl
RUN case "$(uname -m)" in x86_64) sum=$SHA_AMD64;; aarch64) sum=$SHA_ARM64;; *) echo "No kite for $(uname -m)"; exit 1;; esac \
 && wget -qO kite.tar.gz "https://github.com/zerodha/kite-cli/releases/download/v${KITE_VERSION}/kite-${KITE_VERSION}-$(uname -m)-unknown-linux-musl.tar.gz" \
 && echo "$sum  kite.tar.gz" | sha256sum -c - \
 && tar xzf kite.tar.gz && install -m 0755 "$(find . -type f -name kite)" /usr/local/bin/kite && kite --version

FROM node:24-alpine
COPY --from=kite /usr/local/bin/kite /usr/local/bin/kite
WORKDIR /app
COPY service.mjs main.mjs ./
USER node
EXPOSE 8812
CMD ["node", "main.mjs"]
