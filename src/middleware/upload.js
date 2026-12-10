const multer = require("multer");

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_IMAGE_TYPES = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp"
};

/**
 * Checks the actual file header bytes (magic numbers) so renamed non-image files
 * (e.g., a .txt or .exe renamed to .jpg) are rejected safely.
 */
function detectImageTypeFromBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: "RIFF" .... "WEBP"
  const riff = buffer.subarray(0, 4).toString("ascii");
  const webp = buffer.subarray(8, 12).toString("ascii");
  if (riff === "RIFF" && webp === "WEBP") {
    return "image/webp";
  }

  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 1
  },
  fileFilter(req, file, cb) {
    if (!ALLOWED_IMAGE_TYPES[file.mimetype]) {
      const error = new Error("Only JPEG, PNG, and WebP images are allowed.");
      error.status = 400;
      error.publicMessage = "Only JPEG, PNG, and WebP images are allowed.";
      return cb(error);
    }
    return cb(null, true);
  }
});

/**
 * Middleware wrapper around Multer so file size, type, and magic-byte errors
 * return clean, consistent JSON responses.
 */
function handleImageUpload(req, res, next) {
  const singleUpload = upload.single("image");

  singleUpload(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(400).json({
            error: "Image file is too large. Maximum allowed size is 5 MB.",
            errors: {
              image: "Image file is too large. Maximum allowed size is 5 MB."
            }
          });
        }
        return res.status(400).json({
          error: `Upload error: ${err.message}`,
          errors: { image: err.message }
        });
      }

      return res.status(err.status || 400).json({
        error: err.publicMessage || err.message || "Invalid image upload.",
        errors: { image: err.publicMessage || err.message || "Invalid image upload." }
      });
    }

    // Verify actual image bytes if a file was uploaded
    if (req.file) {
      const detectedMime = detectImageTypeFromBuffer(req.file.buffer);
      if (!detectedMime || !ALLOWED_IMAGE_TYPES[detectedMime]) {
        return res.status(400).json({
          error: "Uploaded file is not a valid JPEG, PNG, or WebP image.",
          errors: {
            image: "Uploaded file is not a valid JPEG, PNG, or WebP image."
          }
        });
      }
      req.file.validatedMime = detectedMime;
      req.file.validatedExt = ALLOWED_IMAGE_TYPES[detectedMime];
    }

    return next();
  });
}

module.exports = {
  MAX_IMAGE_SIZE_BYTES,
  ALLOWED_IMAGE_TYPES,
  detectImageTypeFromBuffer,
  handleImageUpload
};
