#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

if [[ "${EUID}" -ne 0 ]]; then
    echo "Run this installer as root (for example: sudo bash scripts/install-cloudflare-tunnel.sh)." >&2
    exit 1
fi

if [[ ! -r /etc/os-release ]]; then
    echo "Cannot identify the operating system." >&2
    exit 1
fi

# shellcheck disable=SC1091
source /etc/os-release
if [[ "${ID:-}" != "ubuntu" || "${VERSION_ID:-}" != "24.04" ]]; then
    echo "This installer supports Ubuntu 24.04 only; detected ${PRETTY_NAME:-unknown}." >&2
    exit 1
fi

if systemctl is-active --quiet cloudflared 2>/dev/null ||
    [[ -e /etc/systemd/system/cloudflared.service || -e /etc/cloudflared/config.yml || -e /etc/cloudflared/tunnel-token ]]; then
    echo "A cloudflared service or config already exists. Inspect it before changing anything." >&2
    exit 1
fi

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
    echo "The LaxaLab nginx container must be running before installing the Tunnel connector." >&2
    echo "Install Docker Compose and start the application before retrying." >&2
    exit 1
fi

nginx_origin_ready=false
nginx_container_ids="$(docker ps --filter label=com.docker.compose.service=nginx --format '{{.ID}}')"
for container_id in $nginx_container_ids; do
    [[ -n "$container_id" ]] || continue
    if docker port "$container_id" 80/tcp 2>/dev/null | grep -Fxq '127.0.0.1:8080'; then
        nginx_origin_ready=true
        break
    fi
done

if [[ "$nginx_origin_ready" != true ]]; then
    echo "No running LaxaLab nginx container binds 127.0.0.1:8080 to container port 80." >&2
    exit 1
fi

if ! curl --fail --silent --show-error --max-time 5 http://127.0.0.1:8080/api/health -o /dev/null; then
    echo "The local origin at http://127.0.0.1:8080 is not healthy." >&2
    exit 1
fi

apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates curl gnupg

install -d -m 0755 /usr/share/keyrings
curl --fail --silent --show-error --location \
    https://pkg.cloudflare.com/cloudflare-main.gpg \
    --output /usr/share/keyrings/cloudflare-main.gpg
chmod 0644 /usr/share/keyrings/cloudflare-main.gpg
printf '%s\n' \
    'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared noble main' \
    > /etc/apt/sources.list.d/cloudflared.list
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y cloudflared

if ! getent group cloudflared >/dev/null; then
    groupadd --system cloudflared
fi
if ! id cloudflared >/dev/null 2>&1; then
    useradd --system --gid cloudflared --home-dir /var/lib/cloudflared \
        --create-home --shell /usr/sbin/nologin cloudflared
fi

install -d -o root -g cloudflared -m 0750 /etc/cloudflared
install -d -o cloudflared -g cloudflared -m 0750 /var/lib/cloudflared
install -o root -g cloudflared -m 0640 /dev/null /etc/cloudflared/tunnel-token

token=''
trap 'unset token' EXIT
if [[ -r /dev/tty && -t 0 ]]; then
    IFS= read -r -s -p "Paste the Cloudflare Tunnel token (input hidden): " token </dev/tty
    printf '\n' >/dev/tty
else
    echo "Reading the Tunnel token from stdin; do not pass it as a command argument." >&2
    IFS= read -r token || {
        echo "No Tunnel token was received on stdin." >&2
        exit 1
    }
fi
if [[ -z "${token//[[:space:]]/}" ]]; then
    echo "The Tunnel token cannot be empty." >&2
    exit 1
fi
printf '%s' "$token" > /etc/cloudflared/tunnel-token
unset token
chmod 0640 /etc/cloudflared/tunnel-token
chown root:cloudflared /etc/cloudflared/tunnel-token

cat > /etc/systemd/system/cloudflared.service <<'UNIT'
[Unit]
Description=Cloudflare Tunnel for LaxaLab
Documentation=https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/
Wants=network-online.target
After=network-online.target docker.service
Requires=docker.service

[Service]
Type=simple
User=cloudflared
Group=cloudflared
Environment=HOME=/var/lib/cloudflared
StateDirectory=cloudflared
StateDirectoryMode=0750
ExecStart=/usr/bin/cloudflared tunnel --no-autoupdate run --token-file /etc/cloudflared/tunnel-token
Restart=on-failure
RestartSec=5s
TimeoutStartSec=0
NoNewPrivileges=true
PrivateTmp=true
PrivateDevices=true
ProtectSystem=strict
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
RestrictSUIDSGID=true
RestrictRealtime=true
LockPersonality=true
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT

chmod 0644 /etc/systemd/system/cloudflared.service
systemctl daemon-reload
systemctl enable --now cloudflared

if ! systemctl is-active --quiet cloudflared; then
    echo "cloudflared did not become active. Inspect: journalctl -u cloudflared -n 50 --no-pager" >&2
    exit 1
fi

echo "Cloudflare Tunnel connector is active. The token is stored at /etc/cloudflared/tunnel-token (root:cloudflared, mode 0640)."
echo "Do not close inbound 80/443 or replace production DNS until a temporary Tunnel hostname has passed the HTTPS/API checks."
