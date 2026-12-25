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

## Test

`npm test`. To include the database tests, add `TEST_DATABASE_URL` (a throwaway Postgres database) to `.env` and run:

```sh
node --env-file=.env --import tsx --test tests/*.test.ts
```
