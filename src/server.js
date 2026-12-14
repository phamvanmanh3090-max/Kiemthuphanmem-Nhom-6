const { getDatabase } = require('./db/database');
const { seedIfEmpty } = require('./db/seed');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 3000;

// Initialize database and seed sample data on first run
getDatabase();
seedIfEmpty();

const app = createApp();

app.listen(PORT, () => {
  console.log(`AnhMen Storefront & API running at http://localhost:${PORT}`);
  console.log(`Admin Portal available at http://localhost:${PORT}/admin`);
});
