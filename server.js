import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const envDataDir = process.env.BILLING_DATA_DIR && String(process.env.BILLING_DATA_DIR).trim();
const dataDir = envDataDir && envDataDir.length > 0 ? envDataDir : path.join(__dirname, 'data');
const dbFile = path.join(dataDir, 'billing.sqlite');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

let db;
async function initDb() {
  db = await open({
    filename: dbFile,
    driver: sqlite3.Database
  });

  await db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      description TEXT NOT NULL UNIQUE,
      price REAL NOT NULL CHECK(price >= 0)
    );
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      payment_mode TEXT,
      total REAL NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );
    CREATE TABLE IF NOT EXISTS invoice_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      description TEXT NOT NULL,
      price REAL NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      amount REAL NOT NULL,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);
    CREATE INDEX IF NOT EXISTS idx_items_description ON items(description);
  `);
  const col = await db.get("SELECT name FROM pragma_table_info('invoices') WHERE name='payment_mode'");
  if (!col) {
    await db.exec("ALTER TABLE invoices ADD COLUMN payment_mode TEXT");
  }
}

// Customers
app.get('/api/customers', async (_req, res) => {
  try {
    const rows = await db.all('SELECT id, name FROM customers ORDER BY name ASC');
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: 'Failed to fetch customers' });
  }
});

app.post('/api/customers', async (req, res) => {
  const { name } = req.body || {};
  if (!name || typeof name !== 'string') {
    return res.status(400).json({ error: 'name is required' });
  }
  try {
    // Upsert by unique name
    await db.run('INSERT OR IGNORE INTO customers(name) VALUES (?)', name.trim());
    const row = await db.get('SELECT id, name FROM customers WHERE name = ?', name.trim());
    res.json(row);
  } catch (e) {
    res.status(500).json({ error: 'Failed to upsert customer' });
  }
});

// Items (description + price)
app.get('/api/items', async (_req, res) => {
  try {
    const rows = await db.all('SELECT id, description, price FROM items ORDER BY description ASC');
    res.json(rows);
  } catch {
    res.status(500).json({ error: 'Failed to fetch items' });
  }
});

app.post('/api/items', async (req, res) => {
  const { description, price } = req.body || {};
  if (!description || typeof description !== 'string') {
    return res.status(400).json({ error: 'description is required' });
  }
  const p = Number(price);
  if (!Number.isFinite(p) || p < 0) {
    return res.status(400).json({ error: 'price must be a non-negative number' });
  }
  try {
    // Try update; if no row updated, insert
    const update = await db.run('UPDATE items SET price = ? WHERE description = ?', p, description.trim());
    if (update.changes === 0) {
      await db.run('INSERT INTO items(description, price) VALUES (?, ?)', description.trim(), p);
    }
    const row = await db.get('SELECT id, description, price FROM items WHERE description = ?', description.trim());
    res.json(row);
  } catch (e) {
    res.status(500).json({ error: 'Failed to upsert item' });
  }
});

// Invoices
app.get('/api/invoices', async (_req, res) => {
  try {
    const rows = await db.all(`
      SELECT invoices.id, invoices.date, invoices.total, invoices.payment_mode AS paymentMode, customers.name AS customerName
      FROM invoices
      JOIN customers ON customers.id = invoices.customer_id
      ORDER BY invoices.id DESC
    `);
    res.json(rows);
  } catch {
    res.status(500).json({ error: 'Failed to fetch invoices' });
  }
});

app.get('/api/invoices/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'invalid id' });
  try {
    const header = await db.get(`
      SELECT invoices.id, invoices.date, invoices.total, invoices.payment_mode AS paymentMode, customers.name AS customerName
      FROM invoices
      JOIN customers ON customers.id = invoices.customer_id
      WHERE invoices.id = ?
    `, id);
    if (!header) return res.status(404).json({ error: 'not found' });
    const lines = await db.all(`
      SELECT id, description, price, quantity, amount
      FROM invoice_lines
      WHERE invoice_id = ?
      ORDER BY id ASC
    `, id);
    res.json({ ...header, lines });
  } catch {
    res.status(500).json({ error: 'Failed to fetch invoice' });
  }
});

app.post('/api/invoices', async (req, res) => {
  const { customerName, date, lines, paymentMode } = req.body || {};
  if (!customerName || typeof customerName !== 'string') {
    return res.status(400).json({ error: 'customerName is required' });
  }
  const invoiceDate = date && typeof date === 'string' ? date : new Date().toISOString().slice(0, 10);
  const pmode = paymentMode && typeof paymentMode === 'string' ? paymentMode : 'Cash';
  if (!Array.isArray(lines) || lines.length === 0) {
    return res.status(400).json({ error: 'lines must be a non-empty array' });
  }
  // Validate lines
  for (const [i, ln] of lines.entries()) {
    if (!ln || typeof ln.description !== 'string') {
      return res.status(400).json({ error: `line ${i + 1}: description is required` });
    }
    const price = Number(ln.price);
    const qty = Number(ln.quantity);
    if (!Number.isFinite(price) || price < 0) {
      return res.status(400).json({ error: `line ${i + 1}: price invalid` });
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      return res.status(400).json({ error: `line ${i + 1}: quantity invalid` });
    }
  }
  try {
    await db.run('BEGIN');
    // Ensure customer exists
    await db.run('INSERT OR IGNORE INTO customers(name) VALUES (?)', customerName.trim());
    const customer = await db.get('SELECT id FROM customers WHERE name = ?', customerName.trim());
    // Compute totals
    let total = 0;
    const computed = lines.map(ln => {
      const price = Number(ln.price);
      const qty = Number(ln.quantity);
      const amount = +(price * qty).toFixed(2);
      total += amount;
      return {
        description: ln.description.trim(),
        price: +price.toFixed(2),
        quantity: qty,
        amount
      };
    });
    total = +total.toFixed(2);

    const ins = await db.run(
      'INSERT INTO invoices(customer_id, date, payment_mode, total) VALUES (?, ?, ?, ?)',
      customer.id, invoiceDate, pmode, total
    );
    const invoiceId = ins.lastID;
    for (const ln of computed) {
      await db.run(
        'INSERT INTO invoice_lines(invoice_id, description, price, quantity, amount) VALUES (?, ?, ?, ?, ?)',
        invoiceId, ln.description, ln.price, ln.quantity, ln.amount
      );
    }
    await db.run('COMMIT');
    res.json({ id: invoiceId, date: invoiceDate, paymentMode: pmode, total, customerName, lines: computed });
  } catch (e) {
    try { await db.run('ROLLBACK'); } catch {}
    res.status(500).json({ error: 'Failed to create invoice' });
  }
});

// Fallback to index.html (SPA)
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

export const startServer = async () => {
  await initDb();
  return new Promise((resolve, reject) => {
    try {
      const server = app.listen(PORT, () => {
        console.log(`Server running at http://localhost:${PORT}/`);
        resolve(server);
      });
      server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
          console.log(`Port ${PORT} is already in use, assuming server is running.`);
          resolve();
        } else {
          reject(err);
        }
      });
    } catch (e) {
      reject(e);
    }
  });
};

// Start server if this file is run directly (not imported)
if (process.argv[1] && process.argv[1].endsWith('server.js')) {
  startServer().catch(err => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
