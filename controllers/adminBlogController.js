const BlogRepository = require("../repositories/blogRepository");
const { prepareBlog } = require("../services/blogService");

exports.index = async (req, res) => {
  try {
    const search = String(req.query.search || "").slice(0, 150);
    const status = String(req.query.status || "");

    const blogs = await BlogRepository.getAllAdmin({
      search,
      status,
    });

    res.render("admin/blogs/index", {
      blogs,
      search,
      status,
      success: req.query.success || "",
    });
  } catch (error) {
    console.error("Admin blog listing error:", error);
    res.status(500).send("Unable to load blogs.");
  }
};

exports.createForm = async (req, res) => {
  try {
    const categories = await BlogRepository.getCategories();

    res.render("admin/blogs/create", {
      categories,
      blog: {
        status: "draft",
        author_name: "Swagly",
      },
      error: null,
    });
  } catch (error) {
    console.error("Blog create form error:", error);
    res.status(500).send("Unable to load the blog form.");
  }
};

exports.store = async (req, res) => {
  let categories = [];

  try {
    categories = await BlogRepository.getCategories();

    const data = await prepareBlog(req.body);

    await BlogRepository.create(data);

    return res.redirect("/admin/blogs?success=created");
  } catch (error) {
    console.error("Create blog error:", error);

    return res.status(400).render("admin/blogs/create", {
      categories,
      blog: req.body,
      error:
        error.code === "ER_DUP_ENTRY"
          ? "A duplicate value already exists."
          : error.message || "Unable to create blog.",
    });
  }
};

exports.editForm = async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).send("Invalid blog ID.");
    }

    const blog = await BlogRepository.findById(id);

    if (!blog) {
      return res.status(404).send("Blog not found.");
    }

    const categories = await BlogRepository.getCategories();

    return res.render("admin/blogs/edit", {
      blog,
      categories,
      error: null,
    });
  } catch (error) {
    console.error("Edit blog form error:", error);
    return res.status(500).send("Unable to load the blog.");
  }
};

exports.update = async (req, res) => {
  const id = Number(req.params.id);
  let blog = null;
  let categories = [];

  try {
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).send("Invalid blog ID.");
    }

    blog = await BlogRepository.findById(id);

    if (!blog) {
      return res.status(404).send("Blog not found.");
    }

    categories = await BlogRepository.getCategories();

    const data = await prepareBlog(req.body, blog);
    await BlogRepository.update(id, data);

    return res.redirect("/admin/blogs?success=updated");
  } catch (error) {
    console.error("Update blog error:", error);

    return res.status(400).render("admin/blogs/edit", {
      blog: { ...(blog || {}), ...req.body, id },
      categories,
      error:
        error.code === "ER_DUP_ENTRY"
          ? "A duplicate value already exists."
          : error.message || "Unable to update blog.",
    });
  }
};

exports.remove = async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).send("Invalid blog ID.");
    }

    const deleted = await BlogRepository.delete(id);

    if (!deleted) {
      return res.status(404).send("Blog not found.");
    }

    return res.redirect("/admin/blogs?success=deleted");
  } catch (error) {
    console.error("Delete blog error:", error);
    return res.status(500).send("Unable to delete blog.");
  }
};
