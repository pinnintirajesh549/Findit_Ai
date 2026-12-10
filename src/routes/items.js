const express = require("express");
const { handleImageUpload } = require("../middleware/upload");
const { validateItemPayload } = require("../middleware/validate");
const { saveUploadedImage } = require("../services/storageService");
const {
  createItem,
  listPublicItems,
  getPublicItemById
} = require("../services/itemService");

/**
 * Creates the /api/items router.
 * Accepts optional `dataDir` so tests can run against an isolated temporary folder.
 */
function createItemsRouter(options = {}) {
  const router = express.Router();

  // GET /api/items — Retrieve all public item reports
  router.get("/", async (req, res, next) => {
    try {
      const items = await listPublicItems(
        {
          type: req.query.type,
          category: req.query.category
        },
        options
      );

      res.status(200).json({
        count: items.length,
        items
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/items/:id — Retrieve a single public item report
  router.get("/:id", async (req, res, next) => {
    try {
      const id = req.params.id;
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(id)) {
        return res.status(400).json({ error: "Invalid item ID format." });
      }

      const item = await getPublicItemById(id, options);
      if (!item) {
        return res.status(404).json({ error: "Item report not found." });
      }
      return res.status(200).json({ item });
    } catch (err) {
      return next(err);
    }
  });

  // POST /api/items — Submit a new Lost or Found item report (with optional image)
  router.post("/", handleImageUpload, async (req, res, next) => {
    try {
      const validation = validateItemPayload(req.body);
      if (!validation.valid) {
        return res.status(400).json({
          error: "Please fix the highlighted form errors.",
          errors: validation.errors
        });
      }

      const imageMeta = req.file
        ? await saveUploadedImage(req.file, options)
        : null;

      const publicItem = await createItem(
        {
          publicFields: validation.data.publicFields,
          privateFields: validation.data.privateFields,
          imageMeta
        },
        options
      );

      return res.status(201).json({
        message: "Item report submitted successfully.",
        item: publicItem
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = { createItemsRouter };
