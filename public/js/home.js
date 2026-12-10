// Fetches live server health and displays the honest runtime mode on the Home page
(async function loadHealthStatus() {
  const pill = document.getElementById("health-pill");
  const modeEl = document.getElementById("status-mode");
  const dbEl = document.getElementById("status-db");
  const storageEl = document.getElementById("status-storage");
  const aiEl = document.getElementById("status-ai");

  if (!pill || !modeEl || !dbEl || !storageEl || !aiEl) {
    return;
  }

  try {
    const response = await fetch("/api/health");
    if (!response.ok) {
      throw new Error(`Health check returned status ${response.status}`);
    }

    const data = await response.json();

    pill.textContent = "Server Online";
    pill.classList.add("status-pill--ok");

    modeEl.textContent =
      data.mode === "local" ? "Local Development" : "Production";
    dbEl.textContent = data.integrations?.database || "Unknown";
    storageEl.textContent = data.integrations?.storage || "Unknown";
    aiEl.textContent = data.integrations?.ai || "Unknown";
  } catch (error) {
    pill.textContent = "Server Unreachable";
    pill.classList.add("status-pill--error");

    modeEl.textContent = "Unavailable";
    dbEl.textContent = "Unavailable";
    storageEl.textContent = "Unavailable";
    aiEl.textContent = "Could not connect to /api/health";
    console.error("Failed to load health status:", error);
  }
})();
