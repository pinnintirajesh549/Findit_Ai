// Handles Report Item form validation, image preview, and submission
(function initReportPage() {
  const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
  const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

  const form = document.getElementById("report-form");
  const alertBox = document.getElementById("form-alert");
  const submitBtn = document.getElementById("submit-btn");
  const successSection = document.getElementById("report-success");
  const reportAnotherBtn = document.getElementById("report-another-btn");

  const typeLostRadio = document.getElementById("type-lost");
  const typeFoundRadio = document.getElementById("type-found");
  const dateInput = document.getElementById("date");
  const imageInput = document.getElementById("image");
  const previewContainer = document.getElementById("image-preview");
  const previewImg = document.getElementById("preview-img");
  const previewName = document.getElementById("preview-name");
  const previewSize = document.getElementById("preview-size");
  const removeImageBtn = document.getElementById("remove-image-btn");

  if (!form) {
    return;
  }

  let currentPreviewUrl = null;

  // Set default date max to today
  const today = new Date().toISOString().split("T")[0];
  dateInput.max = today;
  if (!dateInput.value) {
    dateInput.value = today;
  }

  // Pre-select Lost or Found from URL query parameter (?type=lost or ?type=found)
  const params = new URLSearchParams(window.location.search);
  const queryType = (params.get("type") || "").toLowerCase();
  if (queryType === "found") {
    typeFoundRadio.checked = true;
    const navFound = document.querySelector("[data-nav-found]");
    if (navFound) navFound.setAttribute("aria-current", "page");
  } else {
    typeLostRadio.checked = true;
    const navLost = document.querySelector("[data-nav-lost]");
    if (navLost) navLost.setAttribute("aria-current", "page");
  }

  function clearFieldErrors() {
    alertBox.hidden = true;
    alertBox.textContent = "";

    const errorEls = form.querySelectorAll(".field-error");
    errorEls.forEach((el) => {
      el.textContent = "";
    });

    const invalidControls = form.querySelectorAll('[aria-invalid="true"]');
    invalidControls.forEach((el) => {
      el.removeAttribute("aria-invalid");
    });
  }

  function setFieldError(fieldName, message) {
    const errorEl = document.getElementById(`error-${fieldName}`);
    if (errorEl) {
      errorEl.textContent = message;
    }
    const inputEl = form.elements[fieldName];
    if (inputEl && typeof inputEl.setAttribute === "function") {
      inputEl.setAttribute("aria-invalid", "true");
    }
  }

  function showGlobalError(message) {
    alertBox.textContent = message;
    alertBox.hidden = false;
    alertBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function clearImageSelection() {
    imageInput.value = "";
    if (currentPreviewUrl) {
      URL.revokeObjectURL(currentPreviewUrl);
      currentPreviewUrl = null;
    }
    previewImg.removeAttribute("src");
    previewContainer.hidden = true;
  }

  function validateSelectedImage(file) {
    if (!file) {
      return null;
    }

    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      return "Only JPEG, PNG, and WebP images are allowed.";
    }

    if (file.size > MAX_IMAGE_BYTES) {
      return "Image file is too large. Maximum allowed size is 5 MB.";
    }

    return null;
  }

  imageInput.addEventListener("change", () => {
    const imageErrorEl = document.getElementById("error-image");
    if (imageErrorEl) imageErrorEl.textContent = "";

    const file = imageInput.files && imageInput.files[0];
    if (!file) {
      clearImageSelection();
      return;
    }

    const imageError = validateSelectedImage(file);
    if (imageError) {
      clearImageSelection();
      setFieldError("image", imageError);
      return;
    }

    if (currentPreviewUrl) {
      URL.revokeObjectURL(currentPreviewUrl);
    }

    currentPreviewUrl = URL.createObjectURL(file);
    previewImg.src = currentPreviewUrl;
    previewName.textContent = file.name;
    previewSize.textContent = `${file.type.replace("image/", "").toUpperCase()} • ${formatBytes(file.size)}`;
    previewContainer.hidden = false;
  });

  removeImageBtn.addEventListener("click", () => {
    clearImageSelection();
    const imageErrorEl = document.getElementById("error-image");
    if (imageErrorEl) imageErrorEl.textContent = "";
  });

  function validateClientSide() {
    const errors = {};
    const reportType = form.elements.reportType.value;
    const itemName = form.elements.itemName.value.trim();
    const category = form.elements.category.value.trim();
    const date = form.elements.date.value.trim();
    const approximateLocation = form.elements.approximateLocation.value.trim();
    const description = form.elements.description.value.trim();
    const file = imageInput.files && imageInput.files[0];

    if (reportType !== "lost" && reportType !== "found") {
      errors.reportType = "Please choose whether the item is lost or found.";
    }
    if (itemName.length < 2 || itemName.length > 100) {
      errors.itemName = "Item name must be between 2 and 100 characters.";
    }
    if (!category) {
      errors.category = "Please select an item category.";
    }
    if (!date) {
      errors.date = "Please choose the date.";
    } else if (date > today) {
      errors.date = "Date cannot be in the future.";
    }
    if (approximateLocation.length < 3 || approximateLocation.length > 150) {
      errors.approximateLocation =
        "Approximate location must be between 3 and 150 characters.";
    }
    if (description.length < 10 || description.length > 1000) {
      errors.description = "Description must be between 10 and 1000 characters.";
    }

    const imageError = validateSelectedImage(file);
    if (imageError) {
      errors.image = imageError;
    }

    return errors;
  }

  function showSummary(item) {
    document.getElementById("summary-id").textContent = item.id;
    document.getElementById("summary-type").textContent =
      item.reportType === "lost" ? "Lost Item" : "Found Item";
    document.getElementById("summary-name").textContent = item.itemName;
    document.getElementById("summary-category").textContent = item.category;
    document.getElementById("summary-date").textContent = item.date;
    document.getElementById("summary-location").textContent =
      item.approximateLocation;
    document.getElementById("summary-status").textContent = item.status;
    document.getElementById("summary-private").textContent = item.hasPrivateClues
      ? "Yes (hidden from public view)"
      : "None provided";

    const summaryImg = document.getElementById("summary-image");
    if (item.imageUrl) {
      summaryImg.src = item.imageUrl;
      summaryImg.hidden = false;
    } else {
      summaryImg.removeAttribute("src");
      summaryImg.hidden = true;
    }

    form.hidden = true;
    successSection.hidden = false;
    successSection.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearFieldErrors();

    const clientErrors = validateClientSide();
    if (Object.keys(clientErrors).length > 0) {
      Object.entries(clientErrors).forEach(([field, msg]) => {
        setFieldError(field, msg);
      });
      showGlobalError("Please fix the highlighted fields before submitting.");
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Submitting report...";

    try {
      const formData = new FormData(form);
      const result = await window.FindItApi.apiRequest("/api/items", {
        method: "POST",
        body: formData
      });

      showSummary(result.item);
    } catch (error) {
      if (error.errors && Object.keys(error.errors).length > 0) {
        Object.entries(error.errors).forEach(([field, msg]) => {
          setFieldError(field, msg);
        });
      }
      showGlobalError(error.message || "Could not submit your item report.");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Submit Item Report";
    }
  });

  reportAnotherBtn.addEventListener("click", () => {
    form.reset();
    dateInput.value = today;
    clearImageSelection();
    clearFieldErrors();
    successSection.hidden = true;
    form.hidden = false;
  });
})();
