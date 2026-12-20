const express = require("express");
const router = express.Router();

const { protect } = require("../middleware/auth");
const itemController = require("../controllers/itemController");

// Verify controller handlers before registering routes
const requiredHandlers = [
  "getAll",
  "getStats",
  "getById",
  "create",
  "bulkCreate",
  "update",
  "delete",
  "updateStock",
];

requiredHandlers.forEach((handler) => {
  if (typeof itemController[handler] !== "function") {
    throw new Error(
      `Item controller error: "${handler}" is not exported as a function`
    );
  }
});

router.get("/", protect, itemController.getAll);
router.get("/stats", protect, itemController.getStats);
router.get("/:id", protect, itemController.getById);

// Bulk route (keep it before any "/:id" write routes)
router.post("/bulk", protect, itemController.bulkCreate);
router.post("/", protect, itemController.create);

router.put("/:id", protect, itemController.update);
router.delete("/:id", protect, itemController.delete);

router.patch("/:id/stock", protect, itemController.updateStock);

module.exports = router;