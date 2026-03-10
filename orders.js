// ============================================================
// JËLËL - Orders Routes
// ============================================================

export async function orderRoutes(fastify) {
  // ── GET /orders ──────────────────────────────────────────
  fastify.get('/', { onRequest: [fastify.authenticate] }, async (request) => {
    const { sellerId } = request.user
    const { page = 1, limit = 20, status, session } = request.query

    let query = `
      SELECT o.*, 
        json_agg(json_build_object(
          'id', oi.id,
          'product_name', oi.product_name,
          'product_image', oi.product_image,
          'unit_price', oi.unit_price,
          'quantity', oi.quantity
        )) AS items,
        c.display_name AS customer_name,
        c.tiktok_username
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      LEFT JOIN customers c ON c.id = o.customer_id
      WHERE o.seller_id = $1
    `
    const params = [sellerId]
    if (status) query += ` AND o.status = $${params.push(status)}`
    if (session) query += ` AND o.live_session_id = $${params.push(session)}`

    query += ` GROUP BY o.id, c.display_name, c.tiktok_username`
    query += ` ORDER BY o.created_at DESC`
    query += ` LIMIT $${params.push(+limit)} OFFSET $${params.push((+page - 1) * +limit)}`

    const { rows } = await fastify.pg.query(query, params)
    return { data: rows, page: +page, limit: +limit }
  })

  // ── GET /orders/:id ──────────────────────────────────────
  fastify.get('/:id', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const { rows } = await fastify.pg.query(
      `SELECT o.*,
        json_agg(json_build_object(
          'id', oi.id, 'product_id', oi.product_id,
          'product_name', oi.product_name, 'unit_price', oi.unit_price,
          'quantity', oi.quantity, 'subtotal', oi.subtotal,
          'product_image', oi.product_image
        )) AS items,
        p.status AS payment_status, p.provider AS payment_provider
       FROM orders o
       LEFT JOIN order_items oi ON oi.order_id = o.id
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE o.id = $1 AND o.seller_id = $2
       GROUP BY o.id, p.status, p.provider`,
      [request.params.id, request.user.sellerId]
    )
    if (!rows[0]) return reply.status(404).send({ error: 'Commande non trouvée.' })
    return rows[0]
  })

  // ── PATCH /orders/:id/status ─────────────────────────────
  fastify.patch('/:id/status', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const { status, notes } = request.body
    const allowed = ['confirmed', 'processing', 'shipped', 'delivered', 'cancelled']
    if (!allowed.includes(status))
      return reply.status(400).send({ error: `Statut invalide. Valeurs: ${allowed.join(', ')}` })

    const { rows } = await fastify.pg.query(
      `UPDATE orders SET status = $1, notes = COALESCE($2, notes)
       WHERE id = $3 AND seller_id = $4 RETURNING *`,
      [status, notes, request.params.id, request.user.sellerId]
    )
    if (!rows[0]) return reply.status(404).send({ error: 'Commande non trouvée.' })

    // Notify via WebSocket
    fastify.wsManager?.emit(request.user.sellerId, {
      type: 'order_status_updated',
      data: { orderId: rows[0].id, status, orderNumber: rows[0].order_number },
    })

    return rows[0]
  })
}
