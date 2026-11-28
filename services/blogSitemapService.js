const BlogRepository = require("../repositories/blogRepository");

function escapeXml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function generate() {
  const siteUrl = (process.env.SITE_URL || "https://swagly.in").replace(
    /\/+$/,
    "",
  );

  const blogs = await BlogRepository.getPublishedForSitemap();

  const urls = blogs
    .map((blog) => {
      const lastModified = new Date(blog.updated_at).toISOString();

      return `
        <url>
            <loc>${escapeXml(
              `${siteUrl}/blogs/${encodeURIComponent(blog.slug)}`,
            )}</loc>
            <lastmod>${lastModified}</lastmod>
        </url>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        ${urls}
    </urlset>`;
}

module.exports = { generate };
