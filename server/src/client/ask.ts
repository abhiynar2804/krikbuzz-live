export function setupAsk(token: () => string | undefined, login: () => void) {
  const form = document.querySelector<HTMLFormElement>("#ask")!;
  const input = document.querySelector<HTMLInputElement>("#question")!;
  const button = document.querySelector<HTMLButtonElement>("#askButton")!;
  const answer = document.getElementById("answer")!;
  form.onsubmit = async (event) => {
    event.preventDefault();
    const auth = token();
    if (!auth) return login();
    const question = input.value.trim();
    if (!question || button.disabled) return;
    button.disabled = true;
    answer.textContent = "Checking the scorebook…";
    try {
      const response = await fetch("/api/matches/demo/ask", {
        method: "POST",
        headers: { Authorization: "Bearer " + auth, "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await response.json();
      if (auth === token()) answer.textContent = response.ok ? data.answer : data.error;
    } catch {
      if (auth === token()) answer.textContent = "Could not get an answer. Please try again.";
    } finally {
      button.disabled = false;
    }
  };
}
