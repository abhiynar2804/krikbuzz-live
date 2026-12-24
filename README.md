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
| `POST /api/matches/:id/simulate` | admin | 403 for fans; simulator comes in Phase 2 |

## Test

`npm test`. Set `TEST_DATABASE_URL` to a throwaway Postgres database to include the database test.
