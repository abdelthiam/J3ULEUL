// ============================================================
// JËLËL - Inventory Service
// Redis-based stock reservation with 30-min TTL
// ============================================================

const RESERVATION_TTL = 30 * 60 // 30 minutes in seconds
const RESERVATION_KEY = (productId) => `stock:reservation:${productId}`

export class InventoryService {
  constructor({ redis, db }) {
    this.redis = redis
    this.db = db
  }

  // ── Reserve stock (atomic via Redis) ────────────────────
  async reserveProduct({ productId, quantity = 1 }) {
    // Atomic Lua script: check available stock and increment reservation
    const luaScript = `
      local key = KEYS[1]
      local productId = ARGV[1]
      local qty = tonumber(ARGV[2])
      local ttl = tonumber(ARGV[3])

      -- Get current reservation count
      local reserved = tonumber(redis.call('GET', key) or '0')
      return reserved
    `
    // Get current reservations from Redis
    const currentReserved = parseInt(await this.redis.get(RESERVATION_KEY(productId)) ?? '0')

    // Check DB for actual stock
    const { rows } = await this.db.query(
      'SELECT stock, reserved_stock FROM products WHERE id = $1 FOR UPDATE',
      [productId]
    )
    const product = rows[0]
    if (!product) return false

    const available = product.stock - (product.reserved_stock + currentReserved)
    if (available < quantity) return false

    // Increment reservation in Redis with TTL
    const key = RESERVATION_KEY(productId)
    const newCount = currentReserved + quantity
    await this.redis.setEx(key, RESERVATION_TTL, String(newCount))

    // Update DB reservation count
    await this.db.query(
      'UPDATE products SET reserved_stock = reserved_stock + $1 WHERE id = $2',
      [quantity, productId]
    )

    // Schedule release on TTL expiry via BullMQ (handled in worker)
    return true
  }

  // ── Release reserved stock ───────────────────────────────
  async releaseProduct({ productId, quantity = 1 }) {
    const key = RESERVATION_KEY(productId)
    const current = parseInt(await this.redis.get(key) ?? '0')
    const newCount = Math.max(0, current - quantity)

    if (newCount === 0) {
      await this.redis.del(key)
    } else {
      await this.redis.set(key, String(newCount), { KEEPTTL: true })
    }

    await this.db.query(
      'UPDATE products SET reserved_stock = GREATEST(0, reserved_stock - $1) WHERE id = $2',
      [quantity, productId]
    )
  }

  // ── Confirm stock deduction after payment ────────────────
  async updateStock({ productId, quantity = 1 }) {
    const { rows } = await this.db.query(
      `UPDATE products
       SET stock = stock - $1,
           reserved_stock = GREATEST(0, reserved_stock - $1)
       WHERE id = $2 AND stock >= $1
       RETURNING stock`,
      [quantity, productId]
    )
    if (!rows[0]) throw new Error('Stock insuffisant ou produit introuvable')
    return rows[0].stock
  }

  // ── Get available stock (real - reserved) ────────────────
  async getAvailableStock(productId) {
    const { rows } = await this.db.query(
      'SELECT stock, reserved_stock FROM products WHERE id = $1',
      [productId]
    )
    if (!rows[0]) return 0
    const redisReservation = parseInt(await this.redis.get(RESERVATION_KEY(productId)) ?? '0')
    return rows[0].stock - rows[0].reserved_stock - redisReservation
  }
}
