// ============================================================
// JËLËL - Payment Service
// Wave Senegal, Orange Money, Free Money
// ============================================================

import crypto from 'crypto'
import axios from 'axios'
import { env } from '../config/env.js'
import { InventoryService } from './inventory.js'

export class PaymentService {
  constructor({ db, redis, logger }) {
    this.db = db
    this.redis = redis
    this.log = logger
    this.inventory = new InventoryService({ redis, db })
  }

  // ── Initiate payment (any provider) ─────────────────────
  async initiatePayment({ orderId, provider, customerPhone }) {
    const { rows } = await this.db.query(
      `SELECT o.*, oi.product_id, oi.quantity
       FROM orders o JOIN order_items oi ON oi.order_id = o.id
       WHERE o.id = $1`,
      [orderId]
    )
    const order = rows[0]
    if (!order) throw new Error('Commande introuvable')
    if (order.status !== 'pending_payment')
      throw new Error('Cette commande n\'est plus en attente de paiement.')

    let checkoutData
    switch (provider) {
      case 'wave':         checkoutData = await this.initiateWave(order, customerPhone); break
      case 'orange_money': checkoutData = await this.initiateOrangeMoney(order, customerPhone); break
      case 'free_money':   checkoutData = await this.initiateFree(order, customerPhone); break
      default: throw new Error('Fournisseur de paiement inconnu')
    }

    // Save payment record
    await this.db.query(
      `INSERT INTO payments (order_id, provider, amount, currency, provider_checkout_id, provider_phone)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [orderId, provider, order.total, order.currency, checkoutData.checkoutId, customerPhone]
    )

    await this.db.query(
      `UPDATE orders SET status = 'payment_initiated' WHERE id = $1`, [orderId]
    )

    return checkoutData
  }

  // ── Wave Senegal ─────────────────────────────────────────
  async initiateWave(order, phone) {
    const payload = {
      currency: 'XOF',
      amount: String(Math.round(order.total)),
      error_url: `https://pay.jelel.sn/order/${order.payment_link_token}?error=1`,
      success_url: `https://pay.jelel.sn/order/${order.payment_link_token}?success=1`,
      checkout_status_url: `${env.API_URL}/v1/payments/webhook/wave`,
      restrict_payer_mobile: phone,
      client_reference: order.id,
    }

    const response = await axios.post('https://api.wave.com/v1/checkout/sessions', payload, {
      headers: { Authorization: `Bearer ${env.WAVE_API_KEY}`, 'Content-Type': 'application/json' },
    })

    return {
      provider: 'wave',
      checkoutId: response.data.id,
      checkoutUrl: response.data.wave_launch_url,
      deeplink: `wave://send?checkout_id=${response.data.id}`,
    }
  }

  // ── Orange Money ─────────────────────────────────────────
  async initiateOrangeMoney(order, phone) {
    const timestamp = Date.now()
    const notifToken = crypto.randomBytes(32).toString('hex')

    const payload = {
      merchant_key: env.ORANGE_MERCHANT_KEY,
      currency: 'OAF',
      order_id: order.id,
      amount: Math.round(order.total),
      return_url: `https://pay.jelel.sn/order/${order.payment_link_token}?success=1`,
      cancel_url: `https://pay.jelel.sn/order/${order.payment_link_token}?cancelled=1`,
      notif_token: notifToken,
      lang: 'fr',
    }

    const response = await axios.post(
      `${env.ORANGE_API_URL}/webpayment`,
      payload,
      { headers: { Authorization: `Bearer ${env.ORANGE_API_KEY}` } }
    )

    return {
      provider: 'orange_money',
      checkoutId: response.data.pay_token,
      checkoutUrl: response.data.payment_url,
    }
  }

  // ── Free Money ───────────────────────────────────────────
  async initiateFree(order, phone) {
    const payload = {
      idClient: env.FREE_CLIENT_ID,
      idTransaction: order.id,
      montant: Math.round(order.total),
      devise: 'XOF',
      numeroClient: phone,
      description: `Commande JËLËL ${order.order_number}`,
      callback: `${env.API_URL}/v1/payments/webhook/free`,
    }

    const response = await axios.post(
      `${env.FREE_API_URL}/payment/init`,
      payload,
      { headers: { 'X-Api-Key': env.FREE_API_KEY } }
    )

    return {
      provider: 'free_money',
      checkoutId: response.data.transactionId,
      checkoutUrl: response.data.paymentUrl,
    }
  }

  // ── Handle Wave webhook ──────────────────────────────────
  async handleWaveWebhook({ signature, payload, rawBody }) {
    // Verify HMAC signature
    const expected = crypto
      .createHmac('sha256', env.WAVE_WEBHOOK_SECRET)
      .update(rawBody)
      .digest('hex')

    if (signature !== `sha256=${expected}`)
      throw new Error('Signature webhook Wave invalide')

    if (payload.checkout_status !== 'complete') return { processed: false }

    await this.confirmPayment({
      orderId: payload.client_reference,
      provider: 'wave',
      providerReference: payload.id,
      webhookPayload: payload,
    })

    return { processed: true }
  }

  // ── Handle Orange Money webhook ───────────────────────────
  async handleOrangeWebhook({ payload }) {
    if (payload.status !== 'SUCCESS') return { processed: false }

    await this.confirmPayment({
      orderId: payload.order_id,
      provider: 'orange_money',
      providerReference: payload.txnid,
      webhookPayload: payload,
    })

    return { processed: true }
  }

  // ── Handle Free Money webhook ─────────────────────────────
  async handleFreeWebhook({ payload }) {
    if (payload.statut !== 'SUCCESSFUL') return { processed: false }

    await this.confirmPayment({
      orderId: payload.idTransaction,
      provider: 'free_money',
      providerReference: payload.transactionId,
      webhookPayload: payload,
    })

    return { processed: true }
  }

  // ── Confirm payment (shared logic) ───────────────────────
  async confirmPayment({ orderId, provider, providerReference, webhookPayload }) {
    const client = await this.db.connect()
    try {
      await client.query('BEGIN')

      const { rows } = await client.query(
        `UPDATE payments SET
           status = 'completed',
           provider_reference = $1,
           webhook_payload = $2,
           webhook_received_at = NOW(),
           completed_at = NOW()
         WHERE order_id = $3 AND provider = $4 AND status = 'pending'
         RETURNING *`,
        [providerReference, JSON.stringify(webhookPayload), orderId, provider]
      )
      if (!rows[0]) { await client.query('ROLLBACK'); return }

      await client.query(
        `UPDATE orders SET status = 'paid' WHERE id = $1`, [orderId]
      )

      // Deduct stock for all items in order
      const { rows: items } = await client.query(
        'SELECT product_id, quantity FROM order_items WHERE order_id = $1', [orderId]
      )
      for (const item of items) {
        await this.inventory.updateStock({ productId: item.product_id, quantity: item.quantity })
      }

      await client.query('COMMIT')

      this.log.info({ orderId, provider }, 'Payment confirmed')

      // Notify via events
      this.db.emit?.('payment_confirmed', { orderId })
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  }
}
