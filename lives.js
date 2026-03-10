// ============================================================
// JËLËL - Live Session Routes
// ============================================================

import { TikTokLiveService } from '../services/tiktokLive.js'

let tiktokService

export async function liveRoutes(fastify) {
  // Initialize TikTok service once
  if (!tiktokService) {
    tiktokService = new TikTokLiveService({
      db: fastify.pg,
      redis: fastify.redis,
      logger: fastify.log,
    })

    // Forward events to WebSocket clients
    tiktokService.on('new_order', ({ sellerId, order }) => {
      fastify.wsManager?.emit(sellerId, { type: 'new_order', data: order })
    })
    tiktokService.on('comment', ({ sessionId, comment }) => {
      // Find seller for this session and emit
      fastify.pg.query('SELECT seller_id FROM live_sessions WHERE id = $1', [sessionId])
        .then(({ rows }) => {
          if (rows[0]) fastify.wsManager?.emit(rows[0].seller_id, { type: 'new_comment', data: comment })
        })
    })
    tiktokService.on('stock_alert', ({ sessionId, product }) => {
      fastify.pg.query('SELECT seller_id FROM live_sessions WHERE id = $1', [sessionId])
        .then(({ rows }) => {
          if (rows[0]) fastify.wsManager?.emit(rows[0].seller_id, { type: 'stock_alert', data: product })
        })
    })
  }

  // ── POST /lives/start ────────────────────────────────────
  fastify.post('/start', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const { sellerId } = request.user
    const { platform = 'tiktok', tiktokUsername, title } = request.body

    const { rows: [session] } = await fastify.pg.query(
      `INSERT INTO live_sessions (seller_id, platform, title)
       VALUES ($1, $2, $3) RETURNING *`,
      [sellerId, platform, title]
    )

    // Connect to TikTok live
    if (platform === 'tiktok' && tiktokUsername) {
      const { rows: [seller] } = await fastify.pg.query(
        'SELECT tiktok_handle FROM sellers WHERE id = $1', [sellerId]
      )
      const handle = tiktokUsername || seller.tiktok_handle
      if (handle) {
        tiktokService.connectToLive({
          sessionId: session.id,
          sellerId,
          tiktokUsername: handle,
        }).catch(err => fastify.log.error({ err }, 'Failed to connect to TikTok'))
      }
    }

    reply.status(201).send(session)
  })

  // ── POST /lives/end ──────────────────────────────────────
  fastify.post('/:id/end', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const { id } = request.params

    await tiktokService.disconnectFromLive(id)

    const { rows } = await fastify.pg.query(
      `UPDATE live_sessions
       SET status = 'ended', ended_at = NOW()
       WHERE id = $1 AND seller_id = $2
       RETURNING *`,
      [id, request.user.sellerId]
    )
    if (!rows[0]) return reply.status(404).send({ error: 'Session introuvable.' })
    return rows[0]
  })

  // ── GET /lives/:id/orders ────────────────────────────────
  fastify.get('/:id/orders', { onRequest: [fastify.authenticate] }, async (request, reply) => {
    const { rows } = await fastify.pg.query(
      `SELECT o.*, c.tiktok_username, c.display_name
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.live_session_id = $1 AND o.seller_id = $2
       ORDER BY o.created_at DESC`,
      [request.params.id, request.user.sellerId]
    )
    return rows
  })

  // ── GET /lives (history) ─────────────────────────────────
  fastify.get('/', { onRequest: [fastify.authenticate] }, async (request) => {
    const { rows } = await fastify.pg.query(
      `SELECT * FROM live_sessions WHERE seller_id = $1 ORDER BY started_at DESC LIMIT 50`,
      [request.user.sellerId]
    )
    return rows
  })
}
