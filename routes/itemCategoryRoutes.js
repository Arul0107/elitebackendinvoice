
const express = require("express");
const router = express.Router();

const auth = require("../middleware/auth");
const categoryController = require("../controllers/itemCategoryController");

// Authentication middleware
const protect = auth.protect;

if (typeof protect !== "function") {
  throw new Error(
    "Authentication error: protect middleware is not a function. Check ../middleware/auth"
  );
}

// Check controller methods
const requiredHandlers = [
  "getAll",
  "getById",
  "create",
  "update",
  "remove",
];

requiredHandlers.forEach((handler) => {
  if (typeof categoryController[handler] !== "function") {
    throw new Error(
      `ItemCategory controller error: ${handler} is not a function`
    );
  }
});

// All routes require authentication
router.get("/", protect, categoryController.getAll);

router.get("/:id", protect, categoryController.getById);

router.post("/", protect, categoryController.create);

router.put("/:id", protect, categoryController.update);

// IMPORTANT: Your controller uses remove, not delete
router.delete("/:id", protect, categoryController.remove);

module.exports = router;
