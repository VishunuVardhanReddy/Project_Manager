'use strict';

require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');

const { ValidationError } = require('./src/validate');

const app = express();
app.use(cors());
app.use(express.json());

// --- API routes -----------------------------------------------------------
app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/users', require('./src/routes/users'));
app.use('/api/org', require('./src/routes/org'));
app.use('/api/invitations', require('./src/routes/invitations'));
app.use('/api/projects', require('./src/routes/projects'));
app.use('/api/tasks', require('./src/routes/tasks'));
app.use('/api/dashboard', require('./src/routes/dashboard'));

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

// --- Static frontend ----------------------------------------------------------
app.use(express.static(path.join(__dirname, 'public')));

// SPA fallback for any non-API GET.
app.get(/^(?!\/api).*/, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// --- Error handling -------------------------------------------------------
app.use((err, req, res, next) => {
  if (err instanceof ValidationError || err.status === 400) {
    return res.status(400).json({ error: err.message });
  }
  if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
    return res.status(409).json({ error: 'A record with that value already exists' });
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`TaskFlow running at http://localhost:${PORT}`);
});

app.get("/health", (req, res) => {
  res.send("Server is running");
});