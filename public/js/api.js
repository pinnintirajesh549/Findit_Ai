/**
 * Small reusable helper for calling backend API endpoints.
 * Throws a structured Error containing HTTP status, message, and field-level errors.
 */
async function apiRequest(url, options = {}) {
  const response = await fetch(url, options);
  let payload = null;

  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const error = new Error(
      (payload && payload.error) || `Request failed with status ${response.status}`
    );
    error.status = response.status;
    error.errors = (payload && payload.errors) || {};
    throw error;
  }

  return payload;
}

window.FindItApi = { apiRequest };
