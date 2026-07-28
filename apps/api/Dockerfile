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
RUN pnpm install --frozen-lockfile
RUN pnpm --filter shared build
RUN pnpm --filter api prisma:generate
RUN pnpm --filter api build
RUN find apps/api/dist -name "*.js" -exec sed -i "s|require(['\"]../../packages/shared/src['\"])|require('@verixc/shared')|g" {} \;

FROM node:20-slim AS runtime
WORKDIR /workspace
RUN corepack enable && apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/api/package.json ./apps/api/package.json
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/config/package.json ./packages/config/package.json
RUN pnpm install --prod --frozen-lockfile --prefer-offline
COPY --from=build /workspace/node_modules ./node_modules/
COPY --from=build /workspace/apps/api/dist/apps/api ./apps/api/dist
COPY --from=build /workspace/apps/api/prisma ./apps/api/prisma
COPY --from=build /workspace/packages/shared/dist ./packages/shared/dist
COPY --from=build /workspace/packages/shared/package.json ./packages/shared/package.json
RUN mkdir -p node_modules/@verixc && ln -s ../../packages/shared node_modules/@verixc/shared
EXPOSE 3000
CMD ["node", "apps/api/dist/src/main.js"]
