'use strict';

const express = require('express');
const db = require('../db');
const { authenticate } = require('../auth');

const router = express.Router();
router.use(authenticate);

// GET /api/dashboard — aggregated stats scoped to what the user can see.
router.get('/', (req, res) => {
  const isAdmin = req.user.role === 'Admin';

  // Build the project-scope predicate once — always confined to the company.
  const scope = isAdmin
    ? 't.project_id IN (SELECT id FROM projects WHERE org_id = @org)'
    : `t.project_id IN (
        SELECT p.id FROM projects p
        LEFT JOIN project_members m ON m.project_id = p.id
        WHERE p.org_id = @org AND (p.owner_id = @uid OR m.user_id = @uid)
      )`;
  const bind = { uid: req.user.id, org: req.user.org_id };

  const statusRow = db
    .prepare(
      `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'Todo' THEN 1 ELSE 0 END)        AS todo,
        SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress,
        SUM(CASE WHEN status = 'Done' THEN 1 ELSE 0 END)        AS done,
        SUM(CASE WHEN due_date IS NOT NULL AND due_date < date('now') AND status != 'Done'
                 THEN 1 ELSE 0 END)                             AS overdue
       FROM tasks t WHERE ${scope}`
    )
    .get(bind);

  const projectCount = isAdmin
    ? db.prepare('SELECT COUNT(*) AS c FROM projects WHERE org_id = @org').get(bind).c
    : db
        .prepare(
          `SELECT COUNT(DISTINCT p.id) AS c FROM projects p
           LEFT JOIN project_members m ON m.project_id = p.id
           WHERE p.org_id = @org AND (p.owner_id = @uid OR m.user_id = @uid)`
        )
        .get(bind).c;

  const myTasks = db
    .prepare(
      `SELECT COUNT(*) AS c FROM tasks WHERE assignee_id = @uid AND status != 'Done'`
    )
    .get(bind).c;

  // A few upcoming/overdue tasks assigned to the user for the dashboard list.
  const myOpen = db
    .prepare(
      `SELECT t.*, p.name AS project_name FROM tasks t
       JOIN projects p ON p.id = t.project_id
       WHERE t.assignee_id = @uid AND t.status != 'Done'
       ORDER BY t.due_date IS NULL, t.due_date ASC LIMIT 8`
    )
    .all(bind);

  res.json({
    role: req.user.role,
    stats: {
      projects: projectCount,
      total: statusRow.total || 0,
      todo: statusRow.todo || 0,
      in_progress: statusRow.in_progress || 0,
      done: statusRow.done || 0,
      overdue: statusRow.overdue || 0,
      my_open_tasks: myTasks || 0,
    },
    my_open_tasks: myOpen,
  });
});

module.exports = router;
