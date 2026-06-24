'use strict';

const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { authenticate, requireRole, signToken } = require('../auth');
const { sendInviteEmail } = require('../mailer');
const v = require('../validate');

const router = express.Router();

const baseUrl = (req) =>
  process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
const acceptUrl = (req, token) => `${baseUrl(req)}/invite/${token}`;

function publicUser(u) {
  return { id: u.id, org_id: u.org_id, name: u.name, email: u.email, role: u.role, created_at: u.created_at };
}

/* ---------------- Public routes (no auth) ---------------- */

// GET /api/invitations/token/:token — invitee previews the invite before accepting.
router.get('/token/:token', (req, res) => {
  const inv = db
    .prepare("SELECT * FROM invitations WHERE token = ? AND status = 'pending'")
    .get(req.params.token);
  if (!inv) return res.status(404).json({ error: 'This invitation is invalid or has already been used' });
  const org = db.prepare('SELECT name FROM organizations WHERE id = ?').get(inv.org_id);
  res.json({ email: inv.email, role: inv.role, company_name: org ? org.name : null });
});

// POST /api/invitations/token/:token/accept — invitee sets name + password and
// joins the company. Auto-logs-in on success.
router.post('/token/:token/accept', (req, res, next) => {
  try {
    const inv = db
      .prepare("SELECT * FROM invitations WHERE token = ? AND status = 'pending'")
      .get(req.params.token);
    if (!inv) return res.status(404).json({ error: 'This invitation is invalid or has already been used' });

    const name = v.str(req.body.name, 'Name', { min: 2, max: 80 });
    const password = v.str(req.body.password, 'Password', { min: 6, max: 200 });

    if (db.prepare('SELECT id FROM users WHERE email = ?').get(inv.email)) {
      return res.status(409).json({ error: 'An account already exists for this email' });
    }

    const hash = bcrypt.hashSync(password, 10);
    const user = db.transaction(() => {
      const info = db
        .prepare('INSERT INTO users (org_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)')
        .run(inv.org_id, name, inv.email, hash, inv.role);
      db.prepare("UPDATE invitations SET status = 'accepted', accepted_at = datetime('now') WHERE id = ?").run(inv.id);
      return db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    })();

    const org = db.prepare('SELECT id, name, join_code FROM organizations WHERE id = ?').get(inv.org_id);
    const orgInfo = { id: org.id, name: org.name };
    if (user.role === 'Admin') orgInfo.join_code = org.join_code;
    res.status(201).json({ token: signToken(user), user: publicUser(user), org: orgInfo });
  } catch (err) {
    next(err);
  }
});

/* ---------------- Admin routes (auth required) ---------------- */
router.use(authenticate);

function inviteRow(req, inv) {
  return {
    id: inv.id,
    email: inv.email,
    role: inv.role,
    status: inv.status,
    created_at: inv.created_at,
    accepted_at: inv.accepted_at,
    // Only pending invites still have a usable link.
    accept_url: inv.status === 'pending' ? acceptUrl(req, inv.token) : null,
  };
}

// GET /api/invitations — Admin lists invites for their company.
router.get('/', requireRole('Admin'), (req, res) => {
  const rows = db
    .prepare('SELECT * FROM invitations WHERE org_id = ? ORDER BY created_at DESC')
    .all(req.user.org_id);
  res.json(rows.map((inv) => inviteRow(req, inv)));
});

// POST /api/invitations — Admin invites an email with a role; an invite email
// (link) is sent. Returns the invite incl. the accept link.
router.post('/', requireRole('Admin'), async (req, res, next) => {
  try {
    const email = v.email(req.body.email);
    const role = v.oneOf(req.body.role, 'Role', ['Admin', 'Member']);

    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
      return res.status(409).json({ error: 'A user with that email already exists' });
    }
    if (
      db
        .prepare("SELECT id FROM invitations WHERE org_id = ? AND email = ? AND status = 'pending'")
        .get(req.user.org_id, email)
    ) {
      return res.status(409).json({ error: 'There is already a pending invite for that email' });
    }

    const token = crypto.randomBytes(24).toString('hex');
    const info = db
      .prepare('INSERT INTO invitations (org_id, email, role, token, invited_by) VALUES (?, ?, ?, ?, ?)')
      .run(req.user.org_id, email, role, token, req.user.id);
    const inv = db.prepare('SELECT * FROM invitations WHERE id = ?').get(info.lastInsertRowid);

    const org = db.prepare('SELECT name FROM organizations WHERE id = ?').get(req.user.org_id);
    try {
      await sendInviteEmail({
        to: email,
        companyName: org.name,
        role,
        acceptUrl: acceptUrl(req, token),
        invitedBy: req.user.name,
      });
    } catch (mailErr) {
      console.error('Invite email failed to send:', mailErr.message);
    }
    res.status(201).json(inviteRow(req, inv));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/invitations/:id — Admin revokes a pending invite.
router.delete('/:id', requireRole('Admin'), (req, res, next) => {
  try {
    const id = v.intId(req.params.id, 'Invitation id');
    const inv = db.prepare('SELECT * FROM invitations WHERE id = ?').get(id);
    if (!inv || inv.org_id !== req.user.org_id) {
      return res.status(404).json({ error: 'Invitation not found' });
    }
    if (inv.status !== 'pending') {
      return res.status(400).json({ error: 'Only pending invitations can be revoked' });
    }
    db.prepare("UPDATE invitations SET status = 'revoked' WHERE id = ?").run(id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
