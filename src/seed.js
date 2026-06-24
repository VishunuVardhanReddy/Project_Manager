'use strict';

// Populates the database with TWO separate companies to demonstrate tenant
// isolation. Run with `npm run seed`. Safe to re-run: it clears data first.

require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('./db');

const hash = (pw) => bcrypt.hashSync(pw, 10);
const today = new Date();
const day = (n) => {
  const d = new Date(today);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};

const insOrg = db.prepare('INSERT INTO organizations (name, join_code) VALUES (?, ?)');
const insUser = db.prepare(
  'INSERT INTO users (org_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)'
);
const insProject = db.prepare(
  'INSERT INTO projects (org_id, name, description, owner_id) VALUES (?, ?, ?, ?)'
);
const addMember = db.prepare(
  'INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)'
);
const insTask = db.prepare(
  `INSERT INTO tasks (project_id, title, description, status, priority, assignee_id, due_date, created_by)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
);

const tx = db.transaction(() => {
  db.exec(
    'DELETE FROM tasks; DELETE FROM project_members; DELETE FROM projects; DELETE FROM users; DELETE FROM organizations;'
  );

  // ---- Company A: Acme ----------------------------------------------------
  const acme = insOrg.run('Acme Inc', 'ACME-7F3X').lastInsertRowid;
  const alice = insUser.run(acme, 'Alice Admin', 'admin@acme.com', hash('password123'), 'Admin').lastInsertRowid;
  const bob = insUser.run(acme, 'Bob Member', 'bob@acme.com', hash('password123'), 'Member').lastInsertRowid;
  const carol = insUser.run(acme, 'Carol Member', 'carol@acme.com', hash('password123'), 'Member').lastInsertRowid;

  const acmeProj = insProject.run(acme, 'Website Redesign', 'Revamp the marketing site and CMS.', alice).lastInsertRowid;
  [alice, bob, carol].forEach((u) => addMember.run(acmeProj, u));
  insTask.run(acmeProj, 'Design homepage mockup', 'Figma mockups for the new homepage.', 'In Progress', 'High', bob, day(3), alice);
  insTask.run(acmeProj, 'Set up CMS', 'Configure headless CMS and content models.', 'Todo', 'Medium', carol, day(7), alice);
  insTask.run(acmeProj, 'Migrate blog posts', 'Move existing posts into the new CMS.', 'Todo', 'Low', bob, day(-2), alice);
  insTask.run(acmeProj, 'Define brand colors', 'Finalize the color palette.', 'Done', 'Medium', carol, day(-5), alice);

  // ---- Company B: Globex (fully isolated from Acme) -----------------------
  const globex = insOrg.run('Globex Corp', 'GLOB-Q9K2').lastInsertRowid;
  const dave = insUser.run(globex, 'Dave Admin', 'admin@globex.com', hash('password123'), 'Admin').lastInsertRowid;
  const erin = insUser.run(globex, 'Erin Member', 'erin@globex.com', hash('password123'), 'Member').lastInsertRowid;

  const globexProj = insProject.run(globex, 'Mobile App Launch', 'Ship the v1 iOS & Android apps.', dave).lastInsertRowid;
  [dave, erin].forEach((u) => addMember.run(globexProj, u));
  insTask.run(globexProj, 'App store assets', 'Screenshots and copy for the listings.', 'Todo', 'High', erin, day(5), dave);
  insTask.run(globexProj, 'Beta testing', 'Run a closed TestFlight beta.', 'In Progress', 'Medium', dave, day(10), dave);
});

tx();
console.log('Seeded two companies:\n');
console.log('  Acme Inc   (join code ACME-7F3X)');
console.log('    Admin  -> admin@acme.com  / password123');
console.log('    Member -> bob@acme.com    / password123');
console.log('    Member -> carol@acme.com  / password123\n');
console.log('  Globex Corp (join code GLOB-Q9K2)');
console.log('    Admin  -> admin@globex.com / password123');
console.log('    Member -> erin@globex.com  / password123');
