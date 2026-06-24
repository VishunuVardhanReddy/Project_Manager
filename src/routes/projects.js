'use strict';

const express = require('express');
const db = require('../db');
const { authenticate } = require('../auth');
const { canAccessProject, canManageProject } = require('../access');
const v = require('../validate');

const router = express.Router();
router.use(authenticate);

function projectWithMeta(project) {
  const members = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role
       FROM project_members m JOIN users u ON u.id = m.user_id
       WHERE m.project_id = ? ORDER BY u.name`
    )
    .all(project.id);
  const owner = db
    .prepare('SELECT id, name, email FROM users WHERE id = ?')
    .get(project.owner_id);
  const counts = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'Done' THEN 1 ELSE 0 END) AS done
       FROM tasks WHERE project_id = ?`
    )
    .get(project.id);
  return {
    ...project,
    owner,
    members,
    task_count: counts.total || 0,
    done_count: counts.done || 0,
  };
}

// GET /api/projects — scoped to the caller's company. Admins see every project
// in their company; Members see only projects they own or belong to.
router.get('/', (req, res) => {
  let rows;
  if (req.user.role === 'Admin') {
    rows = db
      .prepare('SELECT * FROM projects WHERE org_id = ? ORDER BY created_at DESC')
      .all(req.user.org_id);
  } else {
    rows = db
      .prepare(
        `SELECT DISTINCT p.* FROM projects p
         LEFT JOIN project_members m ON m.project_id = p.id
         WHERE p.org_id = ? AND (p.owner_id = ? OR m.user_id = ?)
         ORDER BY p.created_at DESC`
      )
      .all(req.user.org_id, req.user.id, req.user.id);
  }
  res.json(rows.map(projectWithMeta));
});

// GET /api/projects/:id
router.get('/:id', (req, res, next) => {
  try {
    const id = v.intId(req.params.id, 'Project id');
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    if (!canAccessProject(req.user, id)) {
      return res.status(403).json({ error: 'You do not have access to this project' });
    }
    res.json(projectWithMeta(project));
  } catch (err) {
    next(err);
  }
});

// POST /api/projects — any authenticated user can create a project (and
// becomes its owner + first member).
router.post('/', (req, res, next) => {
  try {
    const name = v.str(req.body.name, 'Project name', { min: 2, max: 120 });
    const description = v.str(req.body.description, 'Description', {
      required: false,
      max: 2000,
    });
    const tx = db.transaction(() => {
      const info = db
        .prepare('INSERT INTO projects (org_id, name, description, owner_id) VALUES (?, ?, ?, ?)')
        .run(req.user.org_id, name, description, req.user.id);
      db.prepare(
        'INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)'
      ).run(info.lastInsertRowid, req.user.id);
      return info.lastInsertRowid;
    });
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(tx());
    res.status(201).json(projectWithMeta(project));
  } catch (err) {
    next(err);
  }
});

// PUT /api/projects/:id — owner or Admin.
router.put('/:id', (req, res, next) => {
  try {
    const id = v.intId(req.params.id, 'Project id');
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    if (!canManageProject(req.user, id)) {
      return res.status(403).json({ error: 'Only the owner or an Admin can edit this project' });
    }
    const name = v.str(req.body.name, 'Project name', { min: 2, max: 120 });
    const description = v.str(req.body.description, 'Description', {
      required: false,
      max: 2000,
    });
    db.prepare('UPDATE projects SET name = ?, description = ? WHERE id = ?').run(
      name,
      description,
      id
    );
    res.json(projectWithMeta(db.prepare('SELECT * FROM projects WHERE id = ?').get(id)));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/projects/:id — owner or Admin.
router.delete('/:id', (req, res, next) => {
  try {
    const id = v.intId(req.params.id, 'Project id');
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    if (!canManageProject(req.user, id)) {
      return res.status(403).json({ error: 'Only the owner or an Admin can delete this project' });
    }
    db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// POST /api/projects/:id/members — owner or Admin adds a team member.
router.post('/:id/members', (req, res, next) => {
  try {
    const id = v.intId(req.params.id, 'Project id');
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    if (!canManageProject(req.user, id)) {
      return res.status(403).json({ error: 'Only the owner or an Admin can manage members' });
    }
    const userId = v.intId(req.body.user_id, 'User id');
    const target = db.prepare('SELECT id, org_id FROM users WHERE id = ?').get(userId);
    if (!target || target.org_id !== req.user.org_id) {
      return res.status(404).json({ error: 'User not found in your company' });
    }
    db.prepare(
      'INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)'
    ).run(id, userId);
    res.status(201).json(projectWithMeta(project));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/projects/:id/members/:userId — owner or Admin removes a member.
router.delete('/:id/members/:userId', (req, res, next) => {
  try {
    const id = v.intId(req.params.id, 'Project id');
    const userId = v.intId(req.params.userId, 'User id');
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (!project) return res.status(404).json({ error: 'Project not found' });
    if (!canManageProject(req.user, id)) {
      return res.status(403).json({ error: 'Only the owner or an Admin can manage members' });
    }
    if (userId === project.owner_id) {
      return res.status(400).json({ error: 'The project owner cannot be removed' });
    }
    db.prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?').run(id, userId);
    res.json(projectWithMeta(project));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
