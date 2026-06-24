'use strict';

const express = require('express');
const db = require('../db');
const { authenticate } = require('../auth');
const { canAccessProject } = require('../access');
const v = require('../validate');

const STATUSES = ['Todo', 'In Progress', 'Done'];
const PRIORITIES = ['Low', 'Medium', 'High'];

const router = express.Router();
router.use(authenticate);

function taskWithMeta(task) {
  const assignee = task.assignee_id
    ? db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(task.assignee_id)
    : null;
  const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(task.project_id);
  return { ...task, assignee, project };
}

// Confirm the user may touch tasks in a given project.
function ensureProjectAccess(req, res, projectId) {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return null;
  }
  if (!canAccessProject(req.user, projectId)) {
    res.status(403).json({ error: 'You do not have access to this project' });
    return null;
  }
  return project;
}

// If an assignee is given, they must be a member (or owner) of the project.
function assigneeIsOnProject(projectId, userId) {
  const project = db.prepare('SELECT owner_id FROM projects WHERE id = ?').get(projectId);
  if (project && project.owner_id === userId) return true;
  return !!db
    .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
    .get(projectId, userId);
}

// GET /api/tasks — flexible filtering used by the dashboard & project views.
//   ?project_id= ?assignee_id= ?status= ?mine=true ?overdue=true
router.get('/', (req, res, next) => {
  try {
    const where = [];
    const params = [];

    if (req.query.project_id) {
      const pid = v.intId(req.query.project_id, 'Project id');
      if (!ensureProjectAccess(req, res, pid)) return;
      where.push('t.project_id = ?');
      params.push(pid);
    } else if (req.user.role === 'Admin') {
      // Admins see every task in their own company, but no further.
      where.push('t.project_id IN (SELECT id FROM projects WHERE org_id = ?)');
      params.push(req.user.org_id);
    } else {
      // Members see tasks only in projects they own or belong to (same company).
      where.push(`t.project_id IN (
        SELECT p.id FROM projects p
        LEFT JOIN project_members m ON m.project_id = p.id
        WHERE p.org_id = ? AND (p.owner_id = ? OR m.user_id = ?)
      )`);
      params.push(req.user.org_id, req.user.id, req.user.id);
    }

    if (req.query.mine === 'true') {
      where.push('t.assignee_id = ?');
      params.push(req.user.id);
    } else if (req.query.assignee_id) {
      where.push('t.assignee_id = ?');
      params.push(v.intId(req.query.assignee_id, 'Assignee id'));
    }

    if (req.query.status) {
      where.push('t.status = ?');
      params.push(v.oneOf(req.query.status, 'Status', STATUSES));
    }

    if (req.query.overdue === 'true') {
      where.push("t.due_date IS NOT NULL AND t.due_date < date('now') AND t.status != 'Done'");
    }

    const sql =
      'SELECT t.* FROM tasks t' +
      (where.length ? ' WHERE ' + where.join(' AND ') : '') +
      " ORDER BY CASE t.priority WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END," +
      ' t.due_date IS NULL, t.due_date, t.created_at DESC';

    res.json(db.prepare(sql).all(...params).map(taskWithMeta));
  } catch (err) {
    next(err);
  }
});

// POST /api/tasks — create a task in a project the user can access.
router.post('/', (req, res, next) => {
  try {
    const projectId = v.intId(req.body.project_id, 'Project id');
    if (!ensureProjectAccess(req, res, projectId)) return;

    const title = v.str(req.body.title, 'Title', { min: 2, max: 200 });
    const description = v.str(req.body.description, 'Description', { required: false, max: 5000 });
    const status = v.oneOf(req.body.status, 'Status', STATUSES, { required: false }) || 'Todo';
    const priority =
      v.oneOf(req.body.priority, 'Priority', PRIORITIES, { required: false }) || 'Medium';
    const dueDate = v.optionalDate(req.body.due_date, 'Due date');

    let assigneeId = null;
    if (req.body.assignee_id) {
      assigneeId = v.intId(req.body.assignee_id, 'Assignee id');
      if (!assigneeIsOnProject(projectId, assigneeId)) {
        return res.status(400).json({ error: 'Assignee must be a member of the project' });
      }
    }

    const info = db
      .prepare(
        `INSERT INTO tasks
          (project_id, title, description, status, priority, assignee_id, due_date, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(projectId, title, description, status, priority, assigneeId, dueDate, req.user.id);

    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(taskWithMeta(task));
  } catch (err) {
    next(err);
  }
});

// PUT /api/tasks/:id — full update. Members may always update tasks assigned to
// them; otherwise project access is required.
router.put('/:id', (req, res, next) => {
  try {
    const id = v.intId(req.params.id, 'Task id');
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    if (!canAccessProject(req.user, task.project_id) && task.assignee_id !== req.user.id) {
      return res.status(403).json({ error: 'You cannot edit this task' });
    }

    const title = v.str(req.body.title, 'Title', { min: 2, max: 200 });
    const description = v.str(req.body.description, 'Description', { required: false, max: 5000 });
    const status = v.oneOf(req.body.status, 'Status', STATUSES);
    const priority = v.oneOf(req.body.priority, 'Priority', PRIORITIES);
    const dueDate = v.optionalDate(req.body.due_date, 'Due date');

    let assigneeId = null;
    if (req.body.assignee_id) {
      assigneeId = v.intId(req.body.assignee_id, 'Assignee id');
      if (!assigneeIsOnProject(task.project_id, assigneeId)) {
        return res.status(400).json({ error: 'Assignee must be a member of the project' });
      }
    }

    db.prepare(
      `UPDATE tasks SET title = ?, description = ?, status = ?, priority = ?,
        assignee_id = ?, due_date = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(title, description, status, priority, assigneeId, dueDate, id);

    res.json(taskWithMeta(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id)));
  } catch (err) {
    next(err);
  }
});

// PATCH /api/tasks/:id/status — lightweight status change (drag-and-drop / dashboard).
router.patch('/:id/status', (req, res, next) => {
  try {
    const id = v.intId(req.params.id, 'Task id');
    const status = v.oneOf(req.body.status, 'Status', STATUSES);
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    if (!canAccessProject(req.user, task.project_id) && task.assignee_id !== req.user.id) {
      return res.status(403).json({ error: 'You cannot update this task' });
    }
    db.prepare("UPDATE tasks SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
      status,
      id
    );
    res.json(taskWithMeta(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id)));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/tasks/:id — project access required (Members can't delete unless
// they own/belong to the project's management scope; assignee-only can't delete).
router.delete('/:id', (req, res, next) => {
  try {
    const id = v.intId(req.params.id, 'Task id');
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
    if (!task) return res.status(404).json({ error: 'Task not found' });
    if (!canAccessProject(req.user, task.project_id)) {
      return res.status(403).json({ error: 'You cannot delete this task' });
    }
    db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

module.exports = router;
