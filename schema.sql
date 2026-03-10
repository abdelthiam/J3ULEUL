-- ============================================================
-- JËLËL - Database Schema
-- PostgreSQL v15+
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================
-- USERS & AUTH
-- ============================================================

CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email         VARCHAR(255) UNIQUE NOT NULL,
  phone         VARCHAR(20) UNIQUE,
  password_hash TEXT NOT NULL,
  role          VARCHAR(20) NOT NULL DEFAULT 'seller' CHECK (role IN ('seller','admin','support')),
  is_active     BOOLEAN NOT NULL DEFAULT true,
  email_verified BOOLEAN NOT NULL DEFAULT false,
  refresh_token  TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sellers (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shop_name     VARCHAR(255) NOT NULL,
  shop_slug     VARCHAR(100) UNIQUE NOT NULL,
  avatar_url    TEXT,
  bio           TEXT,
  tiktok_handle VARCHAR(100),
  instagram_handle VARCHAR(100),
  wave_number   VARCHAR(20),
  orange_number VARCHAR(20),
  free_number   VARCHAR(20),
  city          VARCHAR(100),
  is_verified   BOOLEAN NOT NULL DEFAULT false,
  plan          VARCHAR(20) NOT NULL DEFAULT 'free' CHECK (plan IN ('free','starter','pro','enterprise')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- PRODUCTS
-- ============================================================

CREATE TABLE products (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id     UUID NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  name          VARCHAR(255) NOT NULL,
  slug          VARCHAR(100) NOT NULL,
  description   TEXT,
  price         NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  currency      VARCHAR(3) NOT NULL DEFAULT 'XOF',
  stock         INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  reserved_stock INTEGER NOT NULL DEFAULT 0,
  images        JSONB NOT NULL DEFAULT '[]',
  keywords      TEXT[] NOT NULL DEFAULT '{}',  -- trigger words: "robe1", "sac2"
  is_active     BOOLEAN NOT NULL DEFAULT true,
  sku           VARCHAR(100),
  weight_g      INTEGER,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(seller_id, slug)
);

CREATE INDEX idx_products_seller ON products(seller_id);
CREATE INDEX idx_products_keywords ON products USING GIN(keywords);

-- ============================================================
-- CUSTOMERS
-- ============================================================

CREATE TABLE customers (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id     UUID NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  tiktok_user_id VARCHAR(100),
  tiktok_username VARCHAR(100),
  instagram_user_id VARCHAR(100),
  instagram_username VARCHAR(100),
  display_name  VARCHAR(255),
  phone         VARCHAR(20),
  address       JSONB,
  total_orders  INTEGER NOT NULL DEFAULT 0,
  total_spent   NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_customers_seller ON customers(seller_id);
CREATE INDEX idx_customers_tiktok ON customers(tiktok_user_id);

-- ============================================================
-- LIVE SESSIONS
-- ============================================================

CREATE TABLE live_sessions (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id     UUID NOT NULL REFERENCES sellers(id) ON DELETE CASCADE,
  platform      VARCHAR(20) NOT NULL CHECK (platform IN ('tiktok','instagram','youtube')),
  external_id   VARCHAR(255),         -- TikTok room ID
  title         VARCHAR(255),
  status        VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended','paused')),
  started_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at      TIMESTAMPTZ,
  total_comments INTEGER NOT NULL DEFAULT 0,
  total_orders  INTEGER NOT NULL DEFAULT 0,
  total_revenue NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_live_sessions_seller ON live_sessions(seller_id);
CREATE INDEX idx_live_sessions_status ON live_sessions(status);

-- ============================================================
-- COMMENTS
-- ============================================================

CREATE TABLE comments (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  live_session_id UUID NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
  customer_id   UUID REFERENCES customers(id),
  platform_user_id VARCHAR(100) NOT NULL,
  platform_username VARCHAR(100),
  content       TEXT NOT NULL,
  detected_keyword VARCHAR(100),
  detected_product_id UUID REFERENCES products(id),
  order_created BOOLEAN NOT NULL DEFAULT false,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_comments_session ON comments(live_session_id);
CREATE INDEX idx_comments_created ON comments(created_at);

-- ============================================================
-- ORDERS
-- ============================================================

CREATE TYPE order_status AS ENUM (
  'pending_payment',
  'payment_initiated',
  'paid',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
  'expired'
);

CREATE TABLE orders (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  order_number  VARCHAR(20) UNIQUE NOT NULL,  -- JEL-20240001
  seller_id     UUID NOT NULL REFERENCES sellers(id),
  customer_id   UUID REFERENCES customers(id),
  live_session_id UUID REFERENCES live_sessions(id),
  comment_id    UUID REFERENCES comments(id),
  status        order_status NOT NULL DEFAULT 'pending_payment',
  subtotal      NUMERIC(10,2) NOT NULL DEFAULT 0,
  delivery_fee  NUMERIC(10,2) NOT NULL DEFAULT 0,
  total         NUMERIC(10,2) NOT NULL DEFAULT 0,
  currency      VARCHAR(3) NOT NULL DEFAULT 'XOF',
  payment_link_token TEXT UNIQUE,
  payment_link_expires_at TIMESTAMPTZ,
  notes         TEXT,
  delivery_address JSONB,
  metadata      JSONB NOT NULL DEFAULT '{}',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_orders_seller ON orders(seller_id);
CREATE INDEX idx_orders_status ON orders(status);
CREATE INDEX idx_orders_session ON orders(live_session_id);
CREATE INDEX idx_orders_token ON orders(payment_link_token);

-- ============================================================
-- ORDER ITEMS
-- ============================================================

CREATE TABLE order_items (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  order_id      UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id    UUID NOT NULL REFERENCES products(id),
  product_name  VARCHAR(255) NOT NULL,  -- snapshot
  product_image TEXT,
  unit_price    NUMERIC(10,2) NOT NULL,
  quantity      INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  subtotal      NUMERIC(10,2) NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_order_items_order ON order_items(order_id);

-- ============================================================
-- PAYMENTS
-- ============================================================

CREATE TYPE payment_provider AS ENUM ('wave','orange_money','free_money','card');
CREATE TYPE payment_status AS ENUM ('pending','processing','completed','failed','refunded','cancelled');

CREATE TABLE payments (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  order_id      UUID NOT NULL REFERENCES orders(id),
  provider      payment_provider NOT NULL,
  status        payment_status NOT NULL DEFAULT 'pending',
  amount        NUMERIC(10,2) NOT NULL,
  currency      VARCHAR(3) NOT NULL DEFAULT 'XOF',
  provider_reference VARCHAR(255),       -- Wave/Orange transaction ID
  provider_checkout_id VARCHAR(255),
  provider_phone VARCHAR(20),
  webhook_payload JSONB,
  webhook_received_at TIMESTAMPTZ,
  completed_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_payments_order ON payments(order_id);
CREATE INDEX idx_payments_provider_ref ON payments(provider_reference);

-- ============================================================
-- AUTO-UPDATE TIMESTAMPS
-- ============================================================

CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','sellers','products','customers','live_sessions','orders','payments']
  LOOP
    EXECUTE format('CREATE TRIGGER trg_%s_updated BEFORE UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION update_updated_at()', t, t);
  END LOOP;
END;
$$;

-- ============================================================
-- ORDER NUMBER SEQUENCE
-- ============================================================

CREATE SEQUENCE order_seq START 1000;

CREATE OR REPLACE FUNCTION generate_order_number()
RETURNS TRIGGER AS $$
BEGIN
  NEW.order_number = 'JEL-' || TO_CHAR(NOW(), 'YYYYMMDD') || '-' || LPAD(nextval('order_seq')::TEXT, 4, '0');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_order_number BEFORE INSERT ON orders
FOR EACH ROW WHEN (NEW.order_number IS NULL OR NEW.order_number = '')
EXECUTE FUNCTION generate_order_number();
