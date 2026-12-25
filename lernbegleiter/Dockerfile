# Build-Kontext ist die Repo-Wurzel (siehe .github/workflows/addon.yml).
FROM node:24-alpine AS pakete
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:24-alpine AS oberflaeche
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY oberflaeche ./oberflaeche
RUN npm run web

FROM node:24-alpine
RUN apk add --no-cache jq su-exec tzdata tini
ENV NODE_ENV=production DATEN_ORDNER=/data/lernbegleiter PORT=8080
WORKDIR /app
COPY --from=pakete /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY --from=oberflaeche /app/web ./web
COPY lernbegleiter/run.sh /run.sh
RUN chmod +x /run.sh
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD ["node", "-e", "fetch('http://127.0.0.1:8080/api/status').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["/sbin/tini", "--", "/run.sh"]
ARG VERSION=dev
LABEL io.hass.version="$VERSION" io.hass.type="addon" io.hass.arch="amd64" org.opencontainers.image.source="https://github.com/WickM/lernbegleiter"
