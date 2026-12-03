FROM postgres:18.7-alpine

RUN apk add --no-cache aws-cli ca-certificates gnupg nodejs npm tar

WORKDIR /app
COPY ops/backup/package.json ops/backup/package-lock.json ./
RUN npm ci --no-audit --no-fund && npm cache clean --force

COPY scripts/backup-daily.ts ./scripts/
COPY scripts/lib/backup-data.ts scripts/lib/operations-target.ts ./scripts/lib/
COPY ops/backup/run.sh ./run.sh

USER postgres
ENTRYPOINT ["/bin/sh", "/app/run.sh"]
