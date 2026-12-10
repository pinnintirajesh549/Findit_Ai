// Shared mobile navigation menu toggle
(function initNavigation() {
  const toggleBtn = document.querySelector("[data-nav-toggle]");
  const navLinks = document.querySelector("[data-nav-links]");

  if (!toggleBtn || !navLinks) {
    return;
  }

  toggleBtn.addEventListener("click", () => {
    const isOpen = navLinks.classList.toggle("is-open");
    toggleBtn.setAttribute("aria-expanded", String(isOpen));
  });
})();
