// Stage 4: Possible Matches section on Dashboard (uses public fields only)
(function initMatchesSection() {
  const CATEGORY_LABELS = {
    electronics: "Electronics",
    "wallet-keys": "Wallets & Keys",
    bags: "Bags & Backpacks",
    "documents-ids": "Documents & IDs",
    clothing: "Clothing",
    accessories: "Watches, Glasses & Accessories",
    other: "Other"
  };

  const refreshBtn = document.getElementById("refresh-matches-btn");
  const enginePill = document.getElementById("matches-engine-pill");
  const noticeEl = document.getElementById("matches-notice");
  const loadingPanel = document.getElementById("matches-loading");
  const errorPanel = document.getElementById("matches-error");
  const errorMsgEl = document.getElementById("matches-error-message");
  const retryBtn = document.getElementById("matches-retry-btn");
  const emptyPanel = document.getElementById("matches-empty");
  const emptyMsgEl = document.getElementById("matches-empty-message");
  const matchesList = document.getElementById("matches-list");

  if (!matchesList || !refreshBtn) {
    return;
  }

  function formatCategory(cat) {
    return CATEGORY_LABELS[cat] || cat || "Other";
  }

  function isSafeLocalImageUrl(url) {
    return typeof url === "string" && url.startsWith("/uploads/");
  }

  function setEngineBadge(data) {
    enginePill.classList.remove("engine-pill--gemini", "engine-pill--fallback");

    if (data.engine === "gemini") {
      enginePill.textContent = `Google Gemini (${data.model || "gemini-2.5-flash"})`;
      enginePill.classList.add("engine-pill--gemini");
    } else if (data.engine === "rule-based-fallback") {
      enginePill.textContent = "Rule-Based Fallback (Gemini Unavailable)";
      enginePill.classList.add("engine-pill--fallback");
    } else {
      enginePill.textContent = "Local Rule-Based Matching (Gemini Not Configured)";
    }
  }

  function showLoading() {
    loadingPanel.hidden = false;
    errorPanel.hidden = true;
    emptyPanel.hidden = true;
    matchesList.hidden = true;
    noticeEl.hidden = true;
    refreshBtn.disabled = true;
    refreshBtn.textContent = "Scanning...";
  }

  function showError(message) {
    loadingPanel.hidden = true;
    errorPanel.hidden = false;
    emptyPanel.hidden = true;
    matchesList.hidden = true;
    errorMsgEl.textContent =
      message || "Could not compute possible matches right now.";
  }

  function renderMatchSide(item, sideLabel, badgeClass) {
    const side = document.createElement("div");
    side.className = `match-side ${item.reportType === "found" ? "match-side--found" : ""}`;

    const header = document.createElement("div");
    header.className = "match-side-header";

    const typeBadge = document.createElement("span");
    typeBadge.className = `badge ${badgeClass}`;
    typeBadge.textContent = sideLabel;

    const catBadge = document.createElement("span");
    catBadge.className = "badge badge--category";
    catBadge.textContent = formatCategory(item.category);

    header.appendChild(typeBadge);
    header.appendChild(catBadge);

    const body = document.createElement("div");
    body.className = "match-side-body";

    if (isSafeLocalImageUrl(item.imageUrl)) {
      const img = document.createElement("img");
      img.className = "match-thumb";
      img.src = item.imageUrl;
      img.alt = `${item.itemName} (${item.reportType})`;
      img.loading = "lazy";
      body.appendChild(img);
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "match-thumb-placeholder";
      placeholder.setAttribute("aria-hidden", "true");
      placeholder.textContent = item.reportType === "lost" ? "🔎" : "📦";
      body.appendChild(placeholder);
    }

    const info = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = item.itemName;

    const meta = document.createElement("p");
    meta.className = "match-side-meta";
    meta.textContent = `${item.date} • ${item.approximateLocation}`;

    const desc = document.createElement("p");
    desc.className = "match-side-desc";
    desc.textContent = item.description;

    info.appendChild(title);
    info.appendChild(meta);
    info.appendChild(desc);
    body.appendChild(info);

    side.appendChild(header);
    side.appendChild(body);
    return side;
  }

  function renderMatchCard(match) {
    const card = document.createElement("article");
    card.className = "match-card";

    const top = document.createElement("div");
    top.className = "match-card-top";

    const scoreGroup = document.createElement("div");
    scoreGroup.className = "match-score-group";

    const scoreBadge = document.createElement("span");
    scoreBadge.className = `score-badge ${match.score >= 70 ? "score-badge--high" : ""}`;
    scoreBadge.textContent = `${match.score}% Match Score`;

    const labelBadge = document.createElement("span");
    labelBadge.className = "match-warning-label";
    labelBadge.textContent = match.matchLabel || "Possible Match (Needs Verification)";

    scoreGroup.appendChild(scoreBadge);
    scoreGroup.appendChild(labelBadge);

    const engineBadge = document.createElement("span");
    engineBadge.className = "badge badge--status";
    engineBadge.textContent =
      match.engine === "gemini"
        ? "Analyzed by Gemini"
        : match.engine === "rule-based-fallback"
          ? "Rule-Based Fallback"
          : "Rule-Based Score";

    top.appendChild(scoreGroup);
    top.appendChild(engineBadge);

    const pairGrid = document.createElement("div");
    pairGrid.className = "match-pair-grid";
    pairGrid.appendChild(
      renderMatchSide(match.lostItem, "Lost Item", "badge--lost")
    );
    pairGrid.appendChild(
      renderMatchSide(match.foundItem, "Found Item", "badge--found")
    );

    const reasonsBox = document.createElement("div");
    reasonsBox.className = "match-reasons";

    const reasonsHeading = document.createElement("strong");
    reasonsHeading.textContent = "Why these items may match (public clues only):";

    const reasonsList = document.createElement("ul");
    (match.reasons || []).forEach((reason) => {
      const li = document.createElement("li");
      li.textContent = reason;
      reasonsList.appendChild(li);
    });

    reasonsBox.appendChild(reasonsHeading);
    reasonsBox.appendChild(reasonsList);

    card.appendChild(top);
    card.appendChild(pairGrid);
    card.appendChild(reasonsBox);

    const footer = document.createElement("div");
    footer.className = "match-card-footer";

    if (match.foundItem && match.foundItem.status === "Recovered") {
      const recoveredBadge = document.createElement("span");
      recoveredBadge.className = "badge badge--recovered";
      recoveredBadge.textContent = "Item Recovered";
      footer.appendChild(recoveredBadge);
    } else if (match.foundItem) {
      const helperNote = document.createElement("span");
      helperNote.className = "field-hint";
      helperNote.textContent = "Think this is yours? Verify private details to claim.";

      const claimBtn = document.createElement("button");
      claimBtn.type = "button";
      claimBtn.className = "btn btn-accent";
      claimBtn.textContent = "Claim This Item";
      claimBtn.addEventListener("click", () => {
        window.dispatchEvent(
          new CustomEvent("findit:open-claim", {
            detail: {
              foundItemId: match.foundItem.id,
              lostItemId: match.lostItem ? match.lostItem.id : null,
              itemName: match.foundItem.itemName,
              triggerEl: claimBtn
            }
          })
        );
      });

      footer.appendChild(helperNote);
      footer.appendChild(claimBtn);
    }

    card.appendChild(footer);
    return card;
  }

  async function loadMatches() {
    showLoading();
    try {
      const data = await window.FindItApi.apiRequest("/api/matches");

      setEngineBadge(data);
      if (data.notice) {
        noticeEl.textContent = data.notice;
        noticeEl.hidden = false;
      }

      loadingPanel.hidden = true;
      errorPanel.hidden = true;

      const matches = Array.isArray(data.matches) ? data.matches : [];
      if (matches.length === 0) {
        matchesList.hidden = true;
        emptyPanel.hidden = false;
        if (data.totalLost === 0 || data.totalFound === 0) {
          emptyMsgEl.textContent =
            "At least one Lost report and one Found report are needed before matches can be compared.";
        } else {
          emptyMsgEl.textContent =
            "No Lost and Found pairs scored high enough to suggest a match yet.";
        }
        return;
      }

      emptyPanel.hidden = true;
      matchesList.hidden = false;
      matchesList.innerHTML = "";

      const fragment = document.createDocumentFragment();
      matches.forEach((match) => {
        fragment.appendChild(renderMatchCard(match));
      });
      matchesList.appendChild(fragment);
    } catch (err) {
      showError(err.message);
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.textContent = "Find Possible Matches";
    }
  }

  refreshBtn.addEventListener("click", loadMatches);
  retryBtn.addEventListener("click", loadMatches);
  window.addEventListener("findit:refresh", loadMatches);

  loadMatches();
})();
