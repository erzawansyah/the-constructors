# The Constructors — an AI psychometric committee

AI agents that build psychological scales. Tell it what you want to measure about yourself, and a committee of AI agents follows the procedure a human psychometric team would: defining the construct, searching for published instruments, writing items, running an expert-panel review, and screening the items with simulated respondents before the scale reaches you.

> Simulation is not validation. Scales produced here are screening drafts, not validated or diagnostic instruments.

## Status

Early development. Built for [Kiroween 2026](https://kiroween.devpost.com) (Frankenstein category).

## Deployment

Docker Compose runs the stack on one VPS. The database and auth stay in Supabase Cloud and are not a service.

| Service     | Image                | Reachable from | Notes                                                                 |
| ----------- | -------------------- | -------------- | --------------------------------------------------------------------- |
| `caddy`     | `caddy:2`            | internet       | Only service with published ports (80, 443). Automatic HTTPS.         |
| `app`       | built from `Dockerfile` | `caddy`     | Next.js on port 3000, no published port.                              |
| `worker`    | same image as `app`  | none           | Pipeline worker; waits for a healthy `r-service`.                     |
| `r-service` | built from `r-service/Dockerfile` | `worker` | Exposes 8000 on the Compose network only, never published. |
| `landing`   | `nginx:alpine`       | `caddy`        | Optional, Compose profile `landing`.                                  |

Caddy routes `ROOT_DOMAIN` to the landing files, `APP_DOMAIN` to `app:3000`, and redirects `www.ROOT_DOMAIN` to `ROOT_DOMAIN`.

### Configuration

1. Copy `deploy/compose.env.example` to `.env` in the repository root and fill in `ROOT_DOMAIN`, `APP_DOMAIN`, `LANDING_DIR`, `ENV_DIR`, `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
2. Create the folder named by `ENV_DIR` **outside the repository**. Copy `deploy/env/app.env.example`, `worker.env.example` and `r-service.env.example` into it as `app.env`, `worker.env` and `r-service.env`, then fill them in. Model keys go only in `worker.env`. `R_SERVICE_TOKEN` must be the same in `worker.env` and `r-service.env`.
3. `LANDING_DIR` is either `./landing` inside this repository or an absolute path to a separate checkout. A relative value must start with `./`.

### Commands

```bash
docker compose build r-service
docker compose build app
docker compose up -d
```

The worker uses the image built for `app`; it is not built twice. Run the one-off scripts inside the worker container:

```bash
docker compose exec worker node_modules/.bin/tsx src/catalog-seed/cli.ts                  # dry run
docker compose exec worker node_modules/.bin/tsx src/catalog-seed/cli.ts --confirm-write  # write the catalog seed
docker compose exec worker node_modules/.bin/tsx scripts/r-health.ts                      # R service health
```

### Optional landing service (nginx)

```bash
docker compose --profile landing up -d
```

Then edit `deploy/Caddyfile`: comment out the static `{$ROOT_DOMAIN}` block, uncomment the `reverse_proxy landing:80` block, and reload with `docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile`. Reverse the edit to go back to static files.

### Local test on Docker Desktop

Runs the same stack on a laptop against the local Supabase stack, over plain HTTP.

1. Start local Supabase yourself. Copy `deploy/compose.local.env.example` to `.env`. It sets `ROOT_DOMAIN=localhost`, `APP_DOMAIN=app.localhost` and `NEXT_PUBLIC_SUPABASE_URL=http://host.docker.internal:54321` (used by the browser and the containers), and takes the publishable key of the local stack.
2. Create the `ENV_DIR` folder with `app.env`, `worker.env` and `r-service.env` from the examples. In `worker.env` and `app.env` set `SUPABASE_SECRET_KEY` to the secret key of the local stack.
3. Stop the host worker (`npm run worker`) first. The container worker replaces it, and two workers would claim the same runs.

```bash
docker compose -f docker-compose.yml -f deploy/compose.local.yml up -d --build
```

Open `http://localhost` (landing files) and `http://app.localhost` (app). Caddy serves HTTP only and requests no certificates. Add `--profile landing` before `up` to include nginx. Stop with:

```bash
docker compose -f docker-compose.yml -f deploy/compose.local.yml down
```

Add `-v` to `down` to also delete the Caddy volumes.

## License

MIT — see [LICENSE](LICENSE).
