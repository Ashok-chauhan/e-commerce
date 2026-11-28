const BlogRepository = require("../repositories/blogRepository");
const blogSitemapService = require("../services/blogSitemapService");

const SITE_URL = (process.env.SITE_URL || "https://swagly.in").replace(
  /\/+$/,
  "",
);

const PAGE_SIZE = 9;

exports.index = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const total = await BlogRepository.countPublished();
    const totalPages = Math.ceil(total / PAGE_SIZE);
    const currentPage = Math.min(page, Math.max(totalPages, 1));

    const [blogs, categories] = await Promise.all([
      BlogRepository.getPublished({
        limit: PAGE_SIZE,
        offset: (currentPage - 1) * PAGE_SIZE,
      }),
      BlogRepository.getCategories(),
    ]);

    res.render("blogs/index", {
      blogs,
      categories,
      currentPage,
      totalPages,
      //pageTitle: "Beauty Blog | Swagly",
      meta: {
        title: "Beauty Blog | Swagly",
        description:
          "Explore beauty tips, lip care guides and makeup advice from Swagly.",
        url: `${SITE_URL}/blogs`,
      },
      // metaDescription:
      //   "Explore beauty tips, lip care guides and makeup advice from Swagly.",
      // canonicalUrl: `${SITE_URL}/blogs`,
    });
  } catch (error) {
    console.error("Public blog listing error:", error);
    res.status(500).send("Unable to load blogs.");
  }
};

exports.category = async (req, res) => {
  try {
    const slug = String(req.params.slug || "");

    const category = await BlogRepository.findCategoryBySlug(slug);

    if (!category) {
      return res.status(404).send("Category not found.");
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const total = await BlogRepository.countPublished(slug);
    const totalPages = Math.ceil(total / PAGE_SIZE);
    const currentPage = Math.min(page, Math.max(totalPages, 1));

    const blogs = await BlogRepository.getPublished({
      limit: PAGE_SIZE,
      offset: (currentPage - 1) * PAGE_SIZE,
      categorySlug: slug,
    });

    return res.render("blogs/index", {
      blogs,
      categories: await BlogRepository.getCategories(),
      currentPage,
      totalPages,
      // pageTitle: `${category.name} | Swagly Blog`,
      // metaDescription:
      //   category.description || `Explore ${category.name} articles on Swagly.`,
      // canonicalUrl: `${SITE_URL}/blogs/category/${encodeURIComponent(category.slug)}`,
      // currentCategory: category,
      meta: {
        title: `${category.name} | Swagly Blog`,
        description:
          category.description ||
          `Explore ${category.name} articles on Swagly.`,
        url: `${SITE_URL}/blogs/category/${encodeURIComponent(category.slug)}`,
      },
    });
  } catch (error) {
    console.error("Blog category error:", error);
    res.status(500).send("Unable to load category.");
  }
};

exports.show = async (req, res) => {
  try {
    const slug = String(req.params.slug || "");
    const blog = await BlogRepository.findPublishedBySlug(slug);

    if (!blog) {
      return res.status(404).render("blogs/not-found", {
        pageTitle: "Article Not Found | Swagly",
      });
    }

    const canonicalUrl = `${SITE_URL}/blogs/${encodeURIComponent(blog.slug)}`;

    return res.render("blogs/show", {
      blog,
      // pageTitle: blog.meta_title || blog.title,
      // metaDescription:
      //   blog.meta_description ||
      //   blog.excerpt ||
      //   `Read ${blog.title} on the Swagly beauty blog.`,
      // canonicalUrl,
      meta: {
        title: `${blog.meta_title || blog.title} | Swagly`,
        description:
          blog.meta_description ||
          blog.excerpt ||
          `Read ${blog.title} on the Swagly beauty blog.`,
        keywords: `${blog.meta_title || blog.slug}, swagly, cosmetics`,
        ogTitle: blog.meta_title?.trim() || blog.slug,
        ogDescription:
          blog.meta_description ||
          blog.excerpt ||
          `Read ${blog.title} on the Swagly beauty blog.`,
        url: canonicalUrl,
        image: `${blog.featured_image}`,
        type: "BlogPosting",
        twitterTitle: blog.meta_title?.trim() || blog.title,
        twitterDescription: blog.description,
      },
      jsonLd: JSON.stringify({
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        headline: blog.title,
        description: blog.meta_description || blog.excerpt || "",
        datePublished: blog.published_at,
        dateModified: blog.updated_at,
        author: {
          "@type": "Organization",
          name: blog.author_name || "Swagly",
        },
        publisher: {
          "@type": "Organization",
          name: "Swagly",
          url: SITE_URL,
        },
        mainEntityOfPage: canonicalUrl,
        ...(blog.featured_image ? { image: [blog.featured_image] } : {}),
      }),
    });
  } catch (error) {
    console.error("Public blog article error:", error);
    res.status(500).send("Unable to load article.");
  }
};

exports.sitemap = async (req, res) => {
  try {
    const xml = await blogSitemapService.generate();

    res.type("application/xml").send(xml);
  } catch (error) {
    console.error("Blog sitemap error:", error);
    res.status(500).send("Unable to generate blog sitemap.");
  }
};
