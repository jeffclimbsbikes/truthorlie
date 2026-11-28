FROM node:22-alpine
WORKDIR /srv
COPY server.js ./
COPY public ./public
ENV NODE_ENV=production DATA_DIR=/data PORT=8000
USER 65534
EXPOSE 8000
CMD ["node", "server.js"]
