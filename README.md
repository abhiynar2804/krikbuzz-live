# Krikbuzz Live

Real-time cricket match centre. Built in phases; see `CONTRIBUTING.md` for the branching model.

## Run the server

```sh
cd server
npm ci
cp .env.example .env   # fill in the values
npm run dev
```

The schema is applied and the admin is seeded from `ADMIN_EMAIL` / `ADMIN_PASSWORD` on start.

## API so far

| Route | Auth | Notes |
|---|---|---|
| `GET /api/health` | none | `{ "status": "ok" }` |
| `POST /api/auth/signup` | none | `{email,password,name}`, creates a fan |
| `POST /api/auth/login` | none | `{email,password}` |
| `GET /api/matches` | none | `{ "matches": [...] }` with the live score and `lastSeq` |
| `GET /api/matches/:id/balls?since=<seq>` | none | `{ "balls": [...] }`, every ball after `seq` |
| `POST /api/matches/:id/simulate` | admin | bowls one extra ball; 403 for fans |

The server bowls a ball on match `demo` every 2.5 seconds. The next ball is derived from the stored
balls, so a restart resumes where it stopped.

## Realtime

`/ws?matchId=demo&since=<seq>` sends each ball as `{"type":"ball","seq":N,...}`. Leave out `since` to
receive only new balls. `seq` always increases but can skip numbers.

How a reconnect loses nothing:

1. The client is subscribed first, and balls bowled from then on are buffered.
2. Every ball after `since` is read from the database and sent in order.
3. The buffer is sent, skipping any `seq` already sent, and the client is then live.

Check a running server with 50 clients and a forced reconnect:
`cd server && npm run load -- http://localhost:3000`

## Deploy (Render)

1. In the Render dashboard choose **New → Blueprint** and select this repository. `render.yaml` creates
   the web service and database in Singapore and deploys `main` once CI passes.
2. Enter `ADMIN_EMAIL` and `ADMIN_PASSWORD` when asked. `JWT_SECRET` is generated.
3. Point an uptime monitor at `/api/health` every 5 minutes, because a free service sleeps after
   15 idle minutes.
4. Verify: `cd server && npm run smoke -- https://<your-service>.onrender.com`

The free database expires 30 days after it is created.

## Test

`npm test`. To include the database tests, add `TEST_DATABASE_URL` (a throwaway Postgres database) to `.env` and run:

```sh
node --env-file=.env --import tsx --test tests/*.test.ts
```
