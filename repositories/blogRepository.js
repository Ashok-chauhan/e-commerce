const { off } = require("pdfkit");
const pool = require("../config/db");
const { parseSitemap } = require("sitemap");

const BlogRepository = {
  async getCategories() {
    const [rows] = await pool.execute(
      `SELECT id, name, slug, description FROM blog_categories ORDER BY name ASC`,
    );
    return rows;
  },

  async getAllAdmin({ search = "", status = "" } = {}) {
    let sql = `
        SELECT
        b.id,
        b.title,
        b.slug,
        b.published_at,
        b.created_at,
        c.name AS category_name
        FROM blogs b
        LEFT JOIN blog_categories c
        ON c.id = b.category_id
        WHERE 1=1
        `;

    const params = [];

    if (search.trim()) {
      sql += ` AND (
            b.title LIKE ? OR b.slug LIKE ?
            )`;
      const keyword = `%${search.trim()}%`;
      params.push(keyword, keyword);
    }

    if (["draft", "published"].includes(status)) {
      sql += ` AND b.status = ?`;
      params.push(status);
    }

    sql += ` ORDER BY b.updated_at DESC, b.id DESC`;

    const [rows] = await pool.execute(sql, params);
    return rows;
  },

  async getPublished({ limit, offset, categorySlug = null }) {
    let sql = `
    SELECT 
    b.id,
    b.title,
    b.slug,
    b.excerpt,
    b.featured_image,
    b.image_alt,
    b.author_name,
    b.published_at,
    c.name AS category_name,
    c.slug AS category_slug
    FROM blogs b
    LEFT JOIN blog_categories c
    ON c.id = b.category_id
    WHERE b.status = 'published'
    AND b.published_at <= NOW()
    `;

    const params = [];

    if (categorySlug) {
      sql += ` AND c.slug = ?`;
      params.push(categorySlug);
    }

    sql += `
    ORDER BY b.published_at DESC, b.id DESC
    LIMIT ? OFFSET ?
    `;

    params.push(String(limit), String(offset));

    const [rows] = await pool.execute(sql, params);
    return rows;
  },

  async countPublished(categorySlug = null) {
    let sql = `
    SELECT COUNT(*) AS total
    FROM blogs b
    LEFT JOIN blog_categories c
    ON c.id = b.category_id
    WHERE b.status = 'published'
    AND b.published_at <= NOW()
    `;

    const params = [];
    if (categorySlug) {
      sql += ` AND c.slug = ?`;
      params.push(categorySlug);
    }

    const [rows] = await pool.execute(sql, params);
    return rows[0].total;
  },

  async findPublishedBySlug(slug) {
    const [rows] = await pool.execute(
      `SELECT 
        b.*,
        c.name AS category_name,
        c.slug AS category_slug
        FROM blogs b
        LEFT JOIN blog_categories c
        ON c.id = b.category_id
        WHERE b.slug = ?
        AND b.status = 'published'
        AND b.published_at <= NOW()
        LIMIT 1`,
      [slug],
    );

    return rows[0] || null;
  },

  async findById(id) {
    const [rows] = await pool.execute(
      `SELECT * FROM blogs WHERE id = ? LIMIT 1`,
      [id],
    );

    return rows[0] || null;
  },

  async slugExists(slug, excludeId = null) {
    let sql = `SELECT id FROM blogs WHERE slug = ?`;
    const params = [slug];

    if (excludeId != null) {
      sql += ` AND id <> ?`;
      params.push(excludeId);
    }

    sql += ` LIMIT 1`;
    const [rows] = await pool.execute(sql, params);
    return rows.length > 0;
  },

  async create(data) {
    const [result] = await pool.execute(
      `
        INSERT INTO blogs(
        category_id,
        title,
        slug,
        excerpt,
        content,
        featured_image,
        image_alt,
        meta_title,
        meta_description,
        author_name,
        status,
        published_at) VALUES (?, ?,?,?,?,?,?,?,?,?,?,?)`,
      [
        data.category_id,
        data.title,
        data.slug,
        data.excerpt,
        data.content,
        data.featured_image,
        data.image_alt,
        data.meta_title,
        data.meta_description,
        data.author_name,
        data.status,
        data.published_at,
      ],
    );

    return result.insertId;
  },

  async update(id, data) {
    const [reslut] = await pool.execute(
      `UPDATE blogs SET
        category_id = ?,
        title = ?,
        slug = ?,
        excerpt = ?,
        content = ?,
        featured_image = ?,
        image_alt = ?,
        meta_title =?,
        meta_description = ?,
        author_name = ?,
        status =?,
        published_at = ?
        WHERE id = ?`,
      [
        data.category_id,
        data.title,
        data.slug,
        data.excerpt,
        data.content,
        data.featured_image,
        data.image_alt,
        data.meta_title,
        data.meta_description,
        data.author_name,
        data.status,
        data.published_at,
        id,
      ],
    );

    return reslut.affectedRows > 0;
  },

  async delete(id) {
    const [result] = await pool.execute(`DELETE FROM blogs WHERE id = ?`, [id]);
    return result.affectedRows > 0;
  },

  async getPublishedForSitemap() {
    const [rows] = await pool.execute(
      `SELECT slug, updatete_at, published_at
        FROM blogs
        WHERE status = 'published'
        AND published_at <= NOW()
        ORDER BY published_at DESC`,
    );
    return rows;
  },

  async findCategoryBySlug(slug) {
    const [rows] = await pool.execute(
      `SELECT id, name, slug, description
         FROM blog_categories
         WHERE slug = ?
         LIMIT 1`,
      [slug],
    );

    return rows[0] || null;
  },
};

module.exports = BlogRepository;
