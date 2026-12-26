# Krikbuzz Live

Real-time cricket match centre. Built in phases; see `CONTRIBUTING.md` for the branching model.

## Run the server

```sh
cd server
npm ci
cp .env.example .env   # fill in the values
npm run build  # compile the browser client and copy its assets
npm run dev
```

The schema is applied and the admin is seeded from `ADMIN_EMAIL` / `ADMIN_PASSWORD` on start.

## Architecture

One Node service (Express + `ws`) serves the API, the WebSocket hub and the built web client, with
Postgres behind it. The client is plain TypeScript with no UI framework.

```
simulator -> Postgres (balls, seq) -> hub -> every fan      (ball first)
                                  \-> commentator -> hub     (line follows)
```

## API

| Route | Auth | Notes |
|---|---|---|
| `GET /api/health` | none | `{ "status": "ok" }` |
| `POST /api/auth/signup` | none | `{email,password,name}`, creates a fan |
| `POST /api/auth/login` | none | `{email,password}` |
| `GET /api/matches` | none | `{ "matches": [...] }` with the live score and `lastSeq` |
| `GET /api/matches/:id/balls?since=<seq>` | none | `{ "balls": [...] }`, every ball after `seq` |
| `POST /api/matches/:id/simulate` | admin | bowls one extra ball; 403 for fans |
| `POST /api/matches/:id/predictions` | fan | `{"innings":1,"over":2,"bucket":"6-10"}` |
| `POST /api/matches/:id/ask` | user | `{"question":"..."}` returns `{"answer":"..."}` |
| `GET /api/matches/:id/leaderboard` | none | `{ "leaderboard": [{ "userId": 1, "name": "Sam", "points": 10 }] }` |

Use `demo` for `:id`. Only the next over is open, including over 1 of the next innings once over 20 starts or the tenth wicket falls.
Send the fan token as `Authorization: Bearer <token>`.
Innings and overs are one-based. Pick `0-5`, `6-10` or `11+` before the first delivery, including
a wide or no-ball. A successful pick returns 201. Duplicate or closed picks return 409.
On the sixth legal delivery, runs including extras earn 10 points for the exact bucket,
3 for either adjacent bucket or 0 otherwise. A tenth wicket settles a partial over immediately.
Totals span innings within a match. The socket sends `{"type":"leaderboard","matchId":"demo","leaderboard":[...]}`
when awards are committed. Fetch current standings after connecting or reconnecting.
Only ball messages advance the replay cursor.

The server bowls a ball on match `demo` every 2.5 seconds. The next ball is derived from the stored
balls, so a restart resumes where it stopped.

## Match chat

- `POST /api/matches/:id/chat` accepts `{"text":"Great catch!"}` with a bearer token.
  The server trims text, checks 1–500 characters and returns 201 with `{ "message": ... }`.
- `GET /api/matches/:id/chat` returns the latest 50 accepted messages, oldest first, in `messages`.
  After connecting or reconnecting, merge history with socket
  events by message ID. Chat events contain `type: "chat"`, `id`, `matchId`, `name`, `text` and
  `createdAt`. They do not advance the ball cursor.
- Each authenticated user gets five valid submission attempts per rolling ten seconds, including
  moderated rejections. The sixth returns 429 with `Retry-After` in seconds. The limiter is in
  memory on the single Render process. Restarts reset it and replicas would need shared state.
- Set `LLM_API_KEY` to a Gemini API key in the server environment (Render → Environment for
  production). Keep the key out of the browser and Git. Only the message text is submitted for
  classification with `gemini-3.1-flash-lite`. A missing key, timeout (4 seconds), failed request or invalid
  verdict activates a limited local blocklist. Blocked messages return 422 and are never stored
  or broadcast. The blocklist cannot detect all contextual abuse.

## Realtime

`/ws?matchId=demo&since=<seq>` sends each ball as `{"type":"ball","seq":N,...}`. Leave out `since` to
receive only new balls. `seq` always increases but can skip numbers.

How a reconnect loses nothing:

1. The client is subscribed first, and balls bowled from then on are buffered.
2. Every ball after `since` is read from the database and sent in order.
3. The buffer is sent, skipping any `seq` already sent, and the client is then live.

Check a running server with 50 clients and a forced reconnect:
`cd server && npm run load -- http://localhost:3000`

## AI

**Commentary.** The ball is broadcast first. The line is generated from that delivery's fields only,
saved on the ball and sent as `{"type":"commentary","seq":N,"commentary":"..."}`. A line that states
another number, or a wicket or boundary that did not happen, is replaced by a template. So is every
line when the model fails or is slow, when nobody is watching, or above 8 model lines a minute. A 429
pauses model calls for 5 minutes. This keeps a small quota for moderation and questions.

**Ask the match: how invented numbers are stopped**

1. Code computes every statistic from the stored balls of the innings.
2. Predictions, opinions and names that are not in the match are refused before the model is called.
3. A recognised question sends the model only the matching fact, which it may reword.
4. The reply is discarded if it has a number (digits or words) or a player that is not in the facts.
   The computed sentence is returned instead, or a refusal.

Limits: the check covers numbers and player names, not every possible wording mistake. Questions are
about the current innings, or the one before it. Without a model only recognised questions are answered.

## What breaks first at 100,000 fans

1. **The single Node process.** It cannot hold that many sockets, and each ball is sent in one loop, so
   delivery passes 1 second. Fix: several WebSocket instances behind a load balancer, with the ball
   published once through Redis pub/sub.
2. **Reconnect storms.** A redeploy or network blip makes every client query the database at once, and
   `since=0` returns the whole history. Fix: keep recent balls in memory or Redis, cap replay length
   (send a snapshot to clients far behind) and add jitter to the client's retry delay.
3. **Chat fan-out.** Every message goes to every fan. Fix: rooms, batching and sampling.
4. **Single-writer state.** The rate limiter and simulator live in one process. Fix: move the limiter to
   Redis and run exactly one simulator.

Commentary is already generated once per ball, not once per fan.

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
