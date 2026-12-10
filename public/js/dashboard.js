// Item Dashboard: fetches public items, calculates stats, handles search/filters, and shows public details safely
(function initDashboardPage() {
  const CATEGORY_LABELS = {
    electronics: "Electronics",
    "wallet-keys": "Wallets & Keys",
    bags: "Bags & Backpacks",
    "documents-ids": "Documents & IDs",
    clothing: "Clothing",
    accessories: "Watches, Glasses & Accessories",
    other: "Other"
  };

  const statTotalEl = document.getElementById("stat-total");
  const statLostEl = document.getElementById("stat-lost");
  const statFoundEl = document.getElementById("stat-found");

  const searchInput = document.getElementById("search-input");
  const typeButtons = Array.from(document.querySelectorAll("[data-type-filter]"));
  const categorySelect = document.getElementById("category-filter");
  const resultsCountEl = document.getElementById("results-count");
  const resetFiltersBtn = document.getElementById("reset-filters-btn");

  const loadingPanel = document.getElementById("dashboard-loading");
  const errorPanel = document.getElementById("dashboard-error");
  const errorMessageEl = document.getElementById("dashboard-error-message");
  const retryBtn = document.getElementById("retry-btn");
  const emptyPanel = document.getElementById("dashboard-empty");
  const emptyTitleEl = document.getElementById("empty-title");
  const emptyMessageEl = document.getElementById("empty-message");
  const emptyActionsEl = document.getElementById("empty-actions");
  const itemsGrid = document.getElementById("items-grid");

  // Modal elements
  const modal = document.getElementById("item-modal");
  const modalCloseBtn = document.getElementById("modal-close-btn");
  const modalTitle = document.getElementById("modal-item-title");
  const modalBadges = document.getElementById("modal-badges");
  const modalImage = document.getElementById("modal-image");
  const modalDescription = document.getElementById("modal-description");
  const modalId = document.getElementById("modal-id");
  const modalCategory = document.getElementById("modal-category");
  const modalDate = document.getElementById("modal-date");
  const modalLocation = document.getElementById("modal-location");
  const modalStatus = document.getElementById("modal-status");
  const modalPrivacyNote = document.getElementById("modal-privacy-note");
  const modalClaimBtn = document.getElementById("modal-claim-btn");

  if (!itemsGrid) {
    return;
  }

  let allItems = [];
  let activeType = "all";
  let lastFocusedTrigger = null;
  let activeModalItem = null;

  function formatCategory(category) {
    return CATEGORY_LABELS[category] || category || "Other";
  }

  function isSafeLocalImageUrl(url) {
    return typeof url === "string" && url.startsWith("/uploads/");
  }

  function createBadge(text, className) {
    const span = document.createElement("span");
    span.className = `badge ${className}`;
    span.textContent = text;
    return span;
  }

  function updateStats(items) {
    const total = items.length;
    const lost = items.filter((item) => item.reportType === "lost").length;
    const found = items.filter((item) => item.reportType === "found").length;

    statTotalEl.textContent = String(total);
    statLostEl.textContent = String(lost);
    statFoundEl.textContent = String(found);
  }

  function showLoading() {
    loadingPanel.hidden = false;
    errorPanel.hidden = true;
    emptyPanel.hidden = true;
    itemsGrid.hidden = true;
    resultsCountEl.textContent = "Loading items...";
  }

  function showError(message) {
    loadingPanel.hidden = true;
    errorPanel.hidden = false;
    emptyPanel.hidden = true;
    itemsGrid.hidden = true;
    errorMessageEl.textContent =
      message || "Could not load item reports from the server.";
    resultsCountEl.textContent = "Unable to load items";
  }

  function hasActiveFilters() {
    return (
      searchInput.value.trim().length > 0 ||
      activeType !== "all" ||
      categorySelect.value !== "all"
    );
  }

  function showEmptyState(isFiltered) {
    loadingPanel.hidden = true;
    errorPanel.hidden = true;
    itemsGrid.hidden = true;
    emptyPanel.hidden = false;
    emptyActionsEl.innerHTML = "";

    if (isFiltered) {
      emptyTitleEl.textContent = "No Matching Items Found";
      emptyMessageEl.textContent =
        "Try a different item name, switch between Lost and Found, or clear your filters.";

      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "btn btn-primary";
      clearBtn.textContent = "Clear Search & Filters";
      clearBtn.addEventListener("click", resetFilters);
      emptyActionsEl.appendChild(clearBtn);
    } else {
      emptyTitleEl.textContent = "No Items Reported Yet";
      emptyMessageEl.textContent =
        "Be the first to report a lost or found item so others can discover matches.";

      const lostLink = document.createElement("a");
      lostLink.className = "btn btn-primary";
      lostLink.href = "/report.html?type=lost";
      lostLink.textContent = "Report Lost Item";

      const foundLink = document.createElement("a");
      foundLink.className = "btn btn-accent";
      foundLink.href = "/report.html?type=found";
      foundLink.textContent = "Report Found Item";

      emptyActionsEl.appendChild(lostLink);
      emptyActionsEl.appendChild(foundLink);
    }
  }

  function renderItemCard(item) {
    const card = document.createElement("article");
    card.className = "item-card";

    // Media area
    const media = document.createElement("div");
    media.className = "item-media";

    if (isSafeLocalImageUrl(item.imageUrl)) {
      const img = document.createElement("img");
      img.src = item.imageUrl;
      img.alt = `${item.itemName} (${item.reportType} item)`;
      img.loading = "lazy";
      media.appendChild(img);
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "item-placeholder";

      const icon = document.createElement("span");
      icon.className = "item-placeholder-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = item.reportType === "lost" ? "🔎" : "📦";

      const label = document.createElement("span");
      label.textContent = "No photo uploaded";

      placeholder.appendChild(icon);
      placeholder.appendChild(label);
      media.appendChild(placeholder);
    }

    // Body
    const body = document.createElement("div");
    body.className = "item-body";

    const badges = document.createElement("div");
    badges.className = "item-badges";
    badges.appendChild(
      createBadge(
        item.reportType === "lost" ? "Lost" : "Found",
        item.reportType === "lost" ? "badge--lost" : "badge--found"
      )
    );
    badges.appendChild(createBadge(item.status || "Reported", "badge--status"));

    const title = document.createElement("h2");
    title.className = "item-title";
    title.textContent = item.itemName;

    const categoryBadgeRow = document.createElement("div");
    categoryBadgeRow.appendChild(
      createBadge(formatCategory(item.category), "badge--category")
    );

    const desc = document.createElement("p");
    desc.className = "item-description";
    desc.textContent = item.description;

    const meta = document.createElement("ul");
    meta.className = "item-meta";

    const dateRow = document.createElement("li");
    const dateStrong = document.createElement("strong");
    dateStrong.textContent = "Date";
    const dateVal = document.createElement("span");
    dateVal.textContent = item.date;
    dateRow.appendChild(dateStrong);
    dateRow.appendChild(dateVal);

    const locRow = document.createElement("li");
    const locStrong = document.createElement("strong");
    locStrong.textContent = "Area";
    const locVal = document.createElement("span");
    locVal.textContent = item.approximateLocation;
    locRow.appendChild(locStrong);
    locRow.appendChild(locVal);

    meta.appendChild(dateRow);
    meta.appendChild(locRow);

    const actions = document.createElement("div");
    actions.className = "item-card-actions";
    const detailsBtn = document.createElement("button");
    detailsBtn.type = "button";
    detailsBtn.className = "btn btn-outline btn-block";
    detailsBtn.textContent = "View Details";
    detailsBtn.addEventListener("click", () => openItemDetails(item, detailsBtn));
    actions.appendChild(detailsBtn);

    body.appendChild(badges);
    body.appendChild(title);
    body.appendChild(categoryBadgeRow);
    body.appendChild(desc);
    body.appendChild(meta);
    body.appendChild(actions);

    card.appendChild(media);
    card.appendChild(body);
    return card;
  }

  function applyFiltersAndRender() {
    const query = searchInput.value.trim().toLowerCase();
    const selectedCategory = categorySelect.value;

    const filtered = allItems.filter((item) => {
      if (activeType !== "all" && item.reportType !== activeType) {
        return false;
      }
      if (selectedCategory !== "all" && item.category !== selectedCategory) {
        return false;
      }
      if (query && !item.itemName.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });

    resetFiltersBtn.hidden = !hasActiveFilters();
    resultsCountEl.textContent = `Showing ${filtered.length} of ${allItems.length} item${allItems.length === 1 ? "" : "s"}`;

    if (filtered.length === 0) {
      itemsGrid.innerHTML = "";
      showEmptyState(allItems.length > 0 && hasActiveFilters());
      return;
    }

    loadingPanel.hidden = true;
    errorPanel.hidden = true;
    emptyPanel.hidden = true;
    itemsGrid.hidden = false;
    itemsGrid.innerHTML = "";

    const fragment = document.createDocumentFragment();
    filtered.forEach((item) => {
      fragment.appendChild(renderItemCard(item));
    });
    itemsGrid.appendChild(fragment);
  }

  function resetFilters() {
    searchInput.value = "";
    categorySelect.value = "all";
    activeType = "all";
    typeButtons.forEach((btn) => {
      btn.setAttribute(
        "aria-pressed",
        String(btn.dataset.typeFilter === "all")
      );
    });
    applyFiltersAndRender();
  }

  function populateModal(item) {
    modalBadges.innerHTML = "";
    modalBadges.appendChild(
      createBadge(
        item.reportType === "lost" ? "Lost Item" : "Found Item",
        item.reportType === "lost" ? "badge--lost" : "badge--found"
      )
    );
    modalBadges.appendChild(
      createBadge(item.status || "Reported", "badge--status")
    );

    modalTitle.textContent = item.itemName;
    modalDescription.textContent = item.description;
    modalId.textContent = item.id;
    modalCategory.textContent = formatCategory(item.category);
    modalDate.textContent = item.date;
    modalLocation.textContent = item.approximateLocation;
    modalStatus.textContent = item.status || "Reported";
    modalPrivacyNote.hidden = !item.hasPrivateClues;
    activeModalItem = item;

    if (modalClaimBtn) {
      modalClaimBtn.hidden =
        item.reportType !== "found" || item.status === "Recovered";
    }

    if (isSafeLocalImageUrl(item.imageUrl)) {
      modalImage.src = item.imageUrl;
      modalImage.alt = `${item.itemName} (${item.reportType} item)`;
      modalImage.hidden = false;
    } else {
      modalImage.removeAttribute("src");
      modalImage.alt = "";
      modalImage.hidden = true;
    }
  }

  async function openItemDetails(fallbackItem, triggerEl) {
    lastFocusedTrigger = triggerEl || null;
    populateModal(fallbackItem);
    modal.hidden = false;
    modalCloseBtn.focus();

    // Fetch fresh public item record from GET /api/items/:id
    try {
      const data = await window.FindItApi.apiRequest(
        `/api/items/${encodeURIComponent(fallbackItem.id)}`
      );
      if (data && data.item && !modal.hidden) {
        populateModal(data.item);
      }
    } catch (err) {
      console.warn("Could not refresh single item details:", err.message);
    }
  }

  function closeModal() {
    modal.hidden = true;
    if (lastFocusedTrigger && typeof lastFocusedTrigger.focus === "function") {
      lastFocusedTrigger.focus();
      lastFocusedTrigger = null;
    }
  }

  async function loadDashboard() {
    showLoading();
    try {
      const data = await window.FindItApi.apiRequest("/api/items");
      allItems = Array.isArray(data.items) ? data.items : [];
      updateStats(allItems);
      applyFiltersAndRender();
    } catch (err) {
      updateStats([]);
      showError(err.message);
    }
  }

  // Event listeners
  searchInput.addEventListener("input", applyFiltersAndRender);
  categorySelect.addEventListener("change", applyFiltersAndRender);
  resetFiltersBtn.addEventListener("click", resetFilters);
  retryBtn.addEventListener("click", loadDashboard);

  typeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeType = btn.dataset.typeFilter || "all";
      typeButtons.forEach((other) => {
        other.setAttribute("aria-pressed", String(other === btn));
      });
      applyFiltersAndRender();
    });
  });

  modalCloseBtn.addEventListener("click", closeModal);
  if (modalClaimBtn) {
    modalClaimBtn.addEventListener("click", () => {
      if (!activeModalItem) return;
      const target = activeModalItem;
      closeModal();
      window.dispatchEvent(
        new CustomEvent("findit:open-claim", {
          detail: {
            foundItemId: target.id,
            itemName: target.itemName
          }
        })
      );
    });
  }
  window.addEventListener("findit:refresh", loadDashboard);
  modal.addEventListener("click", (event) => {
    if (event.target === modal) {
      closeModal();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !modal.hidden) {
      closeModal();
    }
  });

  loadDashboard();
})();
