# PMC SMART TRACK

Field-force attendance and live tracking. One Node process serves:

| Path | What |
|---|---|
| `/` | Public landing page with pricing (React, `apps/dashboard/src/landing`); Login goes to `/app/` |
| `/api/v1/*` | REST API (NestJS 11, MySQL 8.4 / MariaDB 10.11, no ORM) |
| `/ws` | Live updates for the dashboard (locations, sessions, visits, alerts, exports) |
| `/app/` | Admin dashboard (React 19 + Vite, built into `apps/api/public/app`) |
| `/employee.html`, `/admin.html` | Browser test pages that act as a phone and a quick admin view |
| `/diag.html` | Deployment checks; only when `TEST_KEY` is set |
| `/docs` | Swagger; only when `ENABLE_DOCS=true` or outside production |

The Android app talks to the same `/api/v1/mobile/*` and `/api/v1/auth/employee/*` endpoints as `employee.html`.

```
packages/shared    Enums, limits, settings schema and validation shared by API and dashboard
apps/api           NestJS API, SQL migrations (apps/api/migrations), test pages (apps/api/public)
apps/dashboard     Admin dashboard (Vite, base /app/)
scripts/           Build helpers, docker init SQL
```

---

## 1. Run locally

Needs Node 22+ and a MySQL 8.4 (or MariaDB 10.11) database. With Docker, see section 2 instead.

```bash
npm install
cp .env.example .env        # then fill in DB_*, JWT_SECRET, ADMIN_* (see below)
npm run build               # shared → api → dashboard, then copies the dashboard into the API
npm start                   # http://localhost:3100
```

Minimum `.env` for local work:

```dotenv
NODE_ENV=development
PORT=3100
JWT_SECRET=any-32-or-more-random-characters-here
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=fieldtrack
DB_PASSWORD=...
DB_NAME=fieldtrack
DB_SSL=true
ADMIN_EMAIL=admin@fieldtrack.local
ADMIN_PASSWORD=admin1234
SEED_DEMO=true
TEST_KEY=any-string
```

Migrations run on boot. With `SEED_DEMO=true` an empty database gets:

| Who | Login | Password |
|---|---|---|
| Super admin | `ADMIN_EMAIL` | `ADMIN_PASSWORD` |
| Manager (North team) | `manager@fieldtrack.local` | `test1234` |
| Employees | `E001` … `E005` | `test1234` |

plus three clients and a head-office geofence around Connaught Place, Delhi.

### Dashboard with hot reload

```bash
npm start                   # API on 3100 (terminal 1)
npm run dev:dashboard       # Vite on http://localhost:5173/app/ (terminal 2), proxies /api and /ws to 3100
```

Set `API_URL` to proxy somewhere else, e.g. `API_URL=https://staging.example.com npm run dev:dashboard`.

### Simulate phones

Drives N employees through the real mobile API: login, consent, punch-in, a GPS walk around Delhi in batches, a client visit, punch-out. Use it to watch the live map and fill reports.

```bash
npm run simulate -- --url http://localhost:3100 --count 3 --minutes 10 --tick 5
```

| Flag | Default | Meaning |
|---|---|---|
| `--url` | `http://localhost:3100` | API base |
| `--count` | `5` | Employees `E001…E00n` |
| `--minutes` | `10` | How long each one walks |
| `--tick` | `5` | Seconds between GPS points |
| `--password` | `test1234` | Employee password |

Each simulated phone uses device id `sim-E00n`. An employee already bound to another phone (E001 and E002 after you use the browser test pages) gets `DEVICE_NOT_BOUND`; reset the device from the employee's page in the dashboard, or start from `E003`.

### Tests

```bash
npm test                    # unit tests (22)
npm run test:e2e            # API end-to-end against a real database (69)
npm run typecheck           # API + dashboard
```

The e2e suites drop and recreate every table in the **test** database on each run. They read:

| Variable | Default |
|---|---|
| `TEST_DB_HOST` | `127.0.0.1` |
| `TEST_DB_PORT` | `3306` (use `3307` for the compose MySQL) |
| `TEST_DB_USER` / `TEST_DB_PASSWORD` | `fieldtrack` / `fieldtrack-dev-pw` |
| `TEST_DB_NAME` | `fieldtrack_test` |
| `TEST_DB_SSL` | `true` |

| Suite | Covers |
|---|---|
| `api.e2e.ts` | Health, diagnostics, cron, employee auth and device binding, refresh rotation, consent, punch-in/out, selfies, location batches, distance, gaps, alerts, scoping, CSV import, live socket |
| `features.e2e.ts` | Clients (CRUD, idempotent create, verify, nearby), visits (check-in/out, replay, flags, new clients, scoping), geofences (validation, CRUD), reports (daily, attendance, distance, visits, filters, ranges) and exports (CSV, Excel, background export, ownership, audit) |
| `resilience.e2e.ts` | Boots and stays healthy while the database is down |

---

## 2. Docker

```bash
docker compose up -d --build            # MySQL 8.4 + app on http://localhost:3100
docker compose logs -f api
```

| Command | Adds |
|---|---|
| `docker compose --profile redis up -d` | Redis 7 on host port 6380. Set `REDIS_URL=redis://redis:6379` in `.env` to use it |
| `docker compose --profile dev up dashboard` | Vite dev server with hot reload on http://localhost:5173/app/ |
| `docker compose --profile mariadb up -d mariadb` | MariaDB 10.11 on host port 3308, for compatibility checks |

- MySQL is published on **3307** so it never clashes with a MySQL on your machine. Its first start also creates `fieldtrack_test`, so `TEST_DB_PORT=3307 npm run test:e2e` works against it. That init script grants to the user `fieldtrack`; change `scripts/docker/mysql-init.sql` if you change `DB_USER`.
- The compose file reads `.env` if present, but always points the app at the `mysql` service.
- Data lives in the `mysql-data` volume. `docker compose down -v` wipes it.
- The image (`Dockerfile`) is a plain production build: `docker build -t fieldtrack . && docker run --env-file .env -p 3100:3100 fieldtrack`.

---

## 3. Deploy

The app is a single Node process with no background worker: jobs (stats, auto punch-out, alerts, exports, partition upkeep, report rollups) run in-process. Every host below runs the same commands.

| | |
|---|---|
| Build | `npm ci && npm run build` |
| Start | `npm start` |
| Health check | `GET /api/v1/health/ready` |
| Node | 22 or newer |

### Production environment

Required: `NODE_ENV=production`, `JWT_SECRET` (32+ random characters), `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`.

Usually needed:

| Variable | Why |
|---|---|
| `DB_SSL=true` | MySQL 8.4 hosts need TLS for `caching_sha2_password` |
| `CLOUDINARY_URL` | Selfies and visit photos. Without it, punch-in fails with `STORAGE_UNAVAILABLE` when a selfie is required |
| `FIREBASE_SERVICE_ACCOUNT_B64` | Push messages to phones (base64 of the service-account JSON) |
| `CRON_SECRET` | Lets an outside pinger run jobs when the host sleeps idle processes |
| `TEST_KEY` | Turns on `/diag.html` for the first deploy; remove it afterwards |
| `SMTP_URL`, `MAIL_FROM` | Alert e-mails |
| `CORS_ORIGIN` | Only if the dashboard is served from another origin |
| `REDIS_URL` | Only when you run more than one instance (section 5) |

Production refuses to start with the default `JWT_SECRET`, `ADMIN_PASSWORD=admin1234` or `SEED_DEMO=true`.

### GoDaddy Node.js hosting (cPanel)

1. Create a MySQL 8 database and user in cPanel. Note host, name, user and password.
2. Zip the project **without** `node_modules`, `dist`, `apps/api/public/app`, `.env`, `_mini`, `data`, then upload and extract it.
3. In *Setup Node.js App*: Node 22, application root = the extracted folder, startup file `apps/api/dist/main.js`.
4. Add the environment variables above. Set `DB_SSL=true`.
5. Open the app's terminal (or SSH): `npm ci && npm run build`, then restart the app.
6. Open `/diag.html?key=<TEST_KEY>` and run every check. If the database check fails with an access error, add the shown outbound IP under *Remote MySQL*.
7. Shared hosting suspends idle apps. Point an uptime pinger (UptimeRobot, cron-job.org) every 5 minutes at `POST https://your-domain/api/v1/internal/cron/tick` with header `X-Cron-Secret: <CRON_SECRET>`.
8. Sign in at `/app/` with `ADMIN_EMAIL`. Change the password, then remove `TEST_KEY`.

### VPS (Ubuntu, nginx, systemd)

```bash
sudo apt install -y nginx mysql-server
git clone <repo> /opt/fieldtrack && cd /opt/fieldtrack
npm ci && npm run build
sudo cp .env.example /opt/fieldtrack/.env && sudo nano /opt/fieldtrack/.env
```

`/etc/systemd/system/fieldtrack.service`:

```ini
[Unit]
Description=FieldTrack
After=network.target mysql.service

[Service]
WorkingDirectory=/opt/fieldtrack
EnvironmentFile=/opt/fieldtrack/.env
ExecStart=/usr/bin/node apps/api/dist/main.js
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
```

nginx (the `/ws` block is what keeps the live map working):

```nginx
server {
  server_name track.example.com;
  client_max_body_size 6m;
  location /ws {
    proxy_pass http://127.0.0.1:3100;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 120s;
  }
  location / {
    proxy_pass http://127.0.0.1:3100;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

```bash
sudo systemctl enable --now fieldtrack
sudo certbot --nginx -d track.example.com
```

With Docker on the VPS instead: copy `.env`, set `NODE_ENV=production` and `SEED_DEMO=false`, run `docker compose up -d --build`, and keep the same nginx block.

### Render, Railway, Fly and similar

Use the `Dockerfile`, or a Node service with the build and start commands above. Set the health check path to `/api/v1/health/ready` and use a managed MySQL 8 (or PlanetScale-compatible MySQL with `DB_SSL=true`). Free tiers that sleep need the cron pinger from the GoDaddy steps.

### Updating

`git pull && npm ci && npm run build`, then restart. New migrations in `apps/api/migrations` apply on boot. Each one runs once and is recorded in `schema_migrations`. To apply them before restarting, run `npm run migrate`.

---

## 4. Backups and retention

- **Database:** a nightly `mysqldump --single-transaction --routines --no-tablespaces -h $DB_HOST -u $DB_USER -p $DB_NAME | gzip > fieldtrack-$(date +%F).sql.gz`, kept off the server (S3, Backblaze, Google Drive). On GoDaddy, cPanel's *Backup* does the same. Test a restore into a scratch database once.
- **Location points** are partitioned by month. Months older than *Settings → Data retention* are dropped automatically. Sessions, visits, daily summaries and the audit log are kept.
- **Photos** live in Cloudinary. Back them up from the Cloudinary console if you need them beyond the account's own retention.
- **Exports** are kept for one day and then deleted.

---

## 5. Scaling

One small instance (1 vCPU, 1 GB) handles a few hundred phones sending a batch every minute. When you outgrow it:

1. Move MySQL to its own server or a managed database first.
2. Add Redis (`REDIS_URL`). Rate limits, idempotency keys and live-map fan-out then work across instances.
3. Run 2+ app instances behind the load balancer, with sticky sessions for `/ws`. Leave `SCHEDULER=in-process` on exactly one instance and set `SCHEDULER=off` on the rest, or set it to `off` everywhere and drive jobs with the cron pinger.
4. If a proxy can't carry WebSockets, the dashboard notices and refreshes the live map every 10 seconds instead. The header shows *Polling* when that happens.

---

## 6. Switching maps to Google

OpenStreetMap is the default and needs no keys. Switching changes three things: dashboard tiles, reverse geocoding (addresses) and road snapping.

1. **Google Cloud console:** create or pick a project with billing enabled. Enable *Maps JavaScript API*, *Geocoding API* and, for road-snapped distance, *Roads API*.
2. **Create two API keys:**
   - **Browser key:** restrict it to *HTTP referrers* `https://your-domain/*` (add `http://localhost:5173/*` and `http://localhost:3100/*` for local work), and to the Maps JavaScript API only.
   - **Server key:** restrict it to your server's outbound IP, and to the Geocoding and Roads APIs only.
3. Optionally create a **Map ID** (Map management → vector, JavaScript). Advanced markers need it.
4. **Set on the server, then restart:**
   ```dotenv
   MAPS_PROVIDER=GOOGLE
   GOOGLE_MAPS_BROWSER_KEY=...
   GOOGLE_MAPS_SERVER_KEY=...
   GOOGLE_MAPS_MAP_ID=...         # optional
   ```
   `MAPS_PROVIDER=GOOGLE` together with the server key moves geocoding and roads to Google. If `OSRM_URL` is set, it still wins for roads.
5. **In the dashboard,** go to *Settings → Map provider*, choose **GOOGLE** and save. Reload the page. The same section shows which geocoder and road service are active, plus this month's call counts.
6. **Check:** the live map shows Google tiles, a new punch-in gets an address on the employee page, and the browser console has no `RefererNotAllowedMapError`. If the browser key is missing or rejected, the dashboard falls back to OpenStreetMap tiles.
7. **Watch cost:** addresses are cached per ~40 m square (geohash 8), so repeat lookups at the same place are free. Set a daily quota cap on each API in the console.

To switch back, choose **OSM** in Settings (tiles), and set `MAPS_PROVIDER=OSM` and restart (geocoding and roads). Nothing else changes: stored coordinates, distances and addresses stay as they are.

For self-hosted tiles or geocoding, use `MAP_TILE_URL` and `MAP_TILE_ATTRIBUTION`, plus `NOMINATIM_URL` and `GEOCODER_USER_AGENT` (Nominatim's usage policy requires a real contact). Set `GEOCODING=off` to turn address lookup off.

---

## 7. Troubleshooting

| Symptom | Fix |
|---|---|
| `/diag.html` database check fails with an access error | Allow the app's outbound IP on the database (GoDaddy: *Remote MySQL*) |
| `ER_NOT_SUPPORTED_AUTH_MODE` or `RSA public key is not available` | Set `DB_SSL=true`. If the host has no TLS, `DB_ALLOW_PUBLIC_KEY=true` |
| Live map shows *Polling* behind nginx | Add the `/ws` upgrade block. Until then it refreshes every 10 s |
| Phone gets `DEVICE_NOT_BOUND` | The account is bound to another phone. Reset the device on the employee's page in the dashboard |
| Punch-in fails with `STORAGE_UNAVAILABLE` | Set `CLOUDINARY_URL`, or turn off *Selfie on punch-in* in Settings |
| Auto punch-out and alerts stop on shared hosting | The app was idled. Set up the cron pinger |
| `/app/reports` returns 404 after deploy | The dashboard wasn't built. Run `npm run build`, which copies it into `apps/api/public/app` |
