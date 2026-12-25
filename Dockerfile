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
ENV NODE_ENV=production DATEN_ORDNER=/daten PORT=8080
WORKDIR /app
RUN mkdir /daten && chown node:node /daten
COPY --from=pakete /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY --from=oberflaeche /app/web ./web
USER node
VOLUME /daten
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/api/status').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "src/server.ts"]
