'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { signToken, authenticate } = require('../auth');
const { generateJoinCode, findByJoinCode } = require('../orgs');
const v = require('../validate');

const router = express.Router();

function publicUser(u) {
  return {
    id: u.id,
    org_id: u.org_id,
    name: u.name,
    email: u.email,
    role: u.role,
    created_at: u.created_at,
  };
}

// The join code is only returned to Admins (they share it); Members just see
// the company name.
function orgInfo(id, role) {
  const o = db.prepare('SELECT id, name, join_code FROM organizations WHERE id = ?').get(id);
  if (!o) return null;
  const info = { id: o.id, name: o.name };
  if (role === 'Admin') info.join_code = o.join_code;
  return info;
}

// POST /api/auth/signup
//   Mode A (create company): { name, email, password, mode: 'create', company_name }
//     -> creates a new organization; the signer becomes its Admin.
//   Mode B (join company):   { name, email, password, mode: 'join', join_code }
//     -> joins an existing organization as a Member.
router.post('/signup', (req, res, next) => {
  try {
    const name = v.str(req.body.name, 'Name', { min: 2, max: 80 });
    const email = v.email(req.body.email);
    const password = v.str(req.body.password, 'Password', { min: 6, max: 200 });
    const mode = v.oneOf(req.body.mode, 'Mode', ['create', 'join']);

    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
      return res.status(409).json({ error: 'Email is already registered' });
    }
    const hash = bcrypt.hashSync(password, 10);

    let orgId, role;
    if (mode === 'create') {
      const companyName = v.str(req.body.company_name, 'Company name', { min: 2, max: 120 });
      const code = generateJoinCode(companyName);
      orgId = db
        .prepare('INSERT INTO organizations (name, join_code) VALUES (?, ?)')
        .run(companyName, code).lastInsertRowid;
      role = 'Admin';
    } else {
      const org = findByJoinCode(v.str(req.body.join_code, 'Join code', { min: 3, max: 40 }));
      if (!org) return res.status(404).json({ error: 'No company found with that join code' });
      orgId = org.id;
      role = 'Member';
    }

    const info = db
      .prepare('INSERT INTO users (org_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)')
      .run(orgId, name, email, hash, role);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ token: signToken(user), user: publicUser(user), org: orgInfo(orgId, role) });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
router.post('/login', (req, res, next) => {
  try {
    const email = v.email(req.body.email);
    const password = v.str(req.body.password, 'Password', { min: 1 });

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    res.json({ token: signToken(user), user: publicUser(user), org: orgInfo(user.org_id, user.role) });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me
router.get('/me', authenticate, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json({ user: publicUser(user), org: orgInfo(user.org_id, user.role) });
});

module.exports = router;
