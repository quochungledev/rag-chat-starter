FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

ENV HOST=0.0.0.0 PORT=5175
EXPOSE 5175

CMD ["node", "src/server.ts"]
