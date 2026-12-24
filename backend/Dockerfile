FROM node:20-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY . .
ENV PORT=9555
EXPOSE 9555
CMD ["node", "server.js"]
