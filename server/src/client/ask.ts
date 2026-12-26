export function setupAsk(token: () => string | undefined, login: () => void) {
  const form = document.querySelector<HTMLFormElement>("#ask")!;
  const input = document.querySelector<HTMLInputElement>("#question")!;
  const button = document.querySelector<HTMLButtonElement>("#askButton")!;
  const answer = document.getElementById("answer")!;
  const mic = document.querySelector<HTMLButtonElement>("#mic")!;
  // Speech recognition is missing in some browsers, where the button stays hidden
  const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
  mic.hidden = !Recognition;
  mic.onclick = () => {
    const recognition = new Recognition();
    recognition.lang = "en-IN";
    recognition.onresult = (event: any) => {
      input.value = event.results[0][0].transcript;
      form.requestSubmit();
    };
    recognition.onerror = () => (answer.textContent = "Could not hear you. Type the question instead.");
    recognition.onend = () => (mic.disabled = false);
    mic.disabled = true;
    recognition.start();
  };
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
