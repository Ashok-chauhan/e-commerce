const crypto = require("crypto");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const db = require("../config/db");
const logger = require("../config/logger");
const razorpay = require("../config/razorpay");
const {
  normEmail,
  isEmail,
  normPhone,
  sendVerificationEmail,
} = require("../services/verification");

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */
const MAX_QTY = 99;
const ADDRESS_FIELDS = ["address", "locality", "city", "state", "pincode"]; // columns on users
const DUMMY_HASH = bcrypt.hashSync("dummy-password", 12); // keeps login timing similar for unknown users

const baseUrlOf = (req) => `${req.protocol}://${req.get("host")}`;
const imgUrl = (base, p) =>
  p ? `${base}/assets/images${String(p).startsWith("/") ? "" : "/"}${p}` : null;
const fail = (res, status, message, code) =>
  res
    .status(status)
    .json({ success: false, message, ...(code ? { code } : {}) });
const round2 = (n) => Math.round(Number(n) * 100) / 100;
const unitPrice = (row) =>
  round2(
    Number(row.price) -
      (Number(row.price) * Number(row.discount_percent || 0)) / 100,
  );

// Kept exactly as before so existing app screens don't change
function applyDiscount(product) {
  if (product.discount_percent > 0) {
    product.discounted_price =
      product.price - (product.price * product.discount_percent) / 100;
  } else {
    product.discounted_price = product.price;
  }
  return product;
}

const signToken = (user) =>
  jwt.sign({ sub: user.id }, process.env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: process.env.JWT_EXPIRES || "30d",
  });

const publicUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone || null,
  is_verified: !!u.is_verified,
});

const addressOf = (u) =>
  Object.fromEntries(ADDRESS_FIELDS.map((f) => [f, u[f] || ""]));

const FIRST_IMAGE_SQL = `COALESCE((SELECT pi.image_path FROM product_images pi WHERE pi.product_id = p.id LIMIT 1), p.image)`;

async function buildCart(userId, base) {
  const [rows] = await db.query(
    `SELECT c.id AS cart_id, p.id AS product_id, p.name, p.slug, p.price, p.discount_percent,
            ${FIRST_IMAGE_SQL} AS image,
            c.quantity, c.swatch_id, c.swatch_name, c.swatch_picture
     FROM carts c JOIN products p ON c.product_id = p.id
     WHERE c.user_id = ? ORDER BY c.id DESC`,
    [userId],
  );
  const items = rows.map((r) => {
    const unit = unitPrice(r);
    return {
      cart_id: r.cart_id,
      product_id: r.product_id,
      name: r.name,
      slug: r.slug,
      image: imgUrl(base, r.image),
      price: Number(r.price),
      discount_percent: Number(r.discount_percent || 0),
      unit_price: unit,
      quantity: r.quantity,
      line_total: round2(unit * r.quantity),
      swatch: r.swatch_id
        ? {
            id: r.swatch_id,
            name: r.swatch_name,
            picture: imgUrl(base, r.swatch_picture),
          }
        : null,
    };
  });
  return {
    items,
    item_count: items.reduce((s, i) => s + i.quantity, 0),
    total: round2(items.reduce((s, i) => s + i.line_total, 0)),
  };
}

/* ------------------------------------------------------------------ */
/* Catalog (public)                                                    */
/* ------------------------------------------------------------------ */
exports.homePage = async (req, res) => {
  const baseUrl = baseUrlOf(req);
  try {
    const [category] = await db.query("SELECT * FROM categories");
    const [rows] = await db.query(`
      SELECT p.id, p.name, p.slug, p.description, p.price, p.discount_percent,
             c.name AS category,
             (SELECT pi.image_path FROM product_images pi WHERE pi.product_id = p.id LIMIT 1) AS image
      FROM products p
      JOIN categories c ON p.category_id = c.id
      WHERE p.id >= (SELECT FLOOR(RAND() * (SELECT MAX(id) FROM products)))
      LIMIT 6
    `);
    const products = rows.map((p) => {
      const product = applyDiscount(p);
      const desc = product.description || "";
      return {
        ...product,
        image: imgUrl(baseUrl, product.image),
        short_description:
          desc.length > 100 ? desc.slice(0, 100) + "..." : desc,
      };
    });
    const categories = category.map((cat) => ({
      ...cat,
      image: imgUrl(baseUrl, cat.image),
    }));
    res.status(200).json({ categories, products });
  } catch (err) {
    logger.error("Product listing error: " + err.message);
    res.status(500).send({ error: "Error loading products" });
  }
};

exports.productDetails = async (req, res) => {
  const baseUrl = baseUrlOf(req);
  try {
    const { slug } = req.params;
    const [[product]] = await db.query(
      `SELECT p.*, d.sales_package, d.pack_of, d.brand, d.model, d.brand_color, d.care, d.skin_type, d.finish,
              d.duration, d.color, d.features, d.self_life, d.highlight, d.waterproof, d.quantity
       FROM products p LEFT JOIN product_details d ON p.id = d.product_id
       WHERE p.slug = ?`,
      [slug],
    );
    if (!product) return res.status(404).send({ error: "Product not found" });

    applyDiscount(product);
    const [images] = await db.query(
      "SELECT image_path FROM product_images WHERE product_id = ?",
      [product.id],
    );
    const [swatches] = await db.query(
      "SELECT * FROM swatch WHERE product_id = ?",
      [product.id],
    );

    product.images = images.map((img) => ({
      image_path: `${baseUrl}/assets/images/${img.image_path}`,
    }));
    product.swatches = swatches.map((s) => ({
      ...s,
      product_image: `${baseUrl}/assets/images/${s.product_image}`,
      picture: `${baseUrl}/assets/images/${s.picture}`,
    }));
    res.status(200).json(product);
  } catch (err) {
    logger.error("Product detail error: " + err.message);
    res.status(500).send({ error: err.message });
  }
};

exports.productsByCategory = async (req, res) => {
  const baseUrl = baseUrlOf(req);
  try {
    const { id } = req.params;
    let page = parseInt(req.query.page, 10) || 1;
    let limit = parseInt(req.query.limit, 10) || 10;
    if (page < 1) page = 1;
    if (limit < 1) limit = 10;
    if (limit > 100) limit = 100;
    const offset = (page - 1) * limit;

    const [[countResult]] = await db.query(
      "SELECT COUNT(*) AS total FROM products WHERE category_id = ?",
      [id],
    );
    const totalItems = countResult.total;
    const totalPages = Math.ceil(totalItems / limit);

    const [rows] = await db.query(
      `SELECT p.id, p.name, p.slug, p.description, p.price, p.discount_percent,
              c.name AS category,
              (SELECT pi.image_path FROM product_images pi WHERE pi.product_id = p.id LIMIT 1) AS image
       FROM products p JOIN categories c ON p.category_id = c.id
       WHERE c.id = ? ORDER BY p.id DESC LIMIT ? OFFSET ?`,
      [id, limit, offset],
    );
    const products = rows.map((p) => {
      const product = applyDiscount(p);
      const desc = product.description || "";
      return {
        ...product,
        image: imgUrl(baseUrl, product.image),
        short_description:
          desc.length > 100 ? desc.slice(0, 100) + "..." : desc,
      };
    });
    res.status(200).json({
      success: true,
      pagination: {
        currentPage: page,
        perPage: limit,
        totalItems,
        totalPages,
        hasNext: page < totalPages,
        hasPrevious: page > 1,
      },
      data: products,
    });
  } catch (err) {
    logger.error("Product listing error: " + err.message);
    res.status(500).json({ success: false, message: "Error loading products" });
  }
};

/* ------------------------------------------------------------------ */
/* Auth                                                                */
/* ------------------------------------------------------------------ */
exports.registerUser = async (req, res) => {
  try {
    const email = normEmail(req.body.email);
    const { password, name } = req.body;
    const phone = req.body.phone ? normPhone(req.body.phone) : null;

    if (!isEmail(email)) return fail(res, 400, "Invalid email");
    if (!password || String(password).length < 8)
      return fail(res, 400, "Password must be at least 8 characters");
    if (req.body.phone && !phone) return fail(res, 400, "Invalid phone number");

    const [dupe] = await db.query(
      "SELECT id FROM users WHERE email = ? OR (phone IS NOT NULL AND phone = ?) LIMIT 1",
      [email, phone],
    );
    if (dupe.length) return fail(res, 409, "Email or phone already registered");

    const hash = await bcrypt.hash(String(password), 12);
    const [r] = await db.query(
      "INSERT INTO users (name, email, phone, password, is_verified) VALUES (?, ?, ?, ?, 0)",
      [name || null, email, phone, hash],
    );
    try {
      await sendVerificationEmail({ id: r.insertId, email, name });
    } catch (mailErr) {
      logger.error("Verification email failed: " + mailErr.message); // user can use /resend-verification
    }
    res.status(201).json({
      success: true,
      message: "Account created. Check your email to verify your account.",
    });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY")
      return fail(res, 409, "Email or phone already registered");
    logger.error("Register error: " + err.message);
    fail(res, 500, "Something went wrong");
  }
};

exports.resendVerification = async (req, res) => {
  try {
    const email = normEmail(req.body.email);
    const [rows] = await db.query(
      "SELECT id, name, email, is_verified FROM users WHERE email = ? LIMIT 1",
      [email],
    );
    if (rows.length && !rows[0].is_verified)
      await sendVerificationEmail(rows[0]);
  } catch (err) {
    logger.error("Resend verification error: " + err.message);
  }
  res.json({
    success: true,
    message:
      "If that account exists and is unverified, a new email has been sent.",
  });
};

exports.loginUser = async (req, res) => {
  try {
    const identifier = String(
      req.body.identifier || req.body.email || "",
    ).trim();
    const { password } = req.body;
    if (!identifier || !password)
      return fail(res, 400, "Email/phone and password are required");

    let user;
    if (identifier.includes("@")) {
      [[user]] = await db.query("SELECT * FROM users WHERE email = ? LIMIT 1", [
        normEmail(identifier),
      ]);
    } else {
      const phone = normPhone(identifier);
      if (phone)
        [[user]] = await db.query(
          "SELECT * FROM users WHERE phone = ? LIMIT 1",
          [phone],
        );
    }

    const ok = await bcrypt.compare(
      String(password),
      user ? user.password : DUMMY_HASH,
    );
    if (!user || !ok) return fail(res, 401, "Invalid credentials");

    if (!user.is_verified) {
      // email only revealed after a correct password, so the app can offer "resend" for phone logins
      return res.status(403).json({
        success: false,
        message: "Please verify your email first",
        code: "EMAIL_NOT_VERIFIED",
        email: user.email,
      });
    }
    res.json({ success: true, token: signToken(user), user: publicUser(user) });
  } catch (err) {
    logger.error("Login error: " + err.message);
    fail(res, 500, "Something went wrong");
  }
};

// JWTs are stateless: the app logs out by deleting its stored token.
exports.logoutUser = (req, res) =>
  res.json({ success: true, message: "Logged out" });

/* ------------------------------------------------------------------ */
/* Orders                                                              */
/* ------------------------------------------------------------------ */
exports.viewOrders = async (req, res) => {
  try {
    const base = baseUrlOf(req);
    let page = parseInt(req.query.page, 10) || 1;
    let limit = parseInt(req.query.limit, 10) || 10;
    if (page < 1) page = 1;
    if (limit < 1) limit = 10;
    if (limit > 50) limit = 50;
    const offset = (page - 1) * limit;
    const where =
      "user_id = ? AND (payment_status IS NULL OR payment_status <> 'pending')";

    const [[{ total }]] = await db.query(
      `SELECT COUNT(*) AS total FROM orders WHERE ${where}`,
      [req.user.id],
    );
    const [orders] = await db.query(
      `SELECT * FROM orders WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [req.user.id, limit, offset],
    );

    const byOrder = {};
    if (orders.length) {
      const [items] = await db.query(
        `SELECT oi.*, p.name, p.slug, ${FIRST_IMAGE_SQL} AS image
         FROM order_items oi JOIN products p ON oi.product_id = p.id
         WHERE oi.order_id IN (?)`,
        [orders.map((o) => o.id)],
      );
      for (const it of items) {
        (byOrder[it.order_id] ||= []).push({
          ...it,
          image: imgUrl(base, it.image),
        });
      }
    }

    const data = orders.map((o) => {
      let shipping = null;
      try {
        shipping = o.shipping_address ? JSON.parse(o.shipping_address) : null;
      } catch (_) {}
      return { ...o, shipping_address: shipping, items: byOrder[o.id] || [] };
    });
    const totalPages = Math.ceil(total / limit);
    res.json({
      success: true,
      pagination: {
        currentPage: page,
        perPage: limit,
        totalItems: total,
        totalPages,
        hasNext: page < totalPages,
        hasPrevious: page > 1,
      },
      data,
    });
  } catch (err) {
    logger.error("View orders error: " + err.message);
    fail(res, 500, "Error loading orders");
  }
};

/* ------------------------------------------------------------------ */
/* Cart (all cart rows are scoped to the logged-in user)               */
/* ------------------------------------------------------------------ */
exports.viewCart = async (req, res) => {
  try {
    const cart = await buildCart(req.user.id, baseUrlOf(req));
    const [[user]] = await db.query("SELECT * FROM users WHERE id = ?", [
      req.user.id,
    ]);
    res.json({
      success: true,
      ...cart,
      user: publicUser(user),
      address: addressOf(user),
    });
  } catch (err) {
    logger.error("Cart view error: " + err.message);
    fail(res, 500, "Cart error");
  }
};

exports.addToCart = async (req, res) => {
  try {
    const userId = req.user.id;
    const productId = parseInt(req.body.product_id, 10);
    const quantity = parseInt(req.body.quantity ?? 1, 10);
    const swatchId = req.body.swatch_id
      ? parseInt(req.body.swatch_id, 10)
      : null;

    if (!productId) return fail(res, 400, "product_id is required");
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) {
      return fail(res, 400, `quantity must be between 1 and ${MAX_QTY}`);
    }

    const [[product]] = await db.query("SELECT id FROM products WHERE id = ?", [
      productId,
    ]);
    if (!product) return fail(res, 404, "Product not found");

    let swatch = null;
    if (swatchId) {
      [[swatch]] = await db.query(
        "SELECT * FROM swatch WHERE id = ? AND product_id = ?",
        [swatchId, productId],
      );
      if (!swatch) return fail(res, 400, "Invalid shade for this product");
    } else {
      const [[{ n }]] = await db.query(
        "SELECT COUNT(*) AS n FROM swatch WHERE product_id = ?",
        [productId],
      );
      if (n > 0)
        return fail(res, 400, "Please select a shade", "SWATCH_REQUIRED");
    }

    const [existing] = await db.query(
      "SELECT id FROM carts WHERE user_id = ? AND product_id = ? AND swatch_id <=> ? LIMIT 1",
      [userId, productId, swatch ? swatch.id : null],
    );
    if (existing.length) {
      await db.query(
        "UPDATE carts SET quantity = LEAST(quantity + ?, ?) WHERE id = ?",
        [quantity, MAX_QTY, existing[0].id],
      );
    } else {
      await db.query(
        "INSERT INTO carts (user_id, product_id, quantity, swatch_id, swatch_name, swatch_picture) VALUES (?, ?, ?, ?, ?, ?)",
        [
          userId,
          productId,
          quantity,
          swatch ? swatch.id : null,
          swatch ? swatch.name : null,
          swatch ? swatch.picture : null,
        ],
      );
    }
    const cart = await buildCart(userId, baseUrlOf(req));
    res.status(201).json({ success: true, message: "Added to cart", ...cart });
  } catch (err) {
    logger.error("Add to cart error: " + err.message);
    fail(res, 500, "Cart error");
  }
};

async function changeQty(req, res, delta) {
  try {
    const cartId = parseInt(req.body.cart_id ?? req.body.cartid, 10);
    if (!cartId) return fail(res, 400, "cart_id is required");
    const [[row]] = await db.query(
      "SELECT id, quantity FROM carts WHERE id = ? AND user_id = ?",
      [cartId, req.user.id],
    );
    if (!row) return fail(res, 404, "Cart item not found");

    const qty = Math.min(MAX_QTY, Math.max(1, row.quantity + delta)); // minus never goes below 1; use DELETE to remove
    await db.query("UPDATE carts SET quantity = ? WHERE id = ?", [qty, row.id]);
    res.json({
      success: true,
      ...(await buildCart(req.user.id, baseUrlOf(req))),
    });
  } catch (err) {
    logger.error("Cart quantity error: " + err.message);
    fail(res, 500, "Cart error");
  }
}
exports.plus = (req, res) => changeQty(req, res, +1);
exports.minus = (req, res) => changeQty(req, res, -1);

exports.deleteCart = async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return fail(res, 400, "Invalid cart id");
    const [r] = await db.query(
      "DELETE FROM carts WHERE id = ? AND user_id = ?",
      [id, req.user.id],
    );
    if (!r.affectedRows) return fail(res, 404, "Cart item not found");
    res.json({
      success: true,
      message: "Removed from cart",
      ...(await buildCart(req.user.id, baseUrlOf(req))),
    });
  } catch (err) {
    logger.error("Delete cart error: " + err.message);
    fail(res, 500, "Cart error");
  }
};

/* ------------------------------------------------------------------ */
/* Address                                                             */
/* ------------------------------------------------------------------ */
exports.addressEdit = async (req, res) => {
  try {
    if (String(req.params.uid) !== String(req.user.id))
      return fail(res, 403, "Forbidden");
    const [[user]] = await db.query("SELECT * FROM users WHERE id = ?", [
      req.user.id,
    ]);
    if (!user) return fail(res, 404, "User not found");
    res.json({ success: true, address: addressOf(user) });
  } catch (err) {
    logger.error("Address load error: " + err.message);
    fail(res, 500, "Something went wrong");
  }
};

exports.addressSave = async (req, res) => {
  try {
    const clean = {};
    for (const f of ADDRESS_FIELDS) clean[f] = String(req.body[f] ?? "").trim();

    if (!clean.address) return fail(res, 400, "Address line 1 is required");
    if (!clean.city) return fail(res, 400, "City is required");
    if (!clean.state) return fail(res, 400, "State is required");
    if (!/^\d{6}$/.test(clean.pincode))
      return fail(res, 400, "Pincode must be 6 digits");

    await db.query(
      `UPDATE users SET ${ADDRESS_FIELDS.map((f) => `${f} = ?`).join(", ")} WHERE id = ?`,
      [...ADDRESS_FIELDS.map((f) => clean[f]), req.user.id],
    );
    res.json({ success: true, message: "Address saved", address: clean });
  } catch (err) {
    logger.error("Address save error: " + err.message);
    fail(res, 500, "Something went wrong");
  }
};

/* ------------------------------------------------------------------ */
/* Checkout + payment (Razorpay)                                       */
/* ------------------------------------------------------------------ */
// Step 1: app calls this, then opens the Razorpay SDK with the returned values.
exports.checkout = async (req, res) => {
  const conn = await db.getConnection();
  try {
    const userId = req.user.id;
    const [[user]] = await conn.query("SELECT * FROM users WHERE id = ?", [
      userId,
    ]);
    const address = addressOf(user);
    if (
      !address.address ||
      !address.city ||
      !address.state ||
      !address.pincode
    ) {
      return fail(
        res,
        400,
        "Please add a delivery address first",
        "ADDRESS_REQUIRED",
      );
    }

    const cart = await buildCart(userId, baseUrlOf(req)); // prices always recalculated on the server
    if (!cart.items.length)
      return fail(res, 400, "Your cart is empty", "CART_EMPTY");

    const rzpOrder = await razorpay.orders.create({
      amount: Math.round(cart.total * 100), // paise
      currency: "INR",
      receipt: `u${userId}_${Date.now()}`,
    });

    await conn.beginTransaction();
    const [o] = await conn.query(
      "INSERT INTO orders (user_id, total, payment_status, razorpay_order_id, shipping_address) VALUES (?, ?, 'pending', ?, ?)",
      [userId, cart.total, rzpOrder.id, JSON.stringify(address)],
    );
    await conn.query(
      "INSERT INTO order_items (order_id, product_id, quantity, price, swatch_id, swatch_name) VALUES ?",
      [
        cart.items.map((i) => [
          o.insertId,
          i.product_id,
          i.quantity,
          i.unit_price,
          i.swatch ? i.swatch.id : null,
          i.swatch ? i.swatch.name : null,
        ]),
      ],
    );
    await conn.commit();

    res.status(201).json({
      success: true,
      order_id: o.insertId,
      razorpay_order_id: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency,
      key_id: process.env.RAZORPAY_KEY_ID,
      prefill: { name: user.name, email: user.email, contact: user.phone },
    });
  } catch (err) {
    try {
      await conn.rollback();
    } catch (_) {}
    logger.error("Checkout error: " + (err.message || JSON.stringify(err)));
    fail(res, 500, "Could not start payment");
  } finally {
    conn.release();
  }
};

// Step 2: app sends the 3 values Razorpay returns after a successful payment.
exports.paymentSuccess = async (req, res) => {
  const conn = await db.getConnection();
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } =
      req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return fail(res, 400, "Missing payment details");
    }

    const [[order]] = await conn.query(
      "SELECT * FROM orders WHERE razorpay_order_id = ? AND user_id = ?",
      [String(razorpay_order_id), req.user.id],
    );
    if (!order) return fail(res, 404, "Order not found");
    if (order.payment_status === "paid")
      return res.json({
        success: true,
        message: "Payment already confirmed",
        order_id: order.id,
      });
    if (order.payment_status !== "pending")
      return fail(res, 409, "Order is not awaiting payment");

    const expected = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(String(razorpay_signature));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      logger.warn(`Bad payment signature for order ${order.id}`);
      return fail(res, 400, "Payment verification failed", "SIGNATURE_INVALID");
    }

    await conn.beginTransaction();
    await conn.query(
      "UPDATE orders SET payment_status = 'paid', razorpay_payment_id = ? WHERE id = ? AND payment_status = 'pending'",
      [String(razorpay_payment_id), order.id],
    );
    await conn.query(
      "DELETE FROM carts WHERE user_id = ? AND product_id IN (SELECT product_id FROM order_items WHERE order_id = ?)",
      [req.user.id, order.id],
    );
    await conn.commit();

    res.json({
      success: true,
      message: "Payment successful",
      order_id: order.id,
    });
  } catch (err) {
    try {
      await conn.rollback();
    } catch (_) {}
    logger.error("Payment verify error: " + err.message);
    fail(res, 500, "Could not confirm payment");
  } finally {
    conn.release();
  }
};
