FROM node:20-slim AS deps
WORKDIR /workspace
RUN corepack enable
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/config/package.json packages/config/package.json
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm --filter api prisma:generate
RUN pnpm --filter api build
RUN cd /workspace/packages/shared && npx tsc --outDir dist --module commonjs --moduleResolution node

FROM node:20-slim AS runtime
WORKDIR /workspace
RUN corepack enable && apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/api/package.json ./apps/api/package.json
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/config/package.json ./packages/config/package.json
RUN pnpm install --frozen-lockfile --prefer-offline
COPY --from=build /workspace/apps/api/dist/apps/api ./apps/api/dist
COPY --from=build /workspace/apps/api/prisma ./apps/api/prisma
COPY --from=build /workspace/packages/shared/dist ./packages/shared/dist
RUN mkdir -p /workspace/node_modules/@verixc/shared && cp /workspace/packages/shared/package.json /workspace/node_modules/@verixc/shared/ && sed -i 's/"main": "src\/index.ts"/"main": "index.js"/' /workspace/node_modules/@verixc/shared/package.json && sed -i '/"type": "module"/d' /workspace/node_modules/@verixc/shared/package.json && cp -r /workspace/packages/shared/dist/* /workspace/node_modules/@verixc/shared/
RUN cd /workspace && pnpm --filter api prisma:generate
EXPOSE 3000
CMD ["node", "apps/api/dist/src/main.js"]
