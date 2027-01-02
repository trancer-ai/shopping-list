# -------- Build stage --------
# Runs on the build machine's own processor. Everything it produces is plain
# JavaScript, so one build works for both Intel/AMD and ARM, without emulation.
FROM --platform=$BUILDPLATFORM node:24-alpine AS builder
WORKDIR /app

COPY server/package*.json server/
COPY client/package*.json client/
RUN npm --prefix server ci --omit=dev && npm --prefix client ci

COPY server server
COPY client client

# Build client and copy into server/public
RUN npm --prefix client run build \
  && mkdir -p server/public \
  && cp -r client/dist/* server/public/

# Fail here if a compiled, processor-specific package is ever added
RUN ! find server/node_modules -name '*.node' | grep .

# -------- Runtime stage --------
# No RUN steps: they would need emulation for the other processor type.
FROM node:24-alpine
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY --from=builder /app/server /app/server

EXPOSE 3000

CMD ["node", "server/server.js"]
