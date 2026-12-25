import type { ChatMessage } from "../services/chat.js";

const log = document.getElementById("messages")!;
const empty = document.getElementById("chatEmpty")!;

// History, socket deliveries and the sender's HTTP response can overlap.
export function showMessages(messages: ChatMessage[] | null) {
  const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
  for (const message of messages ?? []) {
    const next = Array.from(log.children).find(row => Number(row.id.slice(4)) >= message.id);
    const id = "msg-" + message.id;
    if (next?.id === id) continue;
    const row = document.createElement("p");
    row.id = id;
    const author = document.createElement("b");
    author.textContent = message.name;
    row.append(author, message.text);
    log.insertBefore(row, next ?? null);
    if (log.childElementCount > 50) log.firstElementChild!.remove();
  }
  if (follow) log.scrollTop = log.scrollHeight;
  empty.hidden = !!log.childElementCount;
  empty.textContent = messages ? "Start the conversation." : "Chat history unavailable.";
}

export function setupChat(token: () => string | undefined, login: () => void) {
  const form = document.querySelector<HTMLFormElement>("#chat")!;
  const draft = document.querySelector<HTMLInputElement>("#draft")!;
  const send = document.querySelector<HTMLButtonElement>("#send")!;
  const notice = document.getElementById("chatNotice")!;
  form.onsubmit = async event => {
    event.preventDefault();
    const auth = token();
    if (!auth) return login();
    const text = draft.value.trim();
    if (!text || send.disabled) return;
    send.disabled = true;
    notice.textContent = "";
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { Authorization: "Bearer " + auth, "Content-Type": "application/json" },
        body: JSON.stringify({ matchId: "demo", text }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await response.json();
      if (auth !== token()) return;
      if (!response.ok) {
        notice.textContent = data.error;
        return;
      }
      showMessages([data.message]);
      if (draft.value.trim() === text) draft.value = "";
    } catch {
      if (auth === token()) notice.textContent = "Could not confirm delivery. Check chat before retrying.";
    } finally {
      send.disabled = false;
    }
  };
}
