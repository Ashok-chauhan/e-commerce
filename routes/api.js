const express = require("express");
const rateLimit = require("express-rate-limit");
const router = express.Router();
const apiController = require("../controllers/apiController");
const { authRequired } = require("../middlewares/apiAuth");

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
});
const resendLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 5 });

// ---------- Public ----------
router.get("/", apiController.homePage);
router.get("/product/:slug", apiController.productDetails);
router.get("/category/:id", apiController.productsByCategory);

// ---------- Auth ----------
router.post("/register", authLimiter, apiController.registerUser);
router.post("/login", authLimiter, apiController.loginUser);
router.post(
  "/resend-verification",
  resendLimiter,
  apiController.resendVerification,
); // extra
router.post("/logout", apiController.logoutUser);

// ---------- Logged-in (Authorization: Bearer <token>) ----------
router.get("/orders", authRequired, apiController.viewOrders);

router.get("/cart", authRequired, apiController.viewCart);
router.post("/cart/add", authRequired, apiController.addToCart);
router.post("/cart/plus", authRequired, apiController.plus);
router.post("/cart/minus", authRequired, apiController.minus);
router.delete("/cart/:id", authRequired, apiController.deleteCart);

router.get("/address/:uid", authRequired, apiController.addressEdit);
router.get("/address", authRequired, apiController.addressEdit);
router.post("/address", authRequired, apiController.addressSave);

router.post("/checkout", authRequired, apiController.checkout); // extra: creates Razorpay order
router.post("/paymentsuccess", authRequired, apiController.paymentSuccess); // verifies payment

module.exports = router;
