'use strict';

const db = require('./db');

// Tenant isolation: a project must belong to the user's organization before any
// other check applies. Within that org, Admins can access every project; other
// users must be the owner or an explicit member.
function canAccessProject(user, projectId) {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project || project.org_id !== user.org_id) return false;
  if (user.role === 'Admin') return true;
  if (project.owner_id === user.id) return true;
  return !!db
    .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
    .get(projectId, user.id);
}

// Who may manage (edit/delete) a project or its membership: an Admin of the same
// org, or the project owner.
function canManageProject(user, projectId) {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project || project.org_id !== user.org_id) return false;
  return user.role === 'Admin' || project.owner_id === user.id;
}

module.exports = { canAccessProject, canManageProject };
