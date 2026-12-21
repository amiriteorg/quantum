# Operations: private soak and rollout

The rollout gates are defined in [ADR-0003](decisions/0003-rollout.md). The public instance
(`qntm.sh`) stays on quantum-stremio's live fan-out until the private soak and retention gates
pass.

## Private crawler on ultra / optimus

Image: [deploy/Dockerfile](../deploy/Dockerfile) (multi-stage Rust build, non-root runtime, bundled
SQLite). Compose: [deploy/private-compose.yml](../deploy/private-compose.yml). It runs
`qntm --politeness gentle crawl --seconds 0 --listen 0.0.0.0:7010`, stores the index and seen-set
under `/opt/qntm-core/data`, binds the read-only API to `127.0.0.1:7010` only, and restarts
unless stopped. `SIGTERM`/`Ctrl-C` trigger graceful shutdown (in-flight claims return to retry).
The API and crawler share one process, so `/stats` is live while the crawler writes. Sampling is
bounded: unclaimed `seen` rows above `max_queue` (default 1,000,000) are trimmed lowest-priority /
oldest first, and watchdog policy is assessed over a 10-minute rolling window (`Normal`, `Gentle`,
`Pause`). Compose sets `RUST_LOG=info` so watchdog throttle transitions and retention events are
recorded in `docker logs qntm-core` for the soak report.

Bootstrap on a host:

```bash
git clone https://github.com/amiriteorg/quantum.git /opt/qntm-core
mkdir -p /opt/qntm-core/data
chown 10001:10001 /opt/qntm-core/data
cd /opt/qntm-core
docker compose -f deploy/private-compose.yml up -d --build
```

Check status over SSH (never expose the API publicly during the private phase):

```bash
ssh root@ultra 'curl -fsS http://127.0.0.1:7010/stats'
ssh root@ultra 'docker stats --no-stream qntm-core'
ssh root@ultra 'docker logs --tail 100 qntm-core'
```

## Retention cycle on a copy

Do not point a manual retention run at the live data directory while the crawler is running. Stop
the container, copy `/opt/qntm-core/data` to a scratch directory, run retention against the copy
with the desired thresholds, verify no dangling rows, then restart the crawler with the unchanged
live data:

```bash
docker compose -f deploy/private-compose.yml stop
cp -a /opt/qntm-core/data /opt/qntm-core/retention-copy
docker run --rm -v /opt/qntm-core/retention-copy:/data qntm-core:latest \
  --data-dir /data retention --min-seeders 1 --cold-after-days 30 --forget-after-days 90 --json
docker run --rm -v /opt/qntm-core/retention-copy:/data qntm-core:latest --data-dir /data stats
docker compose -f deploy/private-compose.yml start
```

Defaults (`min_seeders = 1`, `cold_after_days = 30`, `forget_after_days = 90`) are the tested
production defaults; an accelerated copy run may use smaller windows to exercise cold/forget on
young soak data and must be recorded as such in the soak report.

## The Undernet (curated deep-web search)

Undernet data lives beside the torrent index under the same data directory:
`undernet.sqlite` (schema v1: sources, pages metadata, resumable frontier) and
`undernet-tantivy-v1/` (BM25 index with bounded extracted page text). It is off until an
operator reviews/imports a catalog and runs a crawl. The example catalog is
[`deploy/undernet/catalog.example.json`](../deploy/undernet/catalog.example.json); catalogs are
JSON files reviewed like code (check each source's robots.txt and terms).

```bash
# List sources from a catalog without touching the network:
qntm --data-dir /data undernet sources --catalog /path/catalog.json
# Bounded polite crawl; .onion or tor:true sources need a SOCKS5h proxy:
qntm --data-dir /data --politeness gentle undernet crawl   --catalog /path/catalog.json --max-pages 50 --seconds 600   --tor-proxy socks5h://127.0.0.1:9050
qntm --data-dir /data undernet search "fan zines" --kind archive --tag zines --limit 20
qntm --data-dir /data undernet stats
```

Crawling obeys host-scoped include/exclude regexes and depth caps from the catalog, robots.txt
(including `Crawl-delay`, failing closed if robots is unreachable), per-host pacing derived from
`--politeness` (gentle 2 workers / 1 s per host, normal 4 / 500 ms, aggressive 8 / 200 ms),
bounded response bytes/timeouts/retries, and page/time budgets. One crawler process should own
an index at a time; in-flight claims are returned to the queue at start-up. `.onion` hosts and
`tor: true` sources fail closed with `TorRequired` if no SOCKS5h proxy is configured. The API
serves `GET /undernet/search?q=...&kind=&source=&tag=&lang=&domain=&limit=&offset=`,
`GET /undernet/stats`, `GET /undernet/sources`, `GET /undernet/facets` and unified
`GET /quantum/search?q=...` whenever the Undernet index is open (`serve` and `crawl --listen`
attach it at start-up).

**The Underworld Atlas** is an editorial vertical over public reporting tagged
`underworld-atlas` (`?view=atlas` in the web UI). Its sources are part of
[`deploy/undernet/catalog.example.json`](../deploy/undernet/catalog.example.json) (OCCRP, GI-TOC,
ICIJ, UNODC and general zine/forum/archive shelves); crawl with the same polite command. The
dossiers cite public sources with external footnotes; no leaked personal data, marketplace links
or operational guidance are indexed or displayed. A live gentle crawl on 2026-12-21 populated
the local deployment index with 906 pages across 14 sources (445 tagged `underworld-atlas`
from OCCRP, GI-TOC, ICIJ and UNODC); counts in the Atlas map are BM25 search totals and update
as the index grows.

Privacy/guardrails: no accounts, cookies or credentials are sent; only bounded extracted text,
titles, tags, links and snippets are indexed (no raw pages/media); results link to the origin.
Clearnet fetching rejects private/loopback/link-local/CGNAT/mapped addresses before connecting
and on redirects, but DNS rebinding remains a residual risk — run public Undernet deployments on
an isolated host/network. Live external and Tor crawls are not yet verified (see `docs/GAPS.md`).

## Quantum web interface

The web UI is embedded in `qntm`; serve it with an existing or freshly crawled data directory:

```bash
# single process: JSON API + web UI at http://127.0.0.1:7010/
qntm --data-dir ./data serve --listen 127.0.0.1:7010
# or with Docker: builds the image, publishes on 127.0.0.1:${QUANTUM_PORT:-7020}
QUANTUM_DATA_DIR=$PWD/data docker compose -f deploy/quantum-web.yml up -d --build
```

It serves `/` (with `?q=`, `?view=sources`, `?view=about`), allowlisted `/assets/{file}`,
`/favicon.svg`, `/favicon.ico`, `/site.webmanifest` and `/robots.txt` with strict CSP,
`nosniff`, `no-referrer` and permissions-policy headers. Assets/API calls are relative and
client views use query parameters, so it works under a reverse-proxy path prefix as well as at
root. One process per data directory: stop any crawler writing the same Undernet index before
starting the server. `deploy/quantum-web.yml` runs `serve` (no background DHT crawl).

Preview deployment on this Mac mini: the service listens on `127.0.0.1:7020` and Tailscale
Funnel mounts it publicly at `https://galahads-mac-mini.tail719902.ts.net:10000/quantum/`
(`tailscale funnel --bg --https=10000 --set-path=/quantum http://127.0.0.1:7020`); the existing
Funnel root (`127.0.0.1:7010`) is left untouched. For a production deploy on `ultra`, use
`deploy/quantum-web.yml` behind Traefik/Coolify with a reviewed data snapshot and rate limits.
The UI stores only a theme preference in browser localStorage; no accounts, cookies, analytics
or external font/CDN requests.

## Backup

Back up `/opt/qntm-core/data` (contains `store.sqlite`, `tantivy-v1/`, and if Undernet is used
`undernet.sqlite` + `undernet-tantivy-v1/`) before schema changes, retention tests or cutover.
The stores hold metadata plus bounded extracted web text; no keys or user config live there.

## Production web/Atlas deployment on qntm.sh (ultra)

Live since 2026-12-21: **https://qntm.sh/quantum/** (and `/quantum` → `/quantum/` redirect)
is served by the `quantum-web` container built from `deploy/Dockerfile` and managed with
[`deploy/coolify-quantum-web.yml`](../deploy/coolify-quantum-web.yml). Traefik (v3.7)
matches `Host(qntm.sh) && PathPrefix(/quantum/)` at priority 100, strips the `/quantum`
prefix, applies HSTS/nosniff/frame-deny/no-referrer headers, compression and a 60 req/s
(120 burst) rate limit, and disables access logs for this router. The existing quantum-stremio
addon keeps the root `Host(qntm.sh)` router at priority derived from its rule, and continues to
serve `/manifest.json`, `/:cfg/...`, `/configure`, `/app`, `/files`, `/health` and its assets.

Host layout and settings:

- Repo copy: `/opt/quantum-web/repo` (deployed from `amiriteorg/quantum` `main`).
- Data snapshot: `/opt/quantum-web/data` (owned by uid/gid `10001`; 906 pages, 14 sources,
  445 Underworld Atlas pages at deploy time; copied from the reviewed gentle crawl — no crawler
  runs on ultra yet, so this is a static snapshot until an operator refreshes it).
- Container: `quantum-web` on the external `coolify` network, image `quantum-web:latest`,
  non-root user `qntm` (uid 10001), `no-new-privileges:true`, no published host ports,
  `restart: unless-stopped`, Docker service enabled, healthcheck hitting `/health` over the
  container network. Command: `--data-dir /data serve --listen 0.0.0.0:7010`.
- Pre-deploy backup of the existing addon data/config:
  `/opt/quantum-web/backups/qntm-sh-pre-quantum-web-20261221T043122Z.tar.gz`
  (`data/`, `deploy/coolify-quantum.yml`, `.env`, `.quantum-secret`; sha256
  `5a81739d3219362088736a4302762782a14a72a3607c629bc037372058db7f22`). `/opt/quantum` was
  not modified.

Deploy or update the web/Atlas snapshot on ultra:

```bash
sudo mkdir -p /opt/quantum-web/data /opt/quantum-web/backups
# Back up /opt/quantum first if this is a fresh host (see Public cutover / Backup below).
cd /opt/quantum-web/repo
sudo docker compose -f deploy/coolify-quantum-web.yml up -d --build
sudo docker ps --filter name=quantum-web
sudo docker inspect --format '{{.State.Health.Status}}' quantum-web
curl -fsS https://qntm.sh/quantum/undernet/stats
curl -fsS https://qntm.sh/health            # existing addon still healthy
```

To refresh the Undernet/Atlas index, stop `quantum-web`, ensure the reviewed catalog is
available inside the container (for example copy `deploy/undernet/catalog.example.json` to
`/opt/quantum-web/data/catalog.json`), run a gentle crawl against the mounted data, then start
`quantum-web` again (one writer per index at a time):

```bash
sudo docker run --rm --network coolify \
  -v /opt/quantum-web/data:/data \
  quantum-web:latest --data-dir /data --politeness gentle \
  undernet crawl --catalog /data/catalog.json --max-pages 2000 --seconds 1800
```

Rollback of just the web/Atlas layer:

```bash
cd /opt/quantum-web/repo
sudo docker compose -f deploy/coolify-quantum-web.yml down
# option 2: drop only its Traefik labels by stopping/removing quantum-web; /opt/quantum,
# the quantum-stremio addon container and /opt/quantum/data remain untouched.
```

Verification performed after the 2026-12-21 deploy: `https://qntm.sh/quantum/` HTML/assets/API
returned 200/301 as expected with a valid Let's Encrypt certificate for `qntm.sh` (TLS 1.3,
expires 2027-03-11) and strict CSP/security headers; `http://qntm.sh/quantum` redirects to
HTTPS and `/quantum` redirects to `/quantum/`; Chromium Playwright checks on the public URL
passed home/search/load-more/Atlas/Atlas explore/sources/method/theme/mobile layout with zero
console errors or overflow; `quantum-web` health was `healthy`; the legacy addon deep smoke
passed 12/12 (`npm run smoke -- https://qntm.sh --deep --version 1.13.11`). Unverified/remaining:
live Tor fetch, a scheduled crawler refresh on ultra, structured entity-resolution over leaked
datasets, and a physical screen-reader audit (see `docs/GAPS.md`).

## Public cutover (only after both gates pass)

1. Record soak and retention results in `docs/` (command, host, duration, counters, memory).
2. Open the public relay for `45.136.213.61` at gentle budget with `/stats` health and takedown
   contact, or expose the existing crawler host behind Traefik with rate limits.
3. Only then set `QNTM_CORE_URL` on quantum-stremio (see its self-hosting docs) and redeploy
   `qntm.sh`; keep the feature flag for rollback per ADR-0003.
