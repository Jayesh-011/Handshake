# Builds two images: "server" (API and web page) and "proxy" (HTTPS). Neither runs as root.
FROM docker.io/library/node:22-slim AS build
WORKDIR /app
COPY client/package*.json client/
RUN cd client && npm ci
COPY agent/package*.json agent/
RUN cd agent && npm ci
COPY server/package*.json server/
RUN cd server && npm ci --omit=dev
COPY client client
RUN cd client && npm run build
COPY agent agent
RUN cd agent && npm run build
COPY server/src server/src

FROM docker.io/library/node:22-slim AS server
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/server server
COPY --from=build /app/client/dist client/dist
COPY --from=build /app/agent/package.json agent/package.json
COPY --from=build /app/agent/dist agent/dist
WORKDIR /app/server
USER node
CMD ["node", "src/index.js"]

FROM docker.io/library/caddy:2.11.9 AS proxy
# Port 8443 needs no special right, so the program gives up its right to open ports below 1024.
RUN setcap -r /usr/bin/caddy && chown -R 1000:1000 /data /config
COPY deploy/Caddyfile /etc/caddy/Caddyfile
USER 1000:1000
