//const sanitizeHtml = require("sanitize-html");
const BlogRepository = require("../repositories/blogRepository");

function slugify(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 255)
    .replace(/-+$/g, "");
}

function cleanText(value, maxLength) {
  return String(value || "")
    .trim()
    .slice(0, maxLength);
}

// function sanitizeContent(value) {
//   return sanitizeHtml(String(value || ""), {
//     allowedTags: [
//       "p",
//       "br",
//       "h2",
//       "h3",
//       "h4",
//       "strong",
//       "b",
//       "em",
//       "i",
//       "u",
//       "ul",
//       "ol",
//       "li",
//       "blockquote",
//       "a",
//       "img",
//       "figure",
//       "figcaption",
//       "table",
//       "thead",
//       "tbody",
//       "tr",
//       "th",
//       "td",
//       "hr",
//       "pre",
//       "code",
//     ],
//     allowedAttributes: {
//       a: ["href", "title", "target", "rel"],
//       img: ["src", "alt", "width", "height"],
//       "*": ["class"],
//     },
//     allowedSchemes: ["http", "https", "mailto"],
//     transformTags: {
//       a: sanitizeHtml.simpleTransform("a", {
//         rel: "noopener noreferrer",
//       }),
//     },
//   });
// }

async function generateUniqueSlug(title, requestedSlug, excludeId = null) {
  const baseSlug = slugify(requestedSlug || title);

  if (!baseSlug) {
    throw new Error("Please provide a valid blog title or slug.");
  }

  let slug = baseSlug;
  let counter = 2;

  while (await BlogRepository.slugExists(slug, excludeId)) {
    const suffix = `-${counter++}`;
    slug = `${baseSlug.slice(0, 255 - suffix.length)}${suffix}`;
  }

  return slug;
}

async function prepareBlog(input, existing = null) {
  const title = cleanText(input.title, 255);

  if (!title) {
    throw new Error("Blog title is required.");
  }

  //const content = sanitizeContent(input.content);
  const content = input.content;

  if (!content.trim()) {
    throw new Error("Blog content is required.");
  }

  const categoryValue = String(input.category_id || "").trim();
  let categoryId = null;

  if (categoryValue) {
    if (!/^\d+$/.test(categoryValue)) {
      throw new Error("Invalid blog category.");
    }

    categoryId = Number(categoryValue);

    const categories = await BlogRepository.getCategories();

    if (!categories.some((c) => c.id === categoryId)) {
      throw new Error("Selected category does not exist.");
    }
  }

  const status = input.status === "published" ? "published" : "draft";

  const slug = await generateUniqueSlug(
    title,
    input.slug,
    existing ? existing.id : null,
  );

  // Preserve the original publication date when editing
  // an already-published article.
  let publishedAt = null;

  if (status === "published") {
    publishedAt =
      existing && existing.published_at ? existing.published_at : new Date();
  }

  return {
    category_id: categoryId,
    title,
    slug,
    excerpt: cleanText(input.excerpt, 5000) || null,
    content,
    featured_image: cleanText(input.featured_image, 500) || null,
    image_alt: cleanText(input.image_alt, 255) || null,
    meta_title: cleanText(input.meta_title, 255) || null,
    meta_description: cleanText(input.meta_description, 320) || null,
    author_name: cleanText(input.author_name, 100) || "Swagly",
    status,
    published_at: publishedAt,
  };
}

module.exports = {
  slugify,
  prepareBlog,
};
