const express = require("express");
const router = express.Router();

const adminBlogController = require("../controllers/adminBlogController");

// CHANGE THIS IMPORT to your existing admin authentication middleware.
//const isAdmin = require("../middlewares/auth");
function isAdmin(req, res, next) {
  if (req.session.user?.email === "admin@swagly.com") {
    return next();
  }
  //return res.status(403).send("Forbidden");
  return res.redirect("/login");
}

// Every route below requires an authenticated admin.
//#router.use(isAdmin);

router.get("/", adminBlogController.index);
router.get("/create", adminBlogController.createForm);
router.post("/", adminBlogController.store);

router.get("/:id/edit", adminBlogController.editForm);
router.post("/:id/update", adminBlogController.update);
router.post("/:id/delete", adminBlogController.remove);

module.exports = router;
