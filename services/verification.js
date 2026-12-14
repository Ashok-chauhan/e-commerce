// Shared helpers for email verification + phone normalisation
const crypto = require("crypto");
const nodemailer = require("nodemailer");
const { parsePhoneNumberFromString } = require("libphonenumber-js");
const db = require("../config/db");

const APP_URL = process.env.SITE_URL;
const DEFAULT_COUNTRY = process.env.DEFAULT_COUNTRY || "IN";
const TOKEN_TTL_HOURS = 24;

const mailer = nodemailer.createTransport({
  host: process.env.EMAIL_SERVICE,
  port: Number(process.env.EMAIL_PORT || 465),
  secure: process.env.SMTP_SECURE === "true",
  auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD },
});

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const normEmail = (e) =>
  String(e || "")
    .trim()
    .toLowerCase();
const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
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
    "INSERT INTO email_verifications (user_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))",
    [user.id, sha256(token), TOKEN_TTL_HOURS],
  );
  const link = `${APP_URL}/auth/verify-email?token=${token}`;
  await mailer.sendMail({
    from: process.env.EMAIL_FROM,
    to: user.email,
    subject: "Verify your email address",
    text: `Hi ${user.name || ""},\n\nPlease verify your account (valid ${TOKEN_TTL_HOURS} hours):\n${link}\n\nIf you didn't sign up, ignore this email.`,
    html: `<p>Hi ${user.name || ""},</p><p>Please verify your account (valid ${TOKEN_TTL_HOURS} hours):</p><p><a href="${link}">Verify my email</a></p><p>If you didn't sign up, ignore this email.</p>`,
  });
}

module.exports = {
  sha256,
  normEmail,
  isEmail,
  normPhone,
  sendVerificationEmail,
};
