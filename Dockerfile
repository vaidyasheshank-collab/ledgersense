# Stage 1: build the React/Vite frontend
FROM node:20-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: package the backend with the built frontend
# The backend has zero npm dependencies, so no npm install is needed here.
FROM node:20-alpine
WORKDIR /app
COPY backend/ ./
COPY --from=frontend-build /app/frontend/dist ./public

ENV PORT=8080
EXPOSE 8080

CMD ["node", "server.js"]
