import type { ChatMessage } from "../services/chat.js";
import type { Leader } from "../services/predictions.js";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { pagesSince, type Ball, type BallRepo } from "../services/balls.js";
import { parseSeq } from "../services/seq.js";
import { DEMO_MATCH_ID } from "../sim/simulator.js";

const HEARTBEAT_MS = 30_000;
// A client this far behind is dropped; it can reconnect and replay from its last seq
const MAX_BUFFERED_BYTES = 32 * 1024 * 1024;

interface Client {
  socket: WebSocket;
  matchId: string;
  /** Highest ball seq sent, so no ball is ever sent twice */
  lastSeq: number;
  /** Holds live balls while missed ones are being replayed; null once live */
  pending: { ball: Ball; data: string }[] | null;
  alive: boolean;
}

export interface Hub {
  attach(server: Server): void;
  publishChat(message: ChatMessage): void;
  publishLeaderboard(matchId: string, leaderboard: Leader[]): void;
  publishBall(ball: Ball): void;
  publishCommentary(matchId: string, seq: number, commentary: string): void;
  watchers(): number;
  close(): void;
}

function send(client: Client, seq: number, data: string, limit = MAX_BUFFERED_BYTES, sent?: () => void) {
  const { socket } = client;
  if (seq <= client.lastSeq || socket.readyState !== WebSocket.OPEN) return;
  if (socket.bufferedAmount > limit) {
    socket.terminate();
    return;
  }
  client.lastSeq = seq;
  socket.send(data, sent);
}

const encode = (ball: Ball) => JSON.stringify({ type: "ball", ...ball });

function reject(socket: Duplex, status: string) {
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

export function createHub(balls: BallRepo): Hub {
  const clients = new Set<Client>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  let heartbeat: NodeJS.Timeout | undefined;

  // Chat and standings share the transport, never the ball replay cursor.
  function broadcast(matchId: string, event: object) {
    const data = JSON.stringify(event);
    for (const { socket, matchId: id } of clients) {
      if (id !== matchId || socket.readyState !== WebSocket.OPEN) continue;
      if (socket.bufferedAmount > MAX_BUFFERED_BYTES) socket.terminate();
      else socket.send(data);
    }
  }

  async function connect(socket: WebSocket, matchId: string, since: number | null) {
    const client: Client = { socket, matchId, lastSeq: since ?? 0, pending: [], alive: true };
    // Subscribe BEFORE reading the database, so a ball bowled during the read is not lost
    clients.add(client);
    socket.on("close", () => clients.delete(client));
    socket.on("error", () => socket.terminate());
    socket.on("pong", () => (client.alive = true));

    try {
      // Without `since` the client is new and only wants live balls
      if (since !== null) {
        for await (const page of pagesSince(balls, matchId, since)) {
          if (socket.readyState !== WebSocket.OPEN) break;
          for (const ball of page.slice(0, -1)) send(client, ball.seq, encode(ball), Infinity);
          // Read the next page only once this one has left the server
          const last = page.at(-1)!;
          if (last.seq > client.lastSeq) {
            await new Promise<void>((done) => send(client, last.seq, encode(last), Infinity, () => done()));
          }
        }
      }
    } catch (error) {
      console.error("Replay failed:", error instanceof Error ? error.message : error);
      clients.delete(client);
      socket.close(1011, "Replay failed, reconnect");
      return;
    }
    // No await from here on, so no live ball can slip in between the flush and going live
    for (const { ball, data } of client.pending!) send(client, ball.seq, data, Infinity);
    client.pending = null;
  }

  function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    socket.on("error", () => socket.destroy());
    const url = URL.parse(req.url ?? "", "http://localhost");
    if (url?.pathname !== "/ws") return reject(socket, "404 Not Found");

    const matchId = url.searchParams.get("matchId");
    if (matchId !== DEMO_MATCH_ID) return reject(socket, "404 Not Found");

    const raw = url.searchParams.get("since");
    const since = raw === null ? null : parseSeq(raw);
    if (raw !== null && since === null) return reject(socket, "400 Bad Request");

    wss.handleUpgrade(req, socket, head, (ws) => void connect(ws, matchId, since));
  }

  return {
    attach(server) {
      server.on("upgrade", onUpgrade);
      // Drops connections that vanished without closing, e.g. a phone that lost signal
      heartbeat = setInterval(() => {
        for (const client of clients) {
          if (!client.alive) {
            client.socket.terminate();
            continue;
          }
          client.alive = false;
          client.socket.ping();
        }
      }, HEARTBEAT_MS);
      heartbeat.unref();
    },
    publishChat(message) {
      broadcast(message.matchId, { type: "chat", ...message });
    },
    publishLeaderboard(matchId, leaderboard) {
      broadcast(matchId, { type: "leaderboard", matchId, leaderboard });
    },
    // Sent after the ball, and never moves the replay cursor
    publishCommentary(matchId, seq, commentary) {
      broadcast(matchId, { type: "commentary", matchId, seq, commentary });
    },
    watchers: () => clients.size,
    publishBall(ball) {
      // Serialised once, however many fans are connected
      const data = encode(ball);
      for (const client of clients) {
        if (client.matchId !== ball.matchId) continue;
        if (client.pending) client.pending.push({ ball, data });
        else send(client, ball.seq, data);
      }
    },
    close() {
      clearInterval(heartbeat);
      for (const { socket } of clients) socket.close(1001, "Server restarting");
    },
  };
}
