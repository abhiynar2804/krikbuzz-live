# Architecture

## Diagram

```mermaid
flowchart LR
  C[Web client / PWA] -- REST --> A[Express API]
  C <-- WebSocket --> H[WebSocket hub]
  S[Ball simulator] --> DB[(Postgres)]
  S -- 1. ball --> H
  S -- 2. after the ball --> M[Commentator]
  M -- line --> H
  M --> DB
  A --> DB
  A --> G[Gemini]
  M --> G
```

Everything except Postgres and Gemini is one Node process.

## Data model

```mermaid
erDiagram
  users ||--o{ predictions : makes
  users ||--o{ chat_messages : writes
  users { int id PK
          text email UK
          text password_hash
          text role }
  balls { int seq PK
          text match_id
          int innings
          int over_number
          int ball_in_over
          bool is_legal
          bool is_wicket
          text commentary }
  predictions { int id PK
                int user_id FK
                int innings
                int over_number
                text bucket
                int points }
  chat_messages { int id PK
                  int user_id FK
                  text text }
```

The score is never stored. It is computed from balls by one pure function, so it cannot drift.
Unique indexes allow one legal ball per position and one prediction per fan per over.

## Key flows

**Reconnect.** Subscribe first and buffer, read `seq > since` from the database, send it, then flush
the buffer, skipping any `seq` already sent.

**Prediction lock.** Submitting a pick and inserting a ball take the same per-match advisory lock, so a
pick cannot slip in after the over has started. Points are awarded in the ball's transaction.

**AI grounding.** Code computes the facts. The model only words them, and a reply with a number or
player that is not in them is dropped.

## Trade-offs

| Choice | Gain | Cost |
|---|---|---|
| One service | One deploy and one link | Cannot scale the hub separately |
| Plain SQL, no ORM | Locking and queries are explicit | Schema changes are manual |
| Plain TypeScript client | No framework to download | DOM code grows harder to maintain |
| `ws` without Redis | Simple | One instance only |
| Rate limits in memory | No extra store | Reset on restart |
| Budgeted model commentary | Stays within a small quota | Most lines are templates |
| Token in `sessionStorage` | Survives a reload | Readable by any injected script |

Scaling limits and fixes are in the README under "What breaks first at 100,000 fans".
