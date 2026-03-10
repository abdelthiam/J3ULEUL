// ============================================================
// JËLËL - Products Routes
// GET/POST/PUT/DELETE /v1/products
// ============================================================

import { uploadToS3 } from '../services/storage.js'

export async function productRoutes(fastify) {
  // ── GET /products ────────────────────────────────────────
  fastify.get('/', { onRequest: [fastify.authenticate] }, async (request) => {
    const { sellerId } = request.user
    const { page = 1, limit = 20, search, active } = request.query

    let query = `SELECT * FROM products WHERE seller_id = $1`
    const params = [sellerId]

    if (search) { query += ` AND name ILIKE $${params.push('%' + search + '%')}`}
    if (active !== undefined) { query += ` AND is_active = $${params.push(active === 'true')}`}

    query += ` ORDER BY created_at DESC LIMIT $${params.push(+limit)} OFFSET $${params.push((+page - 1) * +limit)}`

    const { rows } = await fastify.pg.query(query, params)
    const { rows: [count] } = await fastify.pg.query(
      'SELECT COUNT(*) FROM products WHERE seller_id = $1', [sellerId]
    )

    return { data: rows, total: +count.count, page: +page, limit: +limit }
  })

  // ── POST /products ───────────────────────────────────────
  fastify.post('/', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const { sellerId } = request.user
    const { name, description, price, stock, keywords = [], sku } = request.body

    const slug = name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')

    const { rows: [product] } = await fastify.pg.query(
      `INSERT INTO products (seller_id, name, slug, description, price, stock, keywords, sku)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [sellerId, name, slug, description, price, stock, keywords, sku]
    )

    reply.status(201).send(product)
  })

  // ── GET /products/:id ────────────────────────────────────
  fastify.get('/:id', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const { rows } = await fastify.pg.query(
      'SELECT * FROM products WHERE id = $1 AND seller_id = $2',
      [request.params.id, request.user.sellerId]
    )
    if (!rows[0]) return reply.status(404).send({ error: 'Produit non trouvé.' })
    return rows[0]
  })

  // ── PUT /products/:id ────────────────────────────────────
  fastify.put('/:id', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const { name, description, price, stock, keywords, is_active, sku } = request.body
    const { rows } = await fastify.pg.query(
      `UPDATE products SET
        name = COALESCE($1, name),
        description = COALESCE($2, description),
        price = COALESCE($3, price),
        stock = COALESCE($4, stock),
        keywords = COALESCE($5, keywords),
        is_active = COALESCE($6, is_active),
        sku = COALESCE($7, sku)
       WHERE id = $8 AND seller_id = $9 RETURNING *`,
      [name, description, price, stock, keywords, is_active, sku, request.params.id, request.user.sellerId]
    )
    if (!rows[0]) return reply.status(404).send({ error: 'Produit non trouvé.' })
    return rows[0]
  })

  // ── DELETE /products/:id ─────────────────────────────────
  fastify.delete('/:id', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const { rowCount } = await fastify.pg.query(
      'DELETE FROM products WHERE id = $1 AND seller_id = $2',
      [request.params.id, request.user.sellerId]
    )
    if (!rowCount) return reply.status(404).send({ error: 'Produit non trouvé.' })
    reply.status(204).send()
  })

  // ── POST /products/:id/image ─────────────────────────────
  fastify.post('/:id/image', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const data = await request.file()
    if (!data) return reply.status(400).send({ error: 'Aucun fichier.' })

    const imageUrl = await uploadToS3({
      buffer: await data.toBuffer(),
      mimetype: data.mimetype,
      key: `products/${request.user.sellerId}/${request.params.id}/${Date.now()}`,
    })

    const { rows } = await fastify.pg.query(
      `UPDATE products SET images = images || $1::jsonb WHERE id = $2 AND seller_id = $3 RETURNING images`,
      [JSON.stringify([imageUrl]), request.params.id, request.user.sellerId]
    )

    return { images: rows[0]?.images ?? [] }
  })
}
