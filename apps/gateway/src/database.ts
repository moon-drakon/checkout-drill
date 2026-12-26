import { PGlite } from '@electric-sql/pglite'
import { Inject, Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common'
import { CONFIG, type GatewayConfig } from './config.js'

// Money is an integer number of paisa, so sums stay exact.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS payments (
  id              uuid PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  order_id        text NOT NULL,
  amount_paisa    integer NOT NULL CHECK (amount_paisa > 0),
  paid_paisa      integer CHECK (paid_paisa > 0),
  webhook_url     text NOT NULL,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'cancelled')),
  trx_id          text UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'paid') = (trx_id IS NOT NULL)),
  CHECK ((status = 'paid') = (paid_paisa IS NOT NULL))
);

-- One row per event. The body is stored once, so a second delivery sends the same bytes.
CREATE TABLE IF NOT EXISTS webhook_events (
  id         uuid PRIMARY KEY,
  payment_id uuid NOT NULL REFERENCES payments (id),
  body       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One row per attempt to deliver an event.
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id    uuid NOT NULL REFERENCES webhook_events (id),
  status_code integer,
  error       text,
  sent_at     timestamptz NOT NULL DEFAULT now()
);
`

/** PostgreSQL that runs inside Node, so nobody has to install a database. */
@Injectable()
export class Database implements OnModuleInit, OnApplicationShutdown {
  readonly client: PGlite

  constructor(@Inject(CONFIG) config: GatewayConfig) {
    this.client = new PGlite(config.dataDir)
  }

  async onModuleInit() {
    await this.client.exec(SCHEMA)
  }

  async onApplicationShutdown() {
    if (!this.client.closed) await this.client.close()
  }
}
