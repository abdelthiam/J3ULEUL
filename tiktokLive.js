// ============================================================
// JËLËL - TikTok Live Service
// Reads live comments, detects orders, creates them
// ============================================================

import { WebcastPushConnection } from 'tiktok-live-connector'
import { InventoryService } from './inventory.js'
import { PaymentLinkService } from './paymentLink.js'
import EventEmitter from 'eventemitter3'

// Keywords that trigger an order
const ORDER_KEYWORDS = ['jelel', 'jëlël', 'prendre', 'acheter', 'buy', 'je prends', 'je veux']

export class TikTokLiveService extends EventEmitter {
  constructor({ db, redis, logger }) {
    super()
    this.db = db
    this.redis = redis
    this.log = logger
    this.inventory = new InventoryService({ redis, db })
    this.paymentLink = new PaymentLinkService({ db })
    /** @type {Map<string, WebcastPushConnection>} */
    this.connections = new Map()
  }

  // ── Connect to a TikTok live room ────────────────────────
  async connectToLive({ sessionId, sellerId, tiktokUsername }) {
    if (this.connections.has(sessionId)) {
      this.log.warn({ sessionId }, 'Already connected to this session')
      return
    }

    const connection = new WebcastPushConnection(tiktokUsername, {
      processInitialData: false,
      enableExtendedGiftInfo: false,
      enableWebsocketUpgrade: true,
      requestPollingIntervalMs: 2000,
    })

    connection.on('connect', () => {
      this.log.info({ sessionId, tiktokUsername }, 'Connected to TikTok live')
      this.emit('connected', { sessionId })
    })

    connection.on('chat', async (data) => {
      await this.processComment({ sessionId, sellerId, comment: data })
    })

    connection.on('disconnect', () => {
      this.log.info({ sessionId }, 'Disconnected from TikTok live')
      this.connections.delete(sessionId)
      this.emit('disconnected', { sessionId })
    })

    connection.on('error', (err) => {
      this.log.error({ sessionId, err }, 'TikTok connection error')
    })

    await connection.connect()
    this.connections.set(sessionId, connection)
  }

  // ── Disconnect from live ─────────────────────────────────
  async disconnectFromLive(sessionId) {
    const conn = this.connections.get(sessionId)
    if (conn) {
      conn.disconnect()
      this.connections.delete(sessionId)
    }
  }

  // ── Process a single comment ─────────────────────────────
  async processComment({ sessionId, sellerId, comment }) {
    const { uniqueId: tiktokUserId, nickname: username, comment: text } = comment

    // Store comment in DB
    const { rows: [dbComment] } = await this.db.query(
      `INSERT INTO comments (live_session_id, platform_user_id, platform_username, content)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [sessionId, tiktokUserId, username, text]
    )

    // Emit to WebSocket listeners
    this.emit('comment', { sessionId, comment: { id: dbComment.id, username, text } })

    // Try to parse as an order
    const parsed = this.parseComment(text)
    if (!parsed) return

    // Find matching product for this seller
    const product = await this.findProduct(sellerId, parsed.keyword)
    if (!product) return

    // Create the order
    await this.createOrder({ sessionId, sellerId, tiktokUserId, username, product, commentId: dbComment.id })
  }

  // ── Parse comment for order intent ──────────────────────
  parseComment(text) {
    if (!text) return null
    const normalized = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

    // Check for order keyword
    const hasKeyword = ORDER_KEYWORDS.some(kw =>
      normalized.includes(kw.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
    )
    if (!hasKeyword) return null

    // Extract product keyword (word after the order keyword, or any remaining word)
    // e.g. "Jëlël robe1" → keyword = "robe1"
    const words = text.trim().split(/\s+/)
    const keyword = words.find(w =>
      !ORDER_KEYWORDS.some(kw => w.toLowerCase().includes(kw.toLowerCase().replace('ë', 'e')))
    ) ?? null

    return { keyword }
  }

  // ── Find product by keyword ──────────────────────────────
  async findProduct(sellerId, keyword) {
    if (!keyword) return null
    const { rows } = await this.db.query(
      `SELECT * FROM products
       WHERE seller_id = $1
         AND is_active = true
         AND stock > reserved_stock
         AND (
           $2 = ANY(keywords)
           OR slug ILIKE $3
           OR name ILIKE $3
         )
       LIMIT 1`,
      [sellerId, keyword.toLowerCase(), `%${keyword}%`]
    )
    return rows[0] ?? null
  }

  // ── Create order from detected comment ───────────────────
  async createOrder({ sessionId, sellerId, tiktokUserId, username, product, commentId }) {
    // 1. Reserve stock (Redis with 30min TTL)
    const reserved = await this.inventory.reserveProduct({
      productId: product.id,
      quantity: 1,
    })
    if (!reserved) {
      this.emit('stock_alert', { sessionId, product: { id: product.id, name: product.name } })
      this.log.warn({ productId: product.id }, 'Stock reservation failed')
      return null
    }

    // 2. Get or create customer
    const customer = await this.upsertCustomer({ sellerId, tiktokUserId, username })

    // 3. Create order + items in DB
    const client = await this.db.connect()
    try {
      await client.query('BEGIN')

      const { rows: [order] } = await client.query(
        `INSERT INTO orders (seller_id, customer_id, live_session_id, comment_id, subtotal, total, payment_link_token, payment_link_expires_at)
         VALUES ($1, $2, $3, $4, $5, $5, $6, NOW() + INTERVAL '30 minutes') RETURNING *`,
        [sellerId, customer.id, sessionId, commentId, product.price,
          this.paymentLink.generateToken()]
      )

      await client.query(
        `INSERT INTO order_items (order_id, product_id, product_name, product_image, unit_price, quantity, subtotal)
         VALUES ($1, $2, $3, $4, $5, 1, $5)`,
        [order.id, product.id, product.name, product.images[0] ?? null, product.price]
      )

      // Update comment
      await client.query(
        'UPDATE comments SET order_created = true, detected_product_id = $1 WHERE id = $2',
        [product.id, commentId]
      )

      await client.query('COMMIT')

      const paymentUrl = `https://pay.jelel.sn/order/${order.payment_link_token}`

      // Emit new order event
      this.emit('new_order', {
        sessionId,
        sellerId,
        order: {
          id: order.id,
          orderNumber: order.order_number,
          customer: username,
          product: product.name,
          total: order.total,
          paymentUrl,
        },
      })

      this.log.info({ orderId: order.id, product: product.name }, 'Order created from TikTok comment')
      return order
    } catch (err) {
      await client.query('ROLLBACK')
      await this.inventory.releaseProduct({ productId: product.id, quantity: 1 })
      this.log.error({ err }, 'Failed to create order')
      throw err
    } finally {
      client.release()
    }
  }

  // ── Upsert customer ──────────────────────────────────────
  async upsertCustomer({ sellerId, tiktokUserId, username }) {
    const { rows } = await this.db.query(
      `INSERT INTO customers (seller_id, tiktok_user_id, tiktok_username, display_name)
       VALUES ($1, $2, $3, $3)
       ON CONFLICT (seller_id, tiktok_user_id) DO UPDATE
         SET tiktok_username = EXCLUDED.tiktok_username,
             display_name = EXCLUDED.display_name
       RETURNING *`,
      [sellerId, tiktokUserId, username]
    ).catch(async () => {
      // Handle case where unique constraint doesn't exist yet
      return this.db.query(
        'SELECT * FROM customers WHERE seller_id = $1 AND tiktok_user_id = $2',
        [sellerId, tiktokUserId]
      )
    })
    return rows[0]
  }
}
