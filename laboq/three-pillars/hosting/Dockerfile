FROM node:22-bookworm-slim AS nodejs
FROM python:3.12-slim-bookworm

COPY --from=nodejs /usr/local/bin/node /usr/local/bin/node
COPY --from=nodejs /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm

WORKDIR /app
COPY package.json package-lock.json requirements.txt ./
RUN npm ci --omit=dev --no-audit --no-fund && python -m pip install --no-cache-dir -r requirements.txt
COPY server.mjs index.html app.js pillars.css ./
COPY python ./python
COPY pwa ./pwa
ENV LABOQ_HOSTED=1 LABOQ_HOST=0.0.0.0 LABOQ_STATE_DIR=/tmp/keirin
EXPOSE 8080
USER 65534
CMD ["node", "server.mjs"]
