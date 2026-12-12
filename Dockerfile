# Two-stage build: the first stage builds the React app, the second runs
# only what production needs, so the final image stays small.

# ---- build stage ----
FROM node:22-slim AS build
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY client/package*.json ./client/
RUN npm install --prefix client --include=dev

COPY . .
RUN npm run build --prefix client

# ---- run stage ----
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/client/dist ./client/dist
COPY package*.json ./
COPY server ./server

# Cloud Run sends traffic to the port in $PORT (8080 by default).
ENV PORT=8080
EXPOSE 8080

CMD ["node", "server/index.js"]
