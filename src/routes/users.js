'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { authenticate, requireRole } = require('../auth');
const v = require('../validate');

const router = express.Router();
router.use(authenticate);

function publicUser(u) {
  return { id: u.id, org_id: u.org_id, name: u.name, email: u.email, role: u.role, created_at: u.created_at };
}

// GET /api/users  — lists people in the caller's company only (needed to assign
// tasks and add members). Returns minimal public fields.
router.get('/', (req, res) => {
  const users = db
    .prepare('SELECT * FROM users WHERE org_id = ? ORDER BY name')
    .all(req.user.org_id);
  res.json(users.map(publicUser));
});

// POST /api/users  — Admin only: create a user inside the Admin's own company.
router.post('/', requireRole('Admin'), (req, res, next) => {
  try {
    const name = v.str(req.body.name, 'Name', { min: 2, max: 80 });
    const email = v.email(req.body.email);
    const password = v.str(req.body.password, 'Password', { min: 6, max: 200 });
    const role = v.oneOf(req.body.role, 'Role', ['Admin', 'Member']);

    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
      return res.status(409).json({ error: 'Email is already registered' });
    }
    const hash = bcrypt.hashSync(password, 10);
    const info = db
      .prepare('INSERT INTO users (org_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)')
      .run(req.user.org_id, name, email, hash, role);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(publicUser(user));
  } catch (err) {
    next(err);
  }
});

// PATCH /api/users/:id/role  — Admin only: change the role of a user in the
// same company. Admins cannot demote themselves (avoids orphaning a company
// with no Admin).
router.patch('/:id/role', requireRole('Admin'), (req, res, next) => {
  try {
    const id = v.intId(req.params.id, 'User id');
    const role = v.oneOf(req.body.role, 'Role', ['Admin', 'Member']);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!user || user.org_id !== req.user.org_id) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (user.id === req.user.id && role !== 'Admin') {
      return res.status(400).json({ error: 'You cannot remove your own Admin role' });
    }
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
    res.json(publicUser({ ...user, role }));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
