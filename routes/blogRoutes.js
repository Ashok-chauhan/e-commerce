const express = require("express");
const router = express.Router();

const blogController = require("../controllers/blogController");

router.get("/", blogController.index);
router.get("/category/:slug", blogController.category);
router.get("/:slug", blogController.show);

module.exports = router;
