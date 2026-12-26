let loaded = 0;

/** Fetches the previous innings summary once per innings */
export function loadSummary(innings: number) {
  if (innings === loaded) return;
  loaded = innings;
  const box = document.getElementById("summary")!;
  fetch("/api/matches/demo/summary", { signal: AbortSignal.timeout(10000) })
    .then((response) => (response.ok ? response.json() : Promise.reject()))
    .then(({ summary }) => {
      box.hidden = !summary;
      if (!summary) return;
      document.getElementById("summaryTitle")!.textContent = `Innings ${summary.innings} summary`;
      document.getElementById("summaryText")!.textContent = summary.summary;
      document.getElementById("highlights")!.replaceChildren(...summary.highlights.map((text: string) => {
        const row = document.createElement("li");
        row.textContent = text;
        return row;
      }));
    })
    // Try again with the next ball
    .catch(() => (loaded = 0));
}
