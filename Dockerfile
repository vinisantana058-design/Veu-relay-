FROM node:20-alpine
WORKDIR /app
COPY server.js package.json ./
ENV PORT=8080 VEU_DATA=/data/veu-relay-data.json
VOLUME ["/data"]
EXPOSE 8080
CMD ["node", "server.js"]
