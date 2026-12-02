# Uploads the public copy of the collection to Cloudflare. Kept apart from the app, so the
# Cloudflare token never sits next to the database and the app never needs Cloudflare's tools.
FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY publish.sh ./
ENV PATH=/app/node_modules/.bin:$PATH WRANGLER_SEND_METRICS=false CI=true
USER node
WORKDIR /home/node
CMD ["/app/publish.sh"]
