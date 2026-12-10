FROM oven/bun:1.3.14 AS geo
WORKDIR /app
COPY apps/api/scripts/download-geo.ts apps/api/scripts/
RUN --mount=type=secret,id=maxmind,env=MAXMIND_LICENSE_KEY bun apps/api/scripts/download-geo.ts

FROM oven/bun:1.3.14 AS deps
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile --production --filter '@spoar/api' --filter '@spoar/scripts'

FROM oven/bun:1.3.14-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3100
COPY --from=deps --chown=bun:bun /app /app
COPY --from=geo --chown=bun:bun /app/apps/api/data /app/apps/api/data
USER bun
EXPOSE 3100
CMD ["bun", "apps/api/src/server.ts"]
