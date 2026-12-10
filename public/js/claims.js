// Stage 5: Ownership Claims, Verification Questions, Authorized Review & Recovery Workflow
(function initClaimsWorkflow() {
  const STATUS_BADGE_MAP = {
    Pending: "badge--pending",
    "Under Review": "badge--review",
    Approved: "badge--approved",
    Rejected: "badge--rejected"
  };

  // Claims board elements
  const statusFilterSelect = document.getElementById("claims-status-filter");
  const refreshClaimsBtn = document.getElementById("refresh-claims-btn");
  const loadingPanel = document.getElementById("claims-loading");
  const errorPanel = document.getElementById("claims-error");
  const errorMsgEl = document.getElementById("claims-error-message");
  const retryBtn = document.getElementById("claims-retry-btn");
  const emptyPanel = document.getElementById("claims-empty");
  const claimsGrid = document.getElementById("claims-grid");

  // Submit Claim Modal elements
  const claimModal = document.getElementById("claim-modal");
  const claimModalCloseBtn = document.getElementById("claim-modal-close-btn");
  const claimModalTitle = document.getElementById("claim-modal-title");
  const claimModalSubtitle = document.getElementById("claim-modal-subtitle");
  const claimModalAlert = document.getElementById("claim-modal-alert");
  const claimQuestionsLoading = document.getElementById("claim-questions-loading");
  const claimForm = document.getElementById("claim-form");
  const claimQuestionsContainer = document.getElementById("claim-questions-container");
  const claimSubmitBtn = document.getElementById("claim-submit-btn");
  const claimSuccessBox = document.getElementById("claim-success-box");
  const claimSuccessCode = document.getElementById("claim-success-code");
  const claimSuccessDoneBtn = document.getElementById("claim-success-done-btn");

  // Reviewer Modal elements
  const reviewModal = document.getElementById("review-modal");
  const reviewModalCloseBtn = document.getElementById("review-modal-close-btn");
  const reviewModalTitle = document.getElementById("review-modal-title");
  const reviewModalAlert = document.getElementById("review-modal-alert");
  const reviewSuccessAlert = document.getElementById("review-modal-success");
  const reviewAuthForm = document.getElementById("review-auth-form");
  const reviewCodeInput = document.getElementById("review-code-input");
  const reviewLoadBtn = document.getElementById("review-load-btn");
  const reviewPacketBox = document.getElementById("review-packet-box");
  const reviewCluesBox = document.getElementById("review-clues-box");
  const reviewAnswersBox = document.getElementById("review-answers-box");
  const reviewStatusForm = document.getElementById("review-status-form");
  const reviewStatusSelect = document.getElementById("review-status-select");
  const reviewNoteInput = document.getElementById("review-note-input");
  const reviewSaveBtn = document.getElementById("review-save-btn");

  // Confirm Recovery Modal elements
  const recoverModal = document.getElementById("recover-modal");
  const recoverModalCloseBtn = document.getElementById("recover-modal-close-btn");
  const recoverModalTitle = document.getElementById("recover-modal-title");
  const recoverModalAlert = document.getElementById("recover-modal-alert");
  const recoverForm = document.getElementById("recover-form");
  const recoverClaimantCodeInput = document.getElementById("recover-claimant-code");
  const recoverReviewerCodeInput = document.getElementById("recover-reviewer-code");
  const recoverSubmitBtn = document.getElementById("recover-submit-btn");

  if (!claimsGrid || !claimModal || !reviewModal || !recoverModal) {
    return;
  }

  let allClaims = [];
  let activeClaimTarget = { foundItemId: null, lostItemId: null };
  let activeReviewClaimId = null;
  let activeReviewCode = "";
  let activeRecoverClaimId = null;
  let lastTriggerEl = null;

  function showBanner(el, message) {
    el.textContent = message;
    el.hidden = false;
  }

  function hideBanner(el) {
    el.textContent = "";
    el.hidden = true;
  }

  function triggerGlobalRefresh() {
    window.dispatchEvent(new CustomEvent("findit:refresh"));
  }

  function formatDateTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString();
  }

  function createBadge(text, className) {
    const span = document.createElement("span");
    span.className = `badge ${className}`;
    span.textContent = text;
    return span;
  }

  function renderClaimCard(claim) {
    const card = document.createElement("article");
    card.className = "claim-card";

    const top = document.createElement("div");
    top.className = "claim-card-top";
    top.appendChild(
      createBadge(claim.status, STATUS_BADGE_MAP[claim.status] || "badge--status")
    );
    if (claim.recoveryConfirmed) {
      top.appendChild(createBadge("Recovered", "badge--recovered"));
    }

    const title = document.createElement("h3");
    title.textContent = claim.itemName;

    const meta = document.createElement("div");
    meta.className = "claim-meta";

    const claimantLine = document.createElement("span");
    claimantLine.textContent = `Claimant: ${claim.claimantName}`;

    const idLine = document.createElement("span");
    idLine.textContent = `Claim ID: ${claim.id}`;

    const timeLine = document.createElement("span");
    timeLine.textContent = `Submitted: ${formatDateTime(claim.createdAt)}`;

    meta.appendChild(claimantLine);
    meta.appendChild(idLine);
    meta.appendChild(timeLine);

    card.appendChild(top);
    card.appendChild(title);
    card.appendChild(meta);

    if (claim.reviewerNote) {
      const note = document.createElement("div");
      note.className = "claim-note";
      note.textContent = `Reviewer Note: ${claim.reviewerNote}`;
      card.appendChild(note);
    }

    const actions = document.createElement("div");
    actions.className = "claim-actions";

    if (!claim.recoveryConfirmed) {
      const reviewBtn = document.createElement("button");
      reviewBtn.type = "button";
      reviewBtn.className = "btn btn-outline";
      reviewBtn.textContent = "Review Claim (Authorized)";
      reviewBtn.addEventListener("click", () => openReviewModal(claim, reviewBtn));
      actions.appendChild(reviewBtn);
    }

    if (claim.status === "Approved" && !claim.recoveryConfirmed) {
      const recoverBtn = document.createElement("button");
      recoverBtn.type = "button";
      recoverBtn.className = "btn btn-accent";
      recoverBtn.textContent = "Confirm Recovery";
      recoverBtn.addEventListener("click", () =>
        openRecoverModal(claim, recoverBtn)
      );
      actions.appendChild(recoverBtn);
    }

    card.appendChild(actions);
    return card;
  }

  function renderClaims() {
    const filter = statusFilterSelect ? statusFilterSelect.value : "all";
    const visible =
      filter === "all"
        ? allClaims
        : allClaims.filter((claim) => claim.status === filter);

    loadingPanel.hidden = true;
    errorPanel.hidden = true;

    if (visible.length === 0) {
      claimsGrid.hidden = true;
      claimsGrid.innerHTML = "";
      emptyPanel.hidden = false;
      return;
    }

    emptyPanel.hidden = true;
    claimsGrid.hidden = false;
    claimsGrid.innerHTML = "";

    const fragment = document.createDocumentFragment();
    visible.forEach((claim) => {
      fragment.appendChild(renderClaimCard(claim));
    });
    claimsGrid.appendChild(fragment);
  }

  async function loadClaims() {
    loadingPanel.hidden = false;
    errorPanel.hidden = true;
    emptyPanel.hidden = true;
    claimsGrid.hidden = true;

    try {
      const data = await window.FindItApi.apiRequest("/api/claims");
      allClaims = Array.isArray(data.claims) ? data.claims : [];
      renderClaims();
    } catch (err) {
      loadingPanel.hidden = true;
      emptyPanel.hidden = true;
      claimsGrid.hidden = true;
      errorPanel.hidden = false;
      errorMsgEl.textContent = err.message || "Failed to load claims.";
    }
  }

  // --- Submit Ownership Claim Modal ---
  async function openClaimModal({ foundItemId, lostItemId, itemName, triggerEl }) {
    lastTriggerEl = triggerEl || null;
    activeClaimTarget = {
      foundItemId,
      lostItemId: lostItemId || null
    };

    hideBanner(claimModalAlert);
    claimForm.reset();
    claimForm.hidden = true;
    claimSuccessBox.hidden = true;
    claimQuestionsContainer.innerHTML = "";
    claimQuestionsLoading.hidden = false;

    claimModalTitle.textContent = `Claim Item: ${itemName || "Found Item"}`;
    claimModalSubtitle.textContent =
      "Answer private ownership verification questions. Your answers are reviewed only by an authorized human reviewer.";

    claimModal.hidden = false;
    claimModalCloseBtn.focus();

    try {
      const data = await window.FindItApi.apiRequest(
        `/api/claims/questions?foundItemId=${encodeURIComponent(foundItemId)}`
      );

      claimQuestionsLoading.hidden = true;

      if (data.itemStatus === "Recovered") {
        showBanner(
          claimModalAlert,
          "This item has already been marked as Recovered."
        );
        return;
      }

      const questions = Array.isArray(data.questions) ? data.questions : [];
      questions.forEach((q) => {
        const field = document.createElement("div");
        field.className = "form-field";

        const label = document.createElement("label");
        label.setAttribute("for", `claim-q-${q.id}`);
        label.textContent = q.label + (q.required ? " *" : " (Optional)");

        const textarea = document.createElement("textarea");
        textarea.className = "form-control";
        textarea.id = `claim-q-${q.id}`;
        textarea.name = q.id;
        textarea.rows = 3;
        textarea.required = Boolean(q.required);
        textarea.placeholder = "Enter details only the real owner would know...";

        field.appendChild(label);
        field.appendChild(textarea);
        claimQuestionsContainer.appendChild(field);
      });

      claimForm.hidden = false;
    } catch (err) {
      claimQuestionsLoading.hidden = true;
      showBanner(
        claimModalAlert,
        err.message || "Could not load verification questions."
      );
    }
  }

  function closeClaimModal() {
    claimModal.hidden = true;
    if (lastTriggerEl && typeof lastTriggerEl.focus === "function") {
      lastTriggerEl.focus();
      lastTriggerEl = null;
    }
  }

  claimForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    hideBanner(claimModalAlert);

    const claimantName = claimForm.elements.claimantName.value.trim();
    const claimantContact = claimForm.elements.claimantContact.value.trim();

    const answers = {};
    const textareas = claimQuestionsContainer.querySelectorAll("textarea");
    textareas.forEach((ta) => {
      answers[ta.name] = ta.value.trim();
    });

    if (claimantName.length < 2) {
      showBanner(claimModalAlert, "Please enter your name (at least 2 characters).");
      return;
    }
    if (claimantContact.length < 5) {
      showBanner(
        claimModalAlert,
        "Please enter private contact details (email or phone)."
      );
      return;
    }
    if (!answers.identifyingDetails || answers.identifyingDetails.length < 5) {
      showBanner(
        claimModalAlert,
        "Please describe identifying details (at least 5 characters)."
      );
      return;
    }

    claimSubmitBtn.disabled = true;
    claimSubmitBtn.textContent = "Submitting claim...";

    try {
      const result = await window.FindItApi.apiRequest("/api/claims", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          foundItemId: activeClaimTarget.foundItemId,
          lostItemId: activeClaimTarget.lostItemId,
          claimantName,
          claimantContact,
          answers
        })
      });

      claimForm.hidden = true;
      claimSuccessCode.textContent = result.claimantCode;
      claimSuccessBox.hidden = false;
      triggerGlobalRefresh();
    } catch (err) {
      showBanner(claimModalAlert, err.message || "Could not submit claim.");
    } finally {
      claimSubmitBtn.disabled = false;
      claimSubmitBtn.textContent = "Submit Ownership Claim";
    }
  });

  // --- Reviewer Inspection & Approval Modal ---
  function openReviewModal(claim, triggerEl) {
    lastTriggerEl = triggerEl || null;
    activeReviewClaimId = claim.id;
    activeReviewCode = "";

    hideBanner(reviewModalAlert);
    hideBanner(reviewSuccessAlert);
    reviewAuthForm.reset();
    reviewStatusForm.reset();
    reviewPacketBox.hidden = true;
    reviewCluesBox.innerHTML = "";
    reviewAnswersBox.innerHTML = "";
    reviewModalTitle.textContent = `Review Claim: ${claim.itemName}`;
    reviewStatusSelect.value = claim.status;
    reviewNoteInput.value = claim.reviewerNote || "";

    reviewModal.hidden = false;
    reviewCodeInput.focus();
  }

  function closeReviewModal() {
    reviewModal.hidden = true;
    activeReviewClaimId = null;
    activeReviewCode = "";
    if (lastTriggerEl && typeof lastTriggerEl.focus === "function") {
      lastTriggerEl.focus();
      lastTriggerEl = null;
    }
  }

  function appendDetailLine(parent, label, value) {
    const p = document.createElement("p");
    const strong = document.createElement("strong");
    strong.textContent = `${label}: `;
    p.appendChild(strong);
    p.appendChild(document.createTextNode(value || "(Not provided)"));
    parent.appendChild(p);
  }

  reviewAuthForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    hideBanner(reviewModalAlert);
    hideBanner(reviewSuccessAlert);

    const code = reviewCodeInput.value.trim();
    if (!code) {
      showBanner(reviewModalAlert, "Please enter the reviewer authorization code.");
      return;
    }

    reviewLoadBtn.disabled = true;
    reviewLoadBtn.textContent = "Verifying...";

    try {
      const packet = await window.FindItApi.apiRequest(
        `/api/claims/${encodeURIComponent(activeReviewClaimId)}/inspect`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-reviewer-code": code
          },
          body: JSON.stringify({})
        }
      );

      activeReviewCode = code;
      reviewCluesBox.innerHTML = "";
      const cluesHeading = document.createElement("h3");
      cluesHeading.textContent = "Found Item Private Clues (Authorized View)";
      reviewCluesBox.appendChild(cluesHeading);
      appendDetailLine(
        reviewCluesBox,
        "Exact Location",
        packet.foundItemPrivateClues.exactLocation
      );
      appendDetailLine(
        reviewCluesBox,
        "Hidden Details",
        packet.foundItemPrivateClues.privateDetails
      );
      appendDetailLine(
        reviewCluesBox,
        "Finder Name",
        packet.foundItemPrivateClues.finderName
      );
      appendDetailLine(
        reviewCluesBox,
        "Finder Contact",
        packet.foundItemPrivateClues.finderContact
      );

      reviewAnswersBox.innerHTML = "";
      const ansHeading = document.createElement("h3");
      ansHeading.textContent = "Claimant Verification Answers";
      reviewAnswersBox.appendChild(ansHeading);
      appendDetailLine(
        reviewAnswersBox,
        "Identifying Details",
        packet.claim.answers.identifyingDetails
      );
      appendDetailLine(
        reviewAnswersBox,
        "Exact Location Answer",
        packet.claim.answers.exactLocationAnswer
      );
      appendDetailLine(
        reviewAnswersBox,
        "Additional Proof",
        packet.claim.answers.additionalProof
      );
      appendDetailLine(
        reviewAnswersBox,
        "Claimant Contact",
        packet.claim.claimantContact
      );
      if (packet.claim.clueComparison) {
        appendDetailLine(
          reviewAnswersBox,
          "Clue Keyword Hint",
          `${packet.claim.clueComparison.clueComparisonLevel} (${packet.claim.clueComparison.note})`
        );
      }

      reviewStatusSelect.value = packet.claim.status;
      reviewNoteInput.value = packet.claim.reviewerNote || "";
      reviewPacketBox.hidden = false;
    } catch (err) {
      reviewPacketBox.hidden = true;
      showBanner(reviewModalAlert, err.message || "Authorization failed.");
    } finally {
      reviewLoadBtn.disabled = false;
      reviewLoadBtn.textContent = "Load Private Verification Details";
    }
  });

  reviewStatusForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    hideBanner(reviewModalAlert);
    hideBanner(reviewSuccessAlert);

    const code = activeReviewCode || reviewCodeInput.value.trim();
    if (!code) {
      showBanner(reviewModalAlert, "Reviewer authorization code is required.");
      return;
    }

    reviewSaveBtn.disabled = true;
    reviewSaveBtn.textContent = "Updating status...";

    try {
      const result = await window.FindItApi.apiRequest(
        `/api/claims/${encodeURIComponent(activeReviewClaimId)}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "x-reviewer-code": code
          },
          body: JSON.stringify({
            status: reviewStatusSelect.value,
            reviewerNote: reviewNoteInput.value.trim()
          })
        }
      );

      showBanner(reviewSuccessAlert, result.message);
      triggerGlobalRefresh();
    } catch (err) {
      showBanner(reviewModalAlert, err.message || "Could not update claim status.");
    } finally {
      reviewSaveBtn.disabled = false;
      reviewSaveBtn.textContent = "Update Claim Status";
    }
  });

  // --- Confirm Recovery Modal ---
  function openRecoverModal(claim, triggerEl) {
    lastTriggerEl = triggerEl || null;
    activeRecoverClaimId = claim.id;
    hideBanner(recoverModalAlert);
    recoverForm.reset();
    recoverModalTitle.textContent = `Confirm Recovery: ${claim.itemName}`;
    recoverModal.hidden = false;
    recoverClaimantCodeInput.focus();
  }

  function closeRecoverModal() {
    recoverModal.hidden = true;
    activeRecoverClaimId = null;
    if (lastTriggerEl && typeof lastTriggerEl.focus === "function") {
      lastTriggerEl.focus();
      lastTriggerEl = null;
    }
  }

  recoverForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    hideBanner(recoverModalAlert);

    const claimantCode = recoverClaimantCodeInput.value.trim();
    const reviewerCode = recoverReviewerCodeInput.value.trim();

    if (!claimantCode && !reviewerCode) {
      showBanner(
        recoverModalAlert,
        "Enter either the Claimant Confirmation Code or Reviewer Authorization Code."
      );
      return;
    }

    recoverSubmitBtn.disabled = true;
    recoverSubmitBtn.textContent = "Confirming...";

    try {
      await window.FindItApi.apiRequest(
        `/api/claims/${encodeURIComponent(activeRecoverClaimId)}/recover`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(reviewerCode ? { "x-reviewer-code": reviewerCode } : {})
          },
          body: JSON.stringify({ claimantCode })
        }
      );

      closeRecoverModal();
      triggerGlobalRefresh();
    } catch (err) {
      showBanner(recoverModalAlert, err.message || "Could not confirm recovery.");
    } finally {
      recoverSubmitBtn.disabled = false;
      recoverSubmitBtn.textContent = "Confirm Item Recovered";
    }
  });

  // Wire up modal close & global integration events
  claimModalCloseBtn.addEventListener("click", closeClaimModal);
  claimSuccessDoneBtn.addEventListener("click", closeClaimModal);
  reviewModalCloseBtn.addEventListener("click", closeReviewModal);
  recoverModalCloseBtn.addEventListener("click", closeRecoverModal);

  [
    { el: claimModal, close: closeClaimModal },
    { el: reviewModal, close: closeReviewModal },
    { el: recoverModal, close: closeRecoverModal }
  ].forEach(({ el, close }) => {
    el.addEventListener("click", (event) => {
      if (event.target === el) close();
    });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!claimModal.hidden) closeClaimModal();
    if (!reviewModal.hidden) closeReviewModal();
    if (!recoverModal.hidden) closeRecoverModal();
  });

  window.addEventListener("findit:open-claim", (event) => {
    const detail = event.detail || {};
    if (detail.foundItemId) {
      openClaimModal(detail);
    }
  });

  window.addEventListener("findit:refresh", loadClaims);

  if (statusFilterSelect) {
    statusFilterSelect.addEventListener("change", renderClaims);
  }
  if (refreshClaimsBtn) {
    refreshClaimsBtn.addEventListener("click", loadClaims);
  }
  if (retryBtn) {
    retryBtn.addEventListener("click", loadClaims);
  }

  loadClaims();
})();
