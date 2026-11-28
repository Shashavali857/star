# ShopLedger

ShopLedger handles billing, inventory, and customer credit (khata). The server uses Node.js with CommonJS, Express 4, and body-parser. The browser UI uses static HTML, CSS, and JavaScript. The app stores its records in a single JSON file.

## Module map

- `server.js` serves `public/`, mounts the routers at `/api`, and serves printable HTML invoices. `config.js` holds the port, shop details, and business settings.
- `public/index.html`, `public/css/style.css`, and `public/js/app.js` implement the checkout, order register, khata, and audit screens.
- `routes/products.js` serves the catalog and coupons. `routes/orders.js` handles order lookup, placement, and cancellation. `routes/customers.js` handles customer accounts and settlements. `routes/reports.js` serves reports, cart previews, and data exports.
- In `lib/`, `orders.js` manages order records, `inventory.js` handles stock, `ledger.js` tracks customer credit, and `dates.js` supplies date helpers.
- `lib/pricing.js` uses `lib/coupons.js` and `lib/tax.js` to calculate checkout totals. `lib/invoice.js` calculates printable invoices separately. `lib/reports.js` compares invoice and ledger totals and builds dashboard summaries.
- `lib/store.js` reads and writes `data/db.json`, which holds products, orders, customers, settlements, audit entries, and ID counters.

## Commands

Run from the project root.

- `npm install` installs the dependencies declared in `package.json`.
- `npm start` runs `node server.js`. The port defaults to 3000 and can be overridden with `PORT`.
- `npm test` is a placeholder. It prints `Error: no test specified` and exits with status 1.

## Rules for changes

- Write and run characterization tests that capture the module's existing behaviour before changing that behaviour.
- Change only the module the ticket is about.
- Tests must never read from or write to `data/db.json`. Use in-memory fixtures or a test-owned temporary file.
- Add no dependencies, including development or test dependencies.
