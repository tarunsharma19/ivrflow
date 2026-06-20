FROM node:20-alpine AS base
WORKDIR /app

# install deps
COPY package.json package-lock.json* ./
COPY apps/api/package.json apps/api/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN npm install --workspaces --include-workspace-root

# copy source
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api

# generate prisma client + build
WORKDIR /app/apps/api
RUN npx prisma generate
RUN npm run build

ENV NODE_ENV=production
EXPOSE 4000
CMD ["node", "dist/index.js"]
