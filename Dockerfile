# Official Node 22 image: package.json engines is ">=22.10".
FROM node:22-bookworm-slim

WORKDIR /app

COPY package*.json ./
COPY frontend/package*.json ./frontend/
RUN npm ci && npm --prefix frontend ci

COPY . .
RUN npx hardhat compile
