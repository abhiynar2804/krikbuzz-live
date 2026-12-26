import { restore, save, setupOffline } from "./offline.js";
import { loadSummary } from "./summary.js";
import { setupAsk } from "./ask.js";
import { showMessages, setupChat } from "./chat.js";
import { watch, type Match } from "./live.js";
import type { Ball } from "../services/balls.js";

const byId = (id: string) => document.getElementById(id)!;
const feed = byId("feed");
// Commentary can arrive before its ball while missed balls are still replaying
const lines = new Map<number, string>();

function showCommentary(seq: number, text: string) {
  const line = feed.querySelector(`li[data-seq="${seq}"] small.line`);
  if (line) line.textContent = text;
  else {
    lines.set(seq, text);
    if (lines.size > 200) lines.delete(lines.keys().next().value!);
  }
}

function show(m: Match, ball?: Ball) {
  setTarget(m, ball?.seq === m.lastSeq ? ball.over : undefined);
  loadSummary(m.innings);
  byId("innings").textContent = "Innings " + m.innings;
  byId("batting").textContent = m.battingTeam;
  byId("opponent").textContent = "vs " + m.bowlingTeam;
  byId("total").textContent = m.score.runs + "/" + m.score.wickets;
  byId("overs").textContent = m.score.overs + " overs";
  byId("rate").textContent = "CRR " + m.score.runRate.toFixed(2);
  if (!ball) return;
  byId("waiting").hidden = true;
  const row = document.createElement("li");
  row.dataset.seq = String(ball.seq);
  const position = document.createElement("small");
  position.textContent = (ball.over - 1) + "." + ball.ball;
  const badge = document.createElement("b");
  const runs = ball.runsBat + ball.extraRuns;
  badge.textContent = ball.isWicket ? "W" : String(runs);
  badge.className = ball.isWicket ? "out" : ball.runsBat >= 4 ? "boundary" : "";
  const detail = document.createElement("div");
  const outcome = document.createElement("small");
  outcome.className = "line";
  outcome.textContent = ball.commentary || lines.get(ball.seq) || ball.dismissal || ball.extraType ||
    (runs === 0 ? "Dot ball" : runs === 1 ? "1 run" : runs + " runs");
  detail.append(ball.bowler + " to " + ball.striker, outcome);
  row.append(position, badge, detail);
  feed.prepend(row);
  if (feed.childElementCount > 200) feed.lastElementChild!.remove();
}



const dialog = document.querySelector("dialog")!;
const form = document.querySelector<HTMLFormElement>("dialog form")!;
const nameInput = form.querySelector<HTMLInputElement>("[name=name]")!;
const password = form.querySelector<HTMLInputElement>("[name=password]")!;
const submit = byId("submit") as HTMLButtonElement;
const toggle = byId("switch") as HTMLButtonElement;
const account = byId("account");
let signup = false;
let session: { token: string; user: { name: string; role: string } } | undefined;

// Kept for this tab only, so a reload does not log the fan out
function remember() {
  try {
    if (session) sessionStorage.setItem("session", JSON.stringify(session));
    else sessionStorage.removeItem("session");
  } catch { /* storage blocked */ }
}

function mode(create: boolean) {
  signup = create;
  nameInput.disabled = nameInput.parentElement!.hidden = !create;
  nameInput.required = create;
  password.autocomplete = create ? "new-password" : "current-password";
  password.minLength = create ? 8 : 1;
  byId("title").textContent = submit.textContent = create ? "Sign up" : "Log in";
  toggle.textContent = create ? "Already registered? Log in" : "Create an account";
  byId("error").textContent = "";
}

account.onclick = () => {
  if (session) {
    session = undefined;
    remember();
    (byId("chat") as HTMLFormElement).reset();
    byId("chatNotice").textContent = "";
    (byId("ask") as HTMLFormElement).reset();
    byId("answer").textContent = "";
    resetChoices();
    byId("fan").textContent = "";
    account.textContent = "Log in";
  } else {
    mode(false);
    dialog.showModal();
  }
};
toggle.onclick = () => mode(!signup);
byId("close").onclick = () => dialog.close();
dialog.onclose = () => form.reset();
form.onsubmit = async event => {
  event.preventDefault();
  submit.disabled = toggle.disabled = true;
  byId("error").textContent = "";
  try {
    const response = await fetch(signup ? "/api/auth/signup" : "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json();
    if (!response.ok) {
      byId("error").textContent = data.error;
      return;
    }
    session = data;
    remember();
    resetChoices();
    byId("fan").textContent = data.user.name;
    account.textContent = "Log out";
    dialog.close();
  } catch {
    byId("error").textContent = "Could not connect. Please try again.";
  } finally {
    submit.disabled = toggle.disabled = false;
  }
};

const choices = document.querySelectorAll<HTMLButtonElement>("#choices button");
const notice = byId("notice");
let target: { matchId: string; innings: number; over: number } | undefined;

function resetChoices() {
  notice.textContent = !session ? "Log in to submit a prediction." :
    session.user.role !== "fan" ? "Only fans can predict." : "";
  for (const button of choices) {
    button.disabled = !target || session?.user.role === "admin";
    button.classList.remove("selected");
  }
}

function setTarget(match: Match, started?: number) {
  // The latest delivery identifies the started over even after a first-ball wide.
  if (match.lastSeq && !started) return;
  const nextInnings = started === 20 || match.score.wickets >= 10;
  const innings = match.innings + Number(nextInnings);
  const over = nextInnings ? 1 : (started ?? 0) + 1;
  if (target?.innings === innings && target.over === over) return;
  target = { matchId: match.id, innings, over };
  byId("target").textContent = "Predict over " + over + " · Innings " + innings;
  resetChoices();
}

for (const button of choices) {
  button.onclick = async () => {
    if (!session) return account.click();
    if (!target) return;
    const pick = target;
    const fan = session;
    for (const choice of choices) choice.disabled = true;
    notice.textContent = "Submitting…";
    try {
      const response = await fetch(`/api/matches/${pick.matchId}/predictions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + fan.token },
        body: JSON.stringify({ innings: pick.innings, over: pick.over, bucket: button.textContent }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await response.json();
      if (target !== pick || fan !== session) return;
      if (response.ok) {
        button.classList.add("selected");
        notice.textContent = "Locked in for over " + pick.over + ".";
      } else {
        if (response.status !== 409) resetChoices();
        notice.textContent = data.error;
      }
    } catch {
      if (target !== pick || fan !== session) return;
      resetChoices();
      notice.textContent = "Could not confirm your pick. Try again.";
    }
  };
}

try {
  session = JSON.parse(sessionStorage.getItem("session") ?? "null") ?? undefined;
} catch { /* start logged out */ }
if (session) {
  byId("fan").textContent = session.user.name;
  account.textContent = "Log out";
}
resetChoices();
setupOffline();

setupChat(() => session?.token, () => account.click());
setupAsk(() => session?.token, () => account.click());

// Last, because showing a ball needs everything declared above
// Set while the screen shows the copy saved on this device
let stale = restore((m, balls) => {
  balls.forEach((ball) => show(m, ball));
  if (!balls.length) show(m);
});

watch((m, ball) => {
  if (stale) {
    feed.replaceChildren();
    target = undefined;
    stale = false;
  }
  show(m, ball);
  save(m, ball);
}, message => {
  byId("status").textContent = message;
  byId("status").toggleAttribute("data-live", message === "Live");
}, showMessages, leaders => {
  const list = byId("leaders");
  list.replaceChildren();
  byId("empty").textContent = leaders === null ? "Standings unavailable" :
    leaders.length ? "" : "Scores appear after the first predicted over finishes.";
  let rank = 0;
  leaders?.forEach(({ name, points }, index) => {
    if (leaders[index - 1]?.points !== points) rank = index + 1;
    const row = document.createElement("li");
    const place = document.createElement("small");
    const fan = document.createElement("span");
    const total = document.createElement("strong");
    place.textContent = "#" + rank;
    fan.textContent = name;
    total.textContent = points + " pts";
    row.append(place, fan, total);
    list.append(row);
  });
}, showCommentary);
