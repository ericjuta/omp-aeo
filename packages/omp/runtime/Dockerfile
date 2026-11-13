FROM oven/bun@sha256:1846adf22496bd711036aae8be147e57bdebbaea2e5264e3e0b5af1db187d9a4
COPY --chmod=0555 omp /opt/omp
COPY --chmod=0444 bootstrap.mjs /opt/bootstrap.mjs
USER 65532:65532
WORKDIR /trial
ENTRYPOINT ["/usr/local/bin/bun", "/opt/bootstrap.mjs"]
