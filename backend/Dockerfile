FROM node:22-slim

# Cài tzdata để biến môi trường TZ=Asia/Ho_Chi_Minh hoạt động chính xác trên Debian slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends tzdata \
  && rm -rf /var/lib/apt/lists/*

ENV TZ=Asia/Ho_Chi_Minh

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY src ./src
RUN mkdir -p uploads/avatars uploads/courts uploads/facilities

EXPOSE 3000

CMD ["npm", "start"]
