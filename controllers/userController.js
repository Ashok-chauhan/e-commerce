const bcrypt = require("bcrypt");
const crypto = require("crypto");
const db = require("../config/db");
const logger = require("../config/logger");
const rateLimit = require("express-rate-limit");
const { parsePhoneNumberFromString } = require("libphonenumber-js");
const APP_URL = process.env.SITE_URL;
const DEFAULT_COUNTRY = process.env.DEFAULT_COUNTRY || "IN";
const TOKEN_TTL_HOURS = 24;
const emailSerevice = require("../modules/email");

exports.registerPage = (req, res) => {
  res.render("user/register", { layout: "main" });
};

exports.loginPage = (req, res) => {
  res.render("user/login", { layout: "main" });
};
exports.resendForm = (req, res) => {
  res.render("user/resend-verification", { layout: "main" });
};
///////////// BOF clean ups fro registration and mail preparation ///////

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const normEmail = (e) =>
  String(e || "")
    .trim()
    .toLowerCase();
const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

// returns E.164 string or null
function normPhone(raw) {
  const p = parsePhoneNumberFromString(
    String(raw || "").trim(),
    DEFAULT_COUNTRY,
  );
  return p && p.isValid() ? p.number : null;
}

async function sendVerificationEmail(user) {
  const token = crypto.randomBytes(32).toString("hex");
  await db.query(
    "UPDATE email_verifications SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL",
    [user.id],
  );
  await db.query(
    `INSERT INTO email_verifications (user_id, token_hash, expires_at)
     VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))`,
    [user.id, sha256(token), TOKEN_TTL_HOURS],
  );
  const link = `${APP_URL}/auth/verify-email?token=${token}`;
  await emailSerevice.sendEmail({
    to: user.email,
    subject: "Verify your email address",
    text: `Hi ${user.name || ""},\n\nPlease verify your account (link valid for ${TOKEN_TTL_HOURS} hours):\n${link}\n\nIf you didn't sign up, ignore this email.`,
    html: `<p>Hi ${user.name || ""},</p><p>Please verify your account (valid for ${TOKEN_TTL_HOURS} hours):</p>
           <p><a href="${link}">Verify my email</a></p><p>If you didn't sign up, ignore this email.</p>`,
  });
}

///////// EOF USER PHONE EMAIL NORMALIZATIN AND MAIL FOR REGISTRATION //////////

exports.registerUser = async (req, res) => {
  const {
    name,
    // email,
    password,
    mobile,
    pincode,
    locality,
    address,
    city,
    state,
    landmark,
    //phone,
  } = req.body;
  const email = normEmail(req.body.email);
  const phone = req.body.phone ? normPhone(req.body.phone) : null;
  try {
    if (!isEmail(email))
      return res.status(400).json({ error: "Invalid email" });
    if (!password || password.length < 4)
      return res
        .status(400)
        .json({ error: "Password must be at least 8 characters" });
    if (req.body.phone && !phone)
      return res.status(400).json({ error: "Invalid phone number" });

    const [existing] = await db.query(
      "SELECT id FROM users WHERE email = ? OR (phone IS NOT NULL AND phone = ?) LIMIT 1",
      [email, phone],
    );
    if (existing.length) {
      req.flash("error", "Email or phone already registered");
      // if (existing.length)
      //   return res
      //     .status(409)
      //     .json({ error: "Email or phone already registered" });
      return res.redirect("/register");
    }

    const hashed = await bcrypt.hash(password, 10);
    const [r] = await db.query(
      "INSERT INTO users (name, email, password, mobile, pincode, locality, address, city,state, landmark, phone) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      [
        name,
        email,
        hashed,
        mobile,
        pincode,
        locality,
        address,
        city,
        state,
        landmark,
        phone,
      ],
    );
    logger.info(`New user registred: ${email}`);
    await sendVerificationEmail({ id: r.insertId, email, name });
    //# res.status(201).json({ message: 'Account created. Check your email to verify your account.' });
    res.redirect("/login");
  } catch (err) {
    logger.error("Register Error: " + err.message);
    //# res.status(500).json({ error: 'Something went wrong' });
    res.status(500).send("Something went wrong");
  }
};

exports.loginUser = async (req, res) => {
  try {
    const identifier = String(
      req.body.identifier || req.body.email || "",
    ).trim();
    const { password } = req.body;
    if (!identifier || !password)
      return res.status(400).json({ error: "Credentials required" });
    // let user;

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

    req.flash("info", "Invalid credentials!");
    if (!user.id) return res.redirect("/login");

    if (!user.is_verified) {
      req.flash("info", "Please verify your email first");
      //# return res.status(403).json({ error: 'Please verify your email first', code: 'EMAIL_NOT_VERIFIED' });
      return res.redirect("/login");
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.redirect("/login");
    /*
    // prevent session fixation
    req.session.regenerate((err) => {
      if (err) return res.status(500).json({ error: "Something went wrong" });
      // req.session.userId = user.id; // keep whatever key your app already uses
      req.session.user = user;
      // req.session.save(() =>
      //   res.json({
      //     message: "Logged in",
      //     user: { id: user.id, name: user.name, email: user.email },
      //   }),
      // );
      req.session.save();
    });
    */

    // 🔹 Merge session cart into DB
    if (req.session.cart && req.session.cart.length > 0) {
      for (let item of req.session.cart) {
        await db.query(
          "INSERT INTO carts (user_id, product_id, quantity) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE quantity = quantity + VALUES(quantity)",
          [user.id, item.product_id, item.quantity],
        );
      }
      // Clear session cart after merging
      req.session.cart = [];
    }

    req.session.regenerate((err) => {
      if (err) return res.status(500).json({ error: "Something went wrong" });
      // req.session.userId = user.id; // keep whatever key your app already uses
      req.session.user = user;
      // req.session.save(() =>
      //   res.json({
      //     message: "Logged in",
      //     user: { id: user.id, name: user.name, email: user.email },
      //   }),
      // );
      req.session.save();

      logger.info(`User logged in: ${identifier}`);
      if (req.session.user.role == "admin") {
        res.redirect("/admin/dashboard");
      } else {
        res.redirect("/");
      }
    });
  } catch (err) {
    logger.error("Login Error: " + err.message);
    res.status(500).send("Something went wrong");
  }
};

exports.logoutUser = (req, res) => {
  logger.info(`User looged out: ${req.session.user?.email}`);
  req.session.destroy(() => {
    res.redirect("/login");
  });
};

exports.addressEdit = async (req, res) => {
  try {
    const id = req.params.uid;
    const [rows] = await db.query(`SELECT * FROM users WHERE id=?`, [id]);
    res.render("user/addressEdit", { address: rows[0] });
  } catch (err) {
    res.status(500).send("Something went wrong");
  }
};

exports.addressSave = async (req, res) => {
  try {
    const { id, address, locality, landmark, city, pincode, state, phone } =
      req.body;
    await db.query(
      `UPDATE users set address=? , locality=?, landmark=?, city=?, pincode=?, state=?, phone=? WHERE id=?`,
      [address, locality, landmark, city, pincode, state, phone, id],
    );
    //res.send("done.");
    res.render("user/addressEditSuccess");
  } catch (err) {
    res.status(500).send("Something went wrong" + err);
  }
};

exports.paymentSuccess = (req, res) => {
  res.render("user/success");
};

exports.verifyEmail = async (req, res) => {
  const conn = await db.getConnection();
  try {
    const token = String(req.query.token || "");
    if (!/^[a-f0-9]{64}$/.test(token))
      return res.status(400).send("Invalid verification link.");

    await conn.beginTransaction();
    const [rows] = await conn.query(
      `SELECT id, user_id FROM email_verifications
       WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW() FOR UPDATE`,
      [sha256(token)],
    );
    if (!rows.length) {
      await conn.rollback();
      return res
        .status(400)
        .send("This link is invalid or has expired. Please request a new one.");
    }
    await conn.query(
      "UPDATE email_verifications SET used_at = NOW() WHERE id = ?",
      [rows[0].id],
    );
    await conn.query(
      "UPDATE users SET is_verified = 1, verified_at = NOW() WHERE id = ?",
      [rows[0].user_id],
    );
    await conn.commit();

    res.redirect("/login?verified=1"); // change to your login page
  } catch (err) {
    await conn.rollback();
    console.error("verify error", err);
    res.status(500).send("Something went wrong.");
  } finally {
    conn.release();
  }
};

// ---------- RESEND VERIFICATION ----------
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
    console.error("resend error", err);
  }
  // Same response always -> no account enumeration
  /*
  res.json({
    message:
      "If that account exists and is unverified, a new email has been sent.",
  });
*/

  req.flash(
    "info",
    "If that account exists and is unverified, a new emails has been sent.",
  );
  res.redirect("/login");
};
