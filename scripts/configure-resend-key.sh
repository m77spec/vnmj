#!/usr/bin/env bash
set -euo pipefail
set +x

root=/home/laxalab/vps-release-20261219-final
compose_file="$root/docker-compose.prod.yml"
public_env="$root/.env.production"
admin_env="$root/.env.production.admin"

if [[ ! -f "$compose_file" || ! -f "$public_env" || ! -f "$admin_env" ]]; then
    echo "Expected VPS Compose and API environment files were not found." >&2
    exit 1
fi

read -r -s -p "Paste the Resend API key (input hidden): " resend_api_key
printf '\n'
if [[ ! "$resend_api_key" =~ ^re_[A-Za-z0-9_]+$ ]]; then
    unset resend_api_key
    echo "The key format is invalid; expected a Resend key beginning with re_." >&2
    exit 1
fi

backup_dir=/var/backups/laxalab
mkdir -p "$backup_dir"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
cp -p "$public_env" "$backup_dir/resend-env-public-$stamp"
cp -p "$admin_env" "$backup_dir/resend-env-admin-$stamp"
chmod 600 "$backup_dir/resend-env-public-$stamp" "$backup_dir/resend-env-admin-$stamp"

export RESEND_API_KEY="$resend_api_key"
unset resend_api_key
python3 - "$public_env" "$admin_env" <<'PY'
import os
import pathlib
import tempfile
import sys

key = os.environ.pop("RESEND_API_KEY")
for name in sys.argv[1:]:
    path = pathlib.Path(name)
    lines = path.read_text().splitlines()
    output = []
    replaced = False
    for line in lines:
        if line.startswith("RESEND_API_KEY="):
            output.append(f"RESEND_API_KEY={key}")
            replaced = True
        else:
            output.append(line)
    if not replaced:
        output.append(f"RESEND_API_KEY={key}")
    fd, temporary = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "w") as stream:
            stream.write("\n".join(output) + "\n")
        os.chmod(temporary, 0o600)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
PY
unset RESEND_API_KEY

cd "$root"
docker compose \
    -p vps-release-20261219-clean \
    --env-file .env.production \
    -f docker-compose.prod.yml \
    up -d --force-recreate backend backend-admin nginx

for container in \
    vps-release-20261219-clean-backend-1 \
    vps-release-20261219-clean-backend-admin-1; do
    healthy=0
    for attempt in $(seq 1 30); do
        if health_output=$(docker exec "$container" node -e '
            fetch("http://127.0.0.1:3000/health")
                .then(async (response) => {
                    const health = await response.json();
                    if (!response.ok || health.status !== "ok") process.exit(1);
                    console.log(`${process.env.HOSTNAME}: API and database healthy`);
                })
                .catch((error) => {
                    console.error(error.message);
                    process.exit(1);
                });
        ' 2>&1); then
            printf '%s\n' "$health_output"
            healthy=1
            break
        fi
        sleep 2
    done
    if [[ "$healthy" -ne 1 ]]; then
        printf '%s: health check failed after 60 seconds\n%s\n' "$container" "$health_output" >&2
        exit 1
    fi
done

echo "Resend key installed for both APIs. Send a test email and verify it in Resend."
