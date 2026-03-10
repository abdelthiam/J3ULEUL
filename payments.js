// ============================================================
// JËLËL - Payment Routes
// ============================================================

import { PaymentService } from '../services/payment.js'

export async function paymentRoutes(fastify) {
  let paymentService

  fastify.addHook('onReady', async () => {
    paymentService = new PaymentService({
      db: fastify.pg,
      redis: fastify.redis,
      logger: fastify.log,
    })
  })

  // ── POST /payments/initiate ──────────────────────────────
  fastify.post('/initiate', async (request, reply) => {
    // Public endpoint - uses payment token from order
    const { token, provider, phone } = request.body

    const { rows } = await fastify.pg.query(
      `SELECT id FROM orders WHERE payment_link_token = $1 AND payment_link_expires_at > NOW()`,
      [token]
    )
    if (!rows[0]) return reply.status(404).send({ error: 'Lien de paiement invalide ou expiré.' })

    const result = await paymentService.initiatePayment({
      orderId: rows[0].id,
      provider,
      customerPhone: phone,
    })

    return result
  })

  // ── GET /payments/order/:token ───────────────────────────
  // Public: returns order details for payment page
  fastify.get('/order/:token', async (request, reply) => {
    const { rows } = await fastify.pg.query(
      `SELECT o.id, o.order_number, o.total, o.currency, o.status,
              o.payment_link_expires_at,
              json_agg(json_build_object(
                'name', oi.product_name,
                'image', oi.product_image,
                'price', oi.unit_price,
                'qty', oi.quantity
              )) AS items,
              s.shop_name, s.wave_number, s.orange_number, s.free_number
       FROM orders o
       JOIN order_items oi ON oi.order_id = o.id
       JOIN sellers s ON s.id = o.seller_id
       WHERE o.payment_link_token = $1
       GROUP BY o.id, s.shop_name, s.wave_number, s.orange_number, s.free_number`,
      [request.params.token]
    )
    if (!rows[0]) return reply.status(404).send({ error: 'Commande introuvable.' })
    return rows[0]
  })

  // ── POST /payments/webhook/wave ──────────────────────────
  fastify.post('/webhook/wave', {
    config: { rawBody: true },
  }, async (request, reply) => {
    try {
      await paymentService.handleWaveWebhook({
        signature: request.headers['wave-signature'],
        payload: request.body,
        rawBody: request.rawBody,
      })
      reply.send({ received: true })
    } catch (err) {
      fastify.log.error({ err }, 'Wave webhook error')
      reply.status(400).send({ error: err.message })
    }
  })

  // ── POST /payments/webhook/orange ────────────────────────
  fastify.post('/webhook/orange', async (request, reply) => {
    await paymentService.handleOrangeWebhook({ payload: request.body })
    reply.send({ received: true })
  })

  // ── POST /payments/webhook/free ──────────────────────────
  fastify.post('/webhook/free', async (request, reply) => {
    await paymentService.handleFreeWebhook({ payload: request.body })
    reply.send({ received: true })
  })
}
