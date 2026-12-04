# Deployment

Production setup for The Constructors: Docker Compose on one VPS behind a Cloudflare Tunnel, with Supabase Cloud as the database. For local development without Docker, see the README.

Docker Compose runs the stack on one VPS. The database and auth stay in Supabase Cloud and are not a service.

| Service     | Image                | Reachable from | Notes                                                                 |
| ----------- | -------------------- | -------------- | --------------------------------------------------------------------- |
| `cloudflared` | `cloudflare/cloudflared` | internet (outbound tunnel) | Production ingress, Compose profile `tunnel`. No ports. |
| `caddy`     | `caddy:2`            | `cloudflared`  | Routing only. Plain HTTP on 80, no published ports, no certificates.  |
| `app`       | built from `Dockerfile` | `caddy`     | Next.js on port 3000, no published port.                              |
| `worker`    | same image as `app`  | none           | Pipeline worker; waits for a healthy `r-service`.                     |
| `r-service` | built from `r-service/Dockerfile` | `worker` | Exposes 8000 on the Compose network only, never published. |
| `landing`   | `nginx:alpine`       | `caddy`        | Optional, Compose profile `landing`.                                  |

Ingress is a Cloudflare Tunnel. `cloudflared` opens an outbound connection to Cloudflare, which terminates TLS and forwards requests to `http://caddy:80` on the Compose network. The VPS publishes no ports, and the only inbound port that stays open is SSH.

Caddy routes `ROOT_DOMAIN` to the landing files, `APP_DOMAIN` to `app:3000`, and redirects `www.ROOT_DOMAIN` to `ROOT_DOMAIN`.

## Cloudflare Tunnel setup

1. In the Cloudflare dashboard open Zero Trust > Networks > Tunnels > Create a tunnel, choose Cloudflared, and name it. Copy the token from the install command shown (the value after `--token`).
2. In the tunnel's Public Hostname tab add two hostnames, each with service type `HTTP` and URL `caddy:80`:
   - `ROOT_DOMAIN` (for example `example.com`)
   - `APP_DOMAIN` (for example `app.example.com`)
3. Optional: add `www.ROOT_DOMAIN` as a third public hostname with URL `caddy:80`. Caddy redirects it to `https://ROOT_DOMAIN`.
4. Cloudflare creates proxied DNS records for these hostnames. Delete existing A or AAAA records for the same names first.
5. Put the token in `${ENV_DIR}/cloudflared.env` as `TUNNEL_TOKEN` (template: `deploy/env/cloudflared.env.example`).
6. Close ports 80 and 443 in the VPS firewall. Leave SSH open.

## Configuration

1. Copy `deploy/compose.env.example` to `.env` in the repository root and fill in `ROOT_DOMAIN`, `APP_DOMAIN`, `APP_URL`, `LANDING_DIR`, `ENV_DIR`, `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
2. Create the folder named by `ENV_DIR` **outside the repository**. Copy `deploy/env/app.env.example`, `worker.env.example`, `r-service.env.example` and `cloudflared.env.example` into it as `app.env`, `worker.env`, `r-service.env` and `cloudflared.env`, then fill them in. Model keys go only in `worker.env`. `R_SERVICE_TOKEN` must be the same in `worker.env` and `r-service.env`.
3. `LANDING_DIR` is `./landing/dist` (the output of the landing build below) or an absolute path. A relative value must start with `./`. `APP_URL` is the public URL of the app (for example `https://app.example.com`); the landing build uses it for the "Open the app" links. The landing build requires it, so add it to an existing `.env`.

## Commands

```bash
docker compose build r-service
docker compose build app
docker compose --profile tunnel up -d
```

Without `--profile tunnel` the stack starts but is not reachable from the internet. Pass the same `--profile` flag to other commands that must include `cloudflared`, such as `down`.

The worker uses the image built for `app`; it is not built twice. Run the one-off scripts inside the worker container:

```bash
docker compose exec worker node_modules/.bin/tsx src/catalog-seed/cli.ts                  # dry run
docker compose exec worker node_modules/.bin/tsx src/catalog-seed/cli.ts --confirm-write  # write the catalog seed
docker compose exec worker node_modules/.bin/tsx scripts/r-health.ts                      # R service health
```

## Build the landing site

The VPS needs no Node. Build the static site inside the app image:

```bash
docker compose build app && docker compose --profile landing-build run --rm landing-build
```

It reads `landing/content` and `app-config` and writes `landing/dist`, which Caddy serves through `LANDING_DIR=./landing/dist`. Run it again after content or config changes. Caddy serves the new files without a restart. `landing/dist` must be writable by uid 1000 (the `node` user of the image); set `LANDING_BUILD_USER` in `.env` to use another `uid:gid`. Create `landing/dist` before the first `up`, because Caddy bind-mounts it.

For local use without Docker: `APP_URL=https://app.example.com npm run landing:build`.

`SITE_URL` (optional) is the public URL of the landing site, for example `https://example.com`. With it, every page carries absolute `og:url` and, when `landing/public/og-image.png` exists, `og:image` tags for link previews. Without it, pages carry only `og:title`, `og:description`, `og:type` and `twitter:card`. A value that is set must be an http or https URL, or the build fails naming `SITE_URL`.

The build also writes `landing/dist/404.html`. The root-domain block in `deploy/Caddyfile` serves it with status 404 for unknown paths (`handle_errors 404`).

After changing `deploy/Caddyfile`, reload Caddy: `docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile`. The production Caddyfile trusts the private Compose network (`trusted_proxies static private_ranges`) so the `X-Forwarded-Proto: https` set by cloudflared reaches the app and share links use https.

## Optional landing service (nginx)

```bash
docker compose --profile tunnel --profile landing up -d
```

Then edit `deploy/Caddyfile`: comment out the static `{$ROOT_DOMAIN}` block, uncomment the `reverse_proxy landing:80` block, and reload with `docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile`. Reverse the edit to go back to static files.

## Local test on Docker Desktop

Runs the same stack on a laptop against the local Supabase stack, over plain HTTP.

1. Start local Supabase yourself. Copy `deploy/compose.local.env.example` to `.env`. It sets `ROOT_DOMAIN=localhost`, `APP_DOMAIN=app.localhost` and `NEXT_PUBLIC_SUPABASE_URL=http://host.docker.internal:54321` (used by the browser and the containers), and takes the publishable key of the local stack.
2. Create the `ENV_DIR` folder with `app.env`, `worker.env` and `r-service.env` from the examples. In `worker.env` and `app.env` set `SUPABASE_SECRET_KEY` to the secret key of the local stack.
3. Stop the host worker (`npm run worker`) first. The container worker replaces it, and two workers would claim the same runs.

```bash
docker compose build app
docker compose --profile landing-build run --rm landing-build
docker compose -f docker-compose.yml -f deploy/compose.local.yml up -d --build
```

Open `http://localhost` (landing files) and `http://app.localhost` (app). Caddy serves HTTP only and requests no certificates. `deploy/compose.local.yml` publishes Caddy's port 80 on the host and does not enable the `tunnel` profile, so `cloudflared` does not start and `cloudflared.env` is not needed. Add `--profile landing` before `up` to include nginx. Stop with:

```bash
docker compose -f docker-compose.yml -f deploy/compose.local.yml down
```

Add `-v` to `down` to also delete the Caddy volumes.
