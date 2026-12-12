# Kinshasa Flow 3D: the app and its API in one container (used for the Cloud Run test version).
FROM node:22-slim AS build
WORKDIR /app
COPY package*.json .npmrc ./
RUN npm ci
COPY . .
RUN npx vite build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DB_FILE=/tmp/traffic.db
COPY package*.json .npmrc ./
RUN npm ci --omit=dev
COPY tsconfig.json ./
COPY src ./src
COPY data ./data
COPY --from=build /app/dist ./dist
EXPOSE 8080
CMD ["node", "--import", "tsx", "src/server/index.ts"]
