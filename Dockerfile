# syntax=docker/dockerfile:1
# Static build of the editor served by nginx. Build context: repo root.
#   docker build -t graph .   |   docker compose up -d   (http://localhost:8080)

# ---- build stage -----------------------------------------------------------
FROM node:24-alpine AS build
WORKDIR /src
# Do not set NODE_ENV=production here: the build needs devDependencies (vite, tsc).

# Dependency layer: only manifests, so it is cached until a package.json / the lockfile changes.
# All workspace manifests listed in the root package.json must exist for `npm ci`.
COPY package.json package-lock.json ./
COPY app/package.json app/
COPY packages/drawio/package.json packages/drawio/
COPY packages/vsdx/package.json packages/vsdx/
COPY spikes/package.json spikes/
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

COPY app app
COPY packages packages
# Optional: build with your own rebuilt libavoid wasm (LGPL replaceability), see docs/decisions/p5-docker.md:
#   docker build --build-arg LIBAVOID_WASM_FILE=libavoid.wasm .   (file must be inside the build context)
ARG LIBAVOID_WASM_FILE=
RUN if [ -n "$LIBAVOID_WASM_FILE" ]; then export LIBAVOID_WASM="/src/$LIBAVOID_WASM_FILE"; fi; npm run build

# ---- runtime stage ---------------------------------------------------------
FROM nginxinc/nginx-unprivileged:1.28-alpine
LABEL org.opencontainers.image.title="Graph" \
      org.opencontainers.image.description="Offline-first diagram editor (static files + nginx)"

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/app/dist/ /usr/share/nginx/html/
# LGPL-2.1 libavoid ships as the replaceable file assets/libavoid.wasm; license text and source pointer travel with the image.
COPY --from=build /src/node_modules/libavoid-js/LICENSE /usr/share/nginx/html/licenses/libavoid-js-LICENSE.txt
COPY docker/LGPL-NOTICE.txt /usr/share/nginx/html/licenses/LGPL-NOTICE.txt

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD wget -qO /dev/null http://127.0.0.1:8080/healthz || exit 1
