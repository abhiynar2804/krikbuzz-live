import { watch } from "./live.js";

const byId = (id: string) => document.getElementById(id)!;
const feed = byId("feed");

watch((m, ball) => {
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
  outcome.textContent = ball.commentary || ball.dismissal || ball.extraType ||
    (runs === 0 ? "Dot ball" : runs === 1 ? "1 run" : runs + " runs");
  detail.append(ball.bowler + " to " + ball.striker, outcome);
  row.append(position, badge, detail);
  feed.prepend(row);
  if (feed.childElementCount > 200) feed.lastElementChild!.remove();
}, message => {
  byId("status").textContent = message;
  byId("status").toggleAttribute("data-live", message === "Live");
});

const dialog = document.querySelector("dialog")!;
const form = document.querySelector("form")!;
const nameInput = form.querySelector<HTMLInputElement>("[name=name]")!;
const password = form.querySelector<HTMLInputElement>("[name=password]")!;
const submit = byId("submit") as HTMLButtonElement;
const toggle = byId("switch") as HTMLButtonElement;
const account = byId("account");
let signup = false;
let session: { token: string; user: { name: string } } | undefined;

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
    byId("fan").textContent = data.user.name;
    account.textContent = "Log out";
    dialog.close();
  } catch {
    byId("error").textContent = "Could not connect. Please try again.";
  } finally {
    submit.disabled = toggle.disabled = false;
  }
};
