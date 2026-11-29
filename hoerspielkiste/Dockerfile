# Hörspielkiste – HA-App. Build-Kontext ist dieser Ordner (hoerspielkiste/); der HA-Supervisor baut ihn auf dem Pi.
# Basis-Image mit fester Node-22-Version (kein latest, kein reines "22").
ARG NODE_IMAGE=node:22.23.5-slim

# --- Build-Stufe: Abhängigkeiten exakt nach package-lock.json, Typprüfung + Build ---
FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV NPM_CONFIG_FUND=false NPM_CONFIG_AUDIT=false NPM_CONFIG_UPDATE_NOTIFIER=false
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY tsconfig.base.json tsconfig.server.json tsconfig.build.json tsconfig.web.json vite.config.ts ./
COPY scripts ./scripts
COPY src ./src
COPY web ./web
RUN npm run build

# --- Laufzeit-Abhängigkeiten ohne devDependencies ---
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
ENV NPM_CONFIG_FUND=false NPM_CONFIG_AUDIT=false NPM_CONFIG_UPDATE_NOTIFIER=false
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev && npm cache clean --force

# --- Laufzeit-Image ---
FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production PORT=8099 HOERSPIELKISTE_OPTIONS=/data/options.json
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY run.sh /run.sh
RUN chmod a+x /run.sh
EXPOSE 8099
LABEL io.hass.type="addon" io.hass.version="0.4.1"
CMD ["/run.sh"]
