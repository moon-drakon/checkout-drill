# Checkout Drill

Checkout Drill is a fake payment gateway that fails on purpose. It runs four payment failures against a shop and reports which ones the shop handles wrongly.

Two demo shops are included. Both accept a normal payment. The naive shop fails all four drills, and the safe shop passes all four.

[See the report](https://moon-drakon.github.io/checkout-drill/). It is a recorded run: CI runs the drills on each push to `main` and publishes the result. To run the drills yourself, follow [Run it](#run-it).

[![CI](https://github.com/moon-drakon/checkout-drill/actions/workflows/ci.yml/badge.svg)](https://github.com/moon-drakon/checkout-drill/actions/workflows/ci.yml)

![The report page: the naive shop fails four drills and the safe shop passes them](docs/report.png)

## The drills

| Drill | What the gateway does | Correct result | Naive shop |
|---|---|---|---|
| Duplicate webhook | Sends the same paid message twice | Stock goes down once | Stock goes down by 2 |
| Timeout after charge | Takes the money, then drops the connection | One charge, and the order is paid | Charges the customer twice |
| False success | Nothing. The browser opens the success page without a payment | The order stays unpaid | Marks the order paid |
| Wrong amount | Takes half of the amount and reports it as paid | The order is not marked paid | Marks the order paid |

A normal payment runs first. If it does not pass, the drills do not run. Without this check, a shop that never marks an order paid would pass two drills.

## Run it

You need Node.js 22 or later. You do not need Docker or a database server.

```
npm install
npm run web
```

Open http://127.0.0.1:3000 and select **Run the drills**. To see the same result in the terminal, run `npm run demo`.

## How the safe shop works

- **One payment for each order.** The idempotency key is the order ID and an attempt number. A second click returns the same payment.
- **Signed webhooks.** The shop checks an HMAC-SHA256 signature over the raw body, and rejects a signature that is more than five minutes old.
- **One place to settle an order.** The update changes only a pending order, and it shares a transaction with the stock change. A primary key also stops a second stock movement.
- **No trust in the browser.** The return page asks the gateway for the status.
- **A check on the amount.** An underpaid order goes to `needs_review`, and the shop asks for no more money.

Compare [`naive.shop.ts`](apps/shops/src/naive.shop.ts) with [`safe.shop.ts`](apps/shops/src/safe.shop.ts). Each mistake in the naive shop has a comment.

## Architecture

| Folder | Contents |
|---|---|
| `apps/gateway` | NestJS gateway: payments, signed webhooks, and three failure modes |
| `apps/drills` | TypeScript engine: plays the customer, checks the rules, and records a timeline |
| `apps/shops` | NestJS demo shops: one interface and two implementations |
| `apps/web` | Next.js report page |

The gateway and the shops use PGlite, which is PostgreSQL compiled to WebAssembly. Amounts are integers in paisa, so there is no rounding.

## Test your own shop

The shop must run on localhost and answer these requests:

| Request | Answer |
|---|---|
| `POST /orders` | `{ orderId, amountPaisa, status, stockTaken }` for one unit of a product |
| `GET /orders/:id` | The same fields |
| `POST /orders/:id/checkout` | `{ paymentId }`, or `{ paymentId: null }` if no payment is needed |
| `GET /return?orderId&paymentId&status` | Any page |

The shop creates the payment with `POST /payments` on the gateway and gives its own webhook address. See [`gateway.client.ts`](apps/shops/src/gateway.client.ts) for an example.

1. Copy the settings from [`apps/gateway/.env.example`](apps/gateway/.env.example) into environment variables.
2. Run `npm run build`, then `npm start -w apps/gateway`.
3. Start your shop.
4. Run `npm run drill -w apps/drills -- --shop http://localhost:8080` with the address of your shop.

The exit code is 0 if all drills pass, 1 if a drill fails, and 2 if a drill cannot run.

## Tests

`npm test` runs 92 tests. The engine tests give one bug at a time to a correct shop, and check that only the matching drill fails.

## Limits

- The duplicate webhooks arrive one after the other, not at the same time. A separate test sends ten copies together to the safe shop.
- PGlite uses one connection. The project is not tested with a PostgreSQL server and many connections.
- The gateway does not send a failed webhook again.
- The shop reports its own stock. The engine cannot detect a shop that reports a false number.
- The published report has no button. The live version needs four servers, so it runs on your computer.
- The demo shops keep orders in memory. A restart deletes them.

This is a learning project. It uses no real money, card data, or payment company.

## License

MIT
