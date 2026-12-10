const ALLOWED_REPORT_TYPES = ["lost", "found"];

const ALLOWED_CATEGORIES = [
  "electronics",
  "wallet-keys",
  "bags",
  "documents-ids",
  "clothing",
  "accessories",
  "other"
];

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function isValidDateString(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));

  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return false;
  }

  // Allow up to tomorrow UTC to avoid false errors from local timezone differences
  const maxAllowed = new Date();
  maxAllowed.setUTCDate(maxAllowed.getUTCDate() + 1);
  return parsed <= maxAllowed;
}

/**
 * Validates and normalizes an item report payload.
 * Separates public fields from private fields so private clues are never leaked.
 */
function validateItemPayload(body = {}) {
  const errors = {};

  const reportType = cleanText(body.reportType).toLowerCase();
  if (!ALLOWED_REPORT_TYPES.includes(reportType)) {
    errors.reportType = "Please choose whether the item is lost or found.";
  }

  const itemName = cleanText(body.itemName);
  if (itemName.length < 2 || itemName.length > 100) {
    errors.itemName = "Item name must be between 2 and 100 characters.";
  }

  const category = cleanText(body.category).toLowerCase();
  if (!ALLOWED_CATEGORIES.includes(category)) {
    errors.category = "Please select a valid item category.";
  }

  const description = cleanText(body.description);
  if (description.length < 10 || description.length > 1000) {
    errors.description = "Description must be between 10 and 1000 characters.";
  }

  const date = cleanText(body.date);
  if (!isValidDateString(date)) {
    errors.date = "Please provide a valid date (YYYY-MM-DD) that is not in the future.";
  }

  const approximateLocation = cleanText(body.approximateLocation);
  if (approximateLocation.length < 3 || approximateLocation.length > 150) {
    errors.approximateLocation =
      "Approximate location must be between 3 and 150 characters.";
  }

  // Optional private fields (strictly separated from public item responses)
  const exactLocation = cleanText(body.exactLocation);
  if (exactLocation.length > 200) {
    errors.exactLocation = "Exact location must be 200 characters or fewer.";
  }

  const privateDetails = cleanText(body.privateDetails);
  if (privateDetails.length > 500) {
    errors.privateDetails = "Private details must be 500 characters or fewer.";
  }

  const reporterName = cleanText(body.reporterName);
  if (reporterName.length > 80) {
    errors.reporterName = "Name must be 80 characters or fewer.";
  }

  const reporterContact = cleanText(body.reporterContact);
  if (reporterContact.length > 120) {
    errors.reporterContact = "Contact details must be 120 characters or fewer.";
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: {},
    data: {
      publicFields: {
        reportType,
        itemName,
        category,
        description,
        date,
        approximateLocation
      },
      privateFields: {
        exactLocation,
        privateDetails,
        reporterName,
        reporterContact
      }
    }
  };
}

module.exports = {
  ALLOWED_CATEGORIES,
  ALLOWED_REPORT_TYPES,
  validateItemPayload
};
