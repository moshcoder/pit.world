FROM node:24.22.3-bookworm-slim
WORKDIR /app
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY --chown=node:node src ./src
COPY --chown=node:node web ./web
COPY --chown=node:node cli ./cli
# The CLI is served from the site as an installable tarball.
RUN cd cli && npm pack --pack-destination /app/web >/dev/null && mv /app/web/wardrobe-*.tgz /app/web/wardrobe-cli.tgz && chown node:node /app/web/wardrobe-cli.tgz
USER node
EXPOSE 8080
CMD ["node","src/server.ts"]
