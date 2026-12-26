import type { ChatMessage } from "../services/chat.js";
import type { Leader } from "../services/predictions.js";
import type { Ball } from "../services/balls.js";
import type { Scoreboard } from "../services/scoreboard.js";

export interface Match {
  id: string;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  lastSeq: number;
  score: Scoreboard;
}

export class LiveMatch {
  since: number;

  constructor(readonly match: Match) {
    this.since = Math.max(0, match.lastSeq - 30);
  }

  // Replay populates the feed, but the snapshot already scored those balls.
  accept(ball: Ball) {
    const m = this.match;
    if (ball.matchId !== m.id || !Number.isSafeInteger(ball.seq) || ball.seq <= this.since) return false;
    this.since = ball.seq;
    if (ball.seq <= m.lastSeq) return true;

    if (ball.innings !== m.innings) {
      if ((ball.innings - m.innings) % 2) [m.battingTeam, m.bowlingTeam] = [m.bowlingTeam, m.battingTeam];
      m.innings = ball.innings;
      m.score = { runs: 0, wickets: 0, legalBalls: 0, overs: "0.0", runRate: 0 };
    }
    const s = m.score;
    s.runs += ball.runsBat + ball.extraRuns;
    if (ball.isWicket) s.wickets++;
    if (ball.isLegal) s.legalBalls++;
    s.overs = Math.floor(s.legalBalls / 6) + "." + s.legalBalls % 6;
    s.runRate = s.legalBalls ? Math.round(s.runs * 600 / s.legalBalls) / 100 : 0;
    m.lastSeq = ball.seq;
    return true;
  }
}

export function watch(
  render: (match: Match, ball?: Ball) => void,
  status: (message: string) => void,
  chat: (messages: ChatMessage[] | null) => void,
  standings: (leaders: Leader[] | null) => void,
  commentary: (seq: number, text: string) => void,
) {
  let live: LiveMatch | undefined;
  let socket: WebSocket | undefined;
  let timer: number;
  let delay = 1000;

  function retry() {
    window.clearTimeout(timer);
    const old = socket;
    socket = undefined;
    old?.close();
    status("Reconnecting");
    timer = window.setTimeout(connect, delay);
    delay = Math.min(30000, delay * 2);
  }

  async function connect() {
    try {
      if (!live) {
        const response = await fetch("/api/matches", { cache: "no-store", signal: AbortSignal.timeout(10000) });
        if (!response.ok) return retry();
        const { matches } = await response.json() as { matches: Match[] };
        const match = matches.find(m => m.id === "demo");
        if (!match) return retry();
        live = new LiveMatch(match);
        render(match);
      }
      const state = live;
      const url = new URL("/ws", location.href);
      url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("matchId", state.match.id);
      url.searchParams.set("since", String(state.since));
      const ws = socket = new WebSocket(url);
      // A dead Wi-Fi link can leave a socket apparently open for minutes.
      function watchdog() {
        window.clearTimeout(timer);
        timer = window.setTimeout(retry, 15000);
      }
      watchdog();
      // Subscribe before fetching so an award during the request wins over a stale snapshot.
      let receivedBoard = false;
      async function loadChat() {
        try {
          const response = await fetch(`/api/matches/${state.match.id}/chat`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
          if (!response.ok) throw new Error("Chat unavailable");
          const data = await response.json();
          if (socket === ws) chat(data.messages);
        } catch {
          if (socket === ws) chat(null);
        }
      }
      ws.onopen = async () => {
        void loadChat();
        try {
          const response = await fetch(`/api/matches/${state.match.id}/leaderboard`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
          if (!response.ok) throw new Error("Leaderboard unavailable");
          const data = await response.json();
          if (socket === ws && !receivedBoard) standings(data.leaderboard);
        } catch {
          if (socket === ws && !receivedBoard) standings(null);
        }
      };
      ws.onclose = () => { if (socket === ws) retry(); };
      ws.onmessage = event => {
        if (socket !== ws) return;
        let ball;
        try { ball = JSON.parse(event.data); } catch { return retry(); }
        if (ball?.type === "chat" && ball.matchId === state.match.id) {
          chat([ball]);
          return;
        }
        if (ball?.type === "leaderboard" && ball.matchId === state.match.id) {
          receivedBoard = true;
          standings(ball.leaderboard);
          return;
        }
        if (ball?.type === "commentary" && ball.matchId === state.match.id) {
          commentary(ball.seq, ball.commentary);
          return;
        }
        if (ball?.type !== "ball" || !state.accept(ball)) return;
        watchdog();
        delay = 1000;
        status(state.since < state.match.lastSeq ? "Syncing" : "Live");
        render(state.match, ball);
      };
    } catch {
      retry();
    }
  }

  window.addEventListener("offline", () => { if (socket) retry(); });
  void connect();
}
