const express = require('express');
const { Pool } = require('pg');

const app = express();
const PORT = 3000;

// Las variables PGHOST, PGUSER, PGPASSWORD, PGDATABASE y PGPORT las lee 'pg' automáticamente
const pool = new Pool();

app.get('/status', (req, res) => {
  res.json({
    servicio: 'api-node',
    estado: 'ok',
    hora: new Date().toISOString(),
    node: process.version
  });
});

app.get('/db-test', async (req, res) => {
  try {
    const r = await pool.query('SELECT NOW() AS hora, version() AS version');
    res.json({ conexion: 'exitosa', ...r.rows[0] });
  } catch (err) {
    res.status(500).json({ conexion: 'fallida', error: err.message });
  }
});

app.get('/integrantes', async (req, res) => {
  try {
    const r = await pool.query('SELECT * FROM integrantes ORDER BY id');
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, '0.0.0.0', () => console.log(`API escuchando en el puerto ${PORT}`));
