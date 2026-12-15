FROM postgres:17-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends nodejs npm age && rm -rf /var/lib/apt/lists/*
WORKDIR /backup
COPY deploy/backup/package.json deploy/backup/package-lock.json ./
RUN npm ci --omit=dev
COPY scripts/database-backup.mjs ./database-backup.mjs
ENTRYPOINT ["node", "/backup/database-backup.mjs"]
