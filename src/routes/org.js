'use strict';

const express = require('express');
const db = require('../db');
const { authenticate, requireRole } = require('../auth');
const { generateJoinCode } = require('../orgs');
const v = require('../validate');

const router = express.Router();
router.use(authenticate);

// Shape the org for the client: the join code is only exposed to Admins.
function orgPayload(org, role) {
  const info = { id: org.id, name: org.name, created_at: org.created_at };
  if (role === 'Admin') info.join_code = org.join_code;
  return info;
}

// GET /api/org — the caller's own company.
router.get('/', (req, res) => {
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.user.org_id);
  if (!org) return res.status(404).json({ error: 'Company not found' });
  res.json(orgPayload(org, req.user.role));
});

// PATCH /api/org — Admin renames the company.
router.patch('/', requireRole('Admin'), (req, res, next) => {
  try {
    const name = v.str(req.body.name, 'Company name', { min: 2, max: 120 });
    db.prepare('UPDATE organizations SET name = ? WHERE id = ?').run(name, req.user.org_id);
    const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.user.org_id);
    res.json(orgPayload(org, req.user.role));
  } catch (err) {
    next(err);
  }
});

// POST /api/org/rotate-code — Admin generates a fresh join code, invalidating
// the old one (anyone who had it can no longer self-join).
router.post('/rotate-code', requireRole('Admin'), (req, res) => {
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.user.org_id);
  const code = generateJoinCode(org.name);
  db.prepare('UPDATE organizations SET join_code = ? WHERE id = ?').run(code, req.user.org_id);
  res.json(orgPayload({ ...org, join_code: code }, req.user.role));
});

module.exports = router;
