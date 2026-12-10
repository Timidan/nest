# One image for the site, the operator loop, the Telegram bot and the payout worker (which needs contracts/zk/build/withdraw, made by
# contracts/zk/build.sh before the image is built). Secrets come from the env at run time, never from the image.
FROM node:22-slim
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
# Public settings the browser needs are fixed at build time: rebuild after the router is deployed.
ARG NEXT_PUBLIC_ROUTER=""
ARG NEXT_PUBLIC_BUILDER_CODE=""
ARG NEXT_PUBLIC_SAMPLE_ACCOUNT=""
ARG NEXT_PUBLIC_SITE_URL="https://nest.timidan.xyz"
ARG NEXT_PUBLIC_PRIVATE_POOL=""
ARG NEXT_PUBLIC_BOX_CODE_HASH=""
ARG NEXT_PUBLIC_BOX_KEY=""
ARG NEXT_PUBLIC_REBALANCER=""
ARG NEXT_PUBLIC_BANKR_SKILL_URL=""
ARG NEXT_PUBLIC_AGENTS=""
ARG NEXT_PUBLIC_AGENTS_FROM_BLOCK=""
ENV NEXT_PUBLIC_ROUTER=$NEXT_PUBLIC_ROUTER NEXT_PUBLIC_BUILDER_CODE=$NEXT_PUBLIC_BUILDER_CODE NEXT_PUBLIC_SAMPLE_ACCOUNT=$NEXT_PUBLIC_SAMPLE_ACCOUNT NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_PRIVATE_POOL=$NEXT_PUBLIC_PRIVATE_POOL NEXT_PUBLIC_BOX_CODE_HASH=$NEXT_PUBLIC_BOX_CODE_HASH NEXT_PUBLIC_BOX_KEY=$NEXT_PUBLIC_BOX_KEY \
    NEXT_PUBLIC_REBALANCER=$NEXT_PUBLIC_REBALANCER NEXT_PUBLIC_BANKR_SKILL_URL=$NEXT_PUBLIC_BANKR_SKILL_URL \
    NEXT_PUBLIC_AGENTS=$NEXT_PUBLIC_AGENTS NEXT_PUBLIC_AGENTS_FROM_BLOCK=$NEXT_PUBLIC_AGENTS_FROM_BLOCK
# The site runs as `node`, which must own the database folder.
RUN pnpm build && mkdir -p data && chown -R node data
USER node
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "-p", "3000"]
