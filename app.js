require("dotenv").config();
const express = require("express");
const path = require("path");
const session = require("express-session");
const flash = require("connect-flash");
const morgan = require("morgan");
const logger = require("./config/logger");
const db = require("./config/db");
const app = express();
const PORT = process.env.PORT || 3000;
// Enable trust proxy so Express reads X-Forwarded-Proto
app.set("trust proxy", false); //true (on production)

// blog
const blogRoutes = require("./routes/blogRoutes");
const adminBlogRoutes = require("./routes/adminBlogRoutes");

// Logging
//app.use(morgan("combined", { stream: logger.stream }));

// Static Files
app.use(express.static(path.join(__dirname, "public")));

// View Engine
const { engine } = require("express-handlebars");
app.engine(
  "hbs",
  engine({
    extname: ".hbs",
    helpers: {
      multiply: (a, b) => a * b,
      ifEquals: function (a, b, options) {
        return a === b ? options.fn(this) : options.inverse(this);
      },
      eq: (a, b) => a == b,
      gt: (a, b) => Number(a) > Number(b),
      lt: (a, b) => Number(a) < Number(b),
      add: (a, b) => Number(a) + Number(b),
      subtract: (a, b) => Number(a) - Number(b),
    },
  }),
);

////////////////////////////////////////////////////////

////////////////////////////////////////////////////////
app.set("view engine", "hbs");
app.set("views", "./views");
// helper

// Middlewares
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

app.use(
  session({
    secret: "yourSecretKey",
    resave: false,
    saveUninitialized: true,
  }),
);
app.use(flash());
app.use((req, res, next) => {
  res.locals.success = req.flash("success");
  res.locals.error = req.flash("error");
  res.locals.info = req.flash("info");
  next();
});

// app.use((req, res, next) => {
//   res.locals.cartCount = req.session.cart ? req.session.cart.length : "";
//   next();
// });

app.use(async (req, res, next) => {
  if (req.session.user) {
    const [rows] = await db.query(
      "SELECT SUM(quantity) as total FROM carts WHERE user_id = ?",
      [req.session.user.id],
    );
    res.locals.cartCount = rows[0].total || 0;
  } else {
    res.locals.cartCount = req.session.cart
      ? req.session.cart.reduce((sum, item) => sum + item.quantity, 0)
      : "";
  }
  next();
});

app.use((req, res, next) => {
  res.locals.user = req.session.user;
  next();
});

// Routes
app.use("/", require("./routes/user"));
app.use("/checkout", require("./routes/payment"));
app.use("/admin", require("./routes/admin"));
app.use("/api", require("./routes/api"));

//blogs
app.use("/blogs", blogRoutes);
app.use("/admin/blogs", adminBlogRoutes);

app.get("/blog-sitemap.xml", require("./controllers/blogController").sitemap);
// Error Handling
//#app.use(require("./middlewares/errorHandler"));

app.listen(PORT, () => {
  //logger.info(`Server running on port ${PORT}`);
  console.log(`Server running on port ${PORT}`);
});
