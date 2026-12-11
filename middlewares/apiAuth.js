// JWT bearer auth for the mobile app. npm i jsonwebtoken
const jwt = require("jsonwebtoken");

exports.authRequired = (req, res, next) => {
  const [type, token] = (req.headers.authorization || "").split(" ");
  if (type !== "Bearer" || !token) {
    return res
      .status(401)
      .json({
        success: false,
        message: "Authentication required",
        code: "AUTH_REQUIRED",
      });
  }
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
    req.user = { id: payload.sub };
    next();
  } catch (e) {
    return res
      .status(401)
      .json({
        success: false,
        message: "Invalid or expired token",
        code: "TOKEN_INVALID",
      });
  }
};
