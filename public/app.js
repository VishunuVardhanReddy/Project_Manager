'use strict';

/* ============================ State & helpers ============================ */
const State = {
  token: localStorage.getItem('tf_token') || null,
  user: JSON.parse(localStorage.getItem('tf_user') || 'null'),
  org: JSON.parse(localStorage.getItem('tf_org') || 'null'),
  view: 'dashboard',
};

const $ = (sel, root = document) => root.querySelector(sel);
const el = (html) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );

const statusClass = (s) =>
  ({ Todo: 's-todo', 'In Progress': 's-inprogress', Done: 's-done' }[s] || 's-todo');

function toast(msg, kind = 'ok') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast ${kind}`;
  setTimeout(() => t.classList.add('hidden'), 2600);
}

function isOverdue(task) {
  if (!task.due_date || task.status === 'Done') return false;
  return new Date(task.due_date) < new Date(new Date().toISOString().slice(0, 10));
}
const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';

/* ============================ API client ============================ */
async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (State.token) headers.Authorization = `Bearer ${State.token}`;
  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) {
    logout();
    throw new Error('Session expired — please log in again');
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

/* ============================ Auth ============================ */
function setSession(token, user, org) {
  State.token = token;
  State.user = user;
  localStorage.setItem('tf_token', token);
  localStorage.setItem('tf_user', JSON.stringify(user));
  if (org !== undefined) {
    State.org = org;
    localStorage.setItem('tf_org', JSON.stringify(org));
  }
}
function logout() {
  State.token = null;
  State.user = null;
  State.org = null;
  localStorage.removeItem('tf_token');
  localStorage.removeItem('tf_user');
  localStorage.removeItem('tf_org');
  showAuth();
}

function showAuth() {
  $('#app').classList.add('hidden');
  $('#invite-screen').classList.add('hidden');
  $('#auth-screen').classList.remove('hidden');
}
function showApp() {
  $('#auth-screen').classList.add('hidden');
  $('#invite-screen').classList.add('hidden');
  $('#app').classList.remove('hidden');
  const u = State.user;
  $('#user-name').textContent = u.name;
  $('#user-role').innerHTML = `<span class="badge role-${u.role}">${u.role}</span>`;
  $('#user-avatar').textContent = u.name.slice(0, 1).toUpperCase();
  if (State.org) {
    $('#org-name').innerHTML = `<span>Company</span>${esc(State.org.name)}`;
  }
  document.querySelectorAll('.admin-only').forEach((e) =>
    e.classList.toggle('hidden', u.role !== 'Admin')
  );
  navigate(State.view || 'dashboard');
}

/* ============================ Auth screen wiring ============================ */
document.querySelectorAll('.tab').forEach((tab) =>
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    const isLogin = tab.dataset.tab === 'login';
    $('#login-form').classList.toggle('hidden', !isLogin);
    $('#signup-form').classList.toggle('hidden', isLogin);
    $('#auth-error').classList.add('hidden');
  })
);

function authError(msg) {
  const e = $('#auth-error');
  e.textContent = msg;
  e.classList.remove('hidden');
}

// Signup sub-tabs: create a company vs. join one by code.
let signupMode = 'create';
document.querySelectorAll('.sub-tabs .tab').forEach((tab) =>
  tab.addEventListener('click', () => {
    signupMode = tab.dataset.mode;
    document.querySelectorAll('.sub-tabs .tab').forEach((t) =>
      t.classList.toggle('active', t === tab)
    );
    const creating = signupMode === 'create';
    $('[data-field="company"]').classList.toggle('hidden', !creating);
    $('[data-field="code"]').classList.toggle('hidden', creating);
    $('[data-hint="create"]').classList.toggle('hidden', !creating);
    $('[data-hint="join"]').classList.toggle('hidden', creating);
    $('#auth-error').classList.add('hidden');
  })
);

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    const data = await api('/auth/login', {
      method: 'POST',
      body: { email: f.email.value, password: f.password.value },
    });
    setSession(data.token, data.user, data.org);
    showApp();
  } catch (err) {
    authError(err.message);
  }
});

$('#signup-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const body = {
    mode: signupMode,
    name: f.name.value,
    email: f.email.value,
    password: f.password.value,
  };
  if (signupMode === 'create') {
    if (!f.company_name.value.trim()) return authError('Company name is required');
    body.company_name = f.company_name.value;
  } else {
    if (!f.join_code.value.trim()) return authError('Join code is required');
    body.join_code = f.join_code.value;
  }
  try {
    const data = await api('/auth/signup', { method: 'POST', body });
    setSession(data.token, data.user, data.org);
    showApp();
  } catch (err) {
    authError(err.message);
  }
});

$('#logout-btn').addEventListener('click', logout);

/* ============================ Router ============================ */
document.querySelectorAll('.nav-link').forEach((link) =>
  link.addEventListener('click', () => navigate(link.dataset.view))
);

function navigate(view, arg) {
  State.view = view;
  document.querySelectorAll('.nav-link').forEach((l) =>
    l.classList.toggle('active', l.dataset.view === view)
  );
  const map = {
    dashboard: renderDashboard,
    projects: renderProjects,
    project: () => renderProjectDetail(arg),
    mytasks: renderMyTasks,
    users: renderUsers,
    settings: renderSettings,
  };
  (map[view] || renderDashboard)();
}

const setView = (node) => {
  const v = $('#view');
  v.innerHTML = '';
  v.append(node);
};

/* ============================ Dashboard ============================ */
async function renderDashboard() {
  const data = await api('/dashboard');
  const s = data.stats;
  const wrap = el('<div></div>');
  wrap.append(
    el(`<div class="page-head"><div>
      <h2>Dashboard</h2>
      <p>Welcome back, ${esc(State.user.name)} — here's where things stand.</p>
    </div></div>`)
  );

  const stats = el('<div class="stat-grid"></div>');
  const cards = [
    ['Projects', s.projects, ''],
    ['Total Tasks', s.total, ''],
    ['To Do', s.todo, ''],
    ['In Progress', s.in_progress, 'accent-progress'],
    ['Done', s.done, 'accent-done'],
    ['Overdue', s.overdue, 'accent-overdue'],
  ];
  cards.forEach(([lbl, num, cls]) =>
    stats.append(el(`<div class="stat-card ${cls}"><div class="num">${num}</div><div class="lbl">${lbl}</div></div>`))
  );
  wrap.append(stats);

  // My open tasks list
  const card = el('<div class="card"></div>');
  card.append(el(`<div class="row-between" style="margin-bottom:12px"><h3 style="margin:0">My open tasks (${data.my_open_tasks.length})</h3></div>`));
  if (data.my_open_tasks.length === 0) {
    card.append(el('<div class="empty">No open tasks assigned to you. 🎉</div>'));
  } else {
    const table = el(`<table><thead><tr>
      <th>Task</th><th>Project</th><th>Priority</th><th>Status</th><th>Due</th>
    </tr></thead><tbody></tbody></table>`);
    const tb = $('tbody', table);
    data.my_open_tasks.forEach((t) => {
      tb.append(
        el(`<tr>
          <td>${esc(t.title)}</td>
          <td class="muted">${esc(t.project_name)}</td>
          <td><span class="badge p-${t.priority}">${t.priority}</span></td>
          <td><span class="badge ${statusClass(t.status)}">${t.status}</span></td>
          <td>${isOverdue(t) ? `<span class="overdue-pill">${fmtDate(t.due_date)} ⚠</span>` : fmtDate(t.due_date)}</td>
        </tr>`)
      );
    });
    card.append(table);
  }
  wrap.append(card);
  setView(wrap);
}

/* ============================ Projects list ============================ */
async function renderProjects() {
  const projects = await api('/projects');
  const wrap = el('<div></div>');
  const head = el(`<div class="page-head"><div>
    <h2>Projects</h2><p>${projects.length} project(s) you can access.</p>
  </div></div>`);
  const newBtn = el('<button class="btn btn-primary">+ New Project</button>');
  newBtn.addEventListener('click', () => openProjectModal());
  head.append(newBtn);
  wrap.append(head);

  if (projects.length === 0) {
    wrap.append(el('<div class="empty">No projects yet. Create your first one!</div>'));
  } else {
    const grid = el('<div class="grid grid-2"></div>');
    projects.forEach((p) => {
      const pct = p.task_count ? Math.round((p.done_count / p.task_count) * 100) : 0;
      const c = el(`<div class="card project-card">
        <h3>${esc(p.name)}</h3>
        <div class="desc">${esc(p.description) || '<span class="muted">No description</span>'}</div>
        <div class="progress"><span style="width:${pct}%"></span></div>
        <div class="project-meta">
          <span>👥 ${p.members.length} member(s)</span>
          <span>${p.done_count}/${p.task_count} done · ${pct}%</span>
        </div>
      </div>`);
      c.addEventListener('click', () => navigate('project', p.id));
      grid.append(c);
    });
    wrap.append(grid);
  }
  setView(wrap);
}

/* ============================ Project detail ============================ */
async function renderProjectDetail(projectId) {
  const [project, tasks, users] = await Promise.all([
    api(`/projects/${projectId}`),
    api(`/tasks?project_id=${projectId}`),
    api('/users'),
  ]);
  const me = State.user;
  const canManage = me.role === 'Admin' || project.owner.id === me.id;

  const wrap = el('<div></div>');
  const back = el('<button class="btn btn-ghost btn-sm" style="margin-bottom:14px">← Back to projects</button>');
  back.addEventListener('click', () => navigate('projects'));
  wrap.append(back);

  const head = el(`<div class="page-head"><div>
    <h2>${esc(project.name)}</h2>
    <p>${esc(project.description) || 'No description'} · Owner: ${esc(project.owner.name)}</p>
  </div></div>`);
  const actions = el('<div style="display:flex;gap:8px"></div>');
  const addTaskBtn = el('<button class="btn btn-primary">+ Add Task</button>');
  addTaskBtn.addEventListener('click', () => openTaskModal(project, users));
  actions.append(addTaskBtn);
  if (canManage) {
    const editBtn = el('<button class="btn">Edit</button>');
    editBtn.addEventListener('click', () => openProjectModal(project));
    const delBtn = el('<button class="btn btn-danger">Delete</button>');
    delBtn.addEventListener('click', async () => {
      if (!confirm('Delete this project and all its tasks?')) return;
      await api(`/projects/${project.id}`, { method: 'DELETE' });
      toast('Project deleted');
      navigate('projects');
    });
    actions.append(editBtn, delBtn);
  }
  head.append(actions);
  wrap.append(head);

  // Team members section
  const team = el('<div class="card" style="margin-bottom:20px"></div>');
  team.append(el('<div class="row-between" style="margin-bottom:12px"><h3 style="margin:0">Team</h3></div>'));
  const chips = el('<div class="chips"></div>');
  project.members.forEach((m) => {
    const chip = el(`<span class="chip">${esc(m.name)} <span class="muted">(${m.role})</span></span>`);
    if (canManage && m.id !== project.owner.id) {
      const x = el('<button title="Remove">×</button>');
      x.addEventListener('click', async () => {
        await api(`/projects/${project.id}/members/${m.id}`, { method: 'DELETE' });
        toast('Member removed');
        renderProjectDetail(projectId);
      });
      chip.append(x);
    }
    chips.append(chip);
  });
  team.append(chips);
  if (canManage) {
    const nonMembers = users.filter((u) => !project.members.some((m) => m.id === u.id));
    if (nonMembers.length) {
      const addRow = el('<div style="display:flex;gap:8px;margin-top:14px"></div>');
      const sel = el('<select style="flex:1"></select>');
      nonMembers.forEach((u) => sel.append(el(`<option value="${u.id}">${esc(u.name)} (${u.email})</option>`)));
      const addBtn = el('<button class="btn">+ Add member</button>');
      addBtn.addEventListener('click', async () => {
        await api(`/projects/${project.id}/members`, { method: 'POST', body: { user_id: Number(sel.value) } });
        toast('Member added');
        renderProjectDetail(projectId);
      });
      addRow.append(sel, addBtn);
      team.append(addRow);
    }
  }
  wrap.append(team);

  // Kanban board
  const board = el('<div class="kanban"></div>');
  ['Todo', 'In Progress', 'Done'].forEach((col) => {
    const items = tasks.filter((t) => t.status === col);
    const kcol = el(`<div class="kcol"><h4><span>${col}</span><span>${items.length}</span></h4></div>`);
    items.forEach((t) => {
      const card = el(`<div class="kcard">
        <div class="kt">${esc(t.title)}</div>
        <div class="km">
          <span class="badge p-${t.priority}">${t.priority}</span>
          <span>${t.assignee ? esc(t.assignee.name) : '<span class="muted">Unassigned</span>'}</span>
        </div>
        <div class="km" style="margin-top:6px">
          <span>${isOverdue(t) ? `<span class="overdue-pill">Due ${fmtDate(t.due_date)} ⚠</span>` : (t.due_date ? 'Due ' + fmtDate(t.due_date) : '')}</span>
        </div>
      </div>`);
      card.addEventListener('click', () => openTaskModal(project, users, t));
      kcol.append(card);
    });
    if (!items.length) kcol.append(el('<div class="muted" style="font-size:12px;padding:6px">No tasks</div>'));
    board.append(kcol);
  });
  wrap.append(board);
  setView(wrap);
}

/* ============================ My Tasks ============================ */
async function renderMyTasks() {
  const wrap = el('<div></div>');
  wrap.append(el('<div class="page-head"><div><h2>My Tasks</h2><p>Tasks assigned to you across all projects.</p></div></div>'));

  const toolbar = el('<div class="toolbar"></div>');
  const statusSel = el(`<select><option value="">All statuses</option>
    <option>Todo</option><option>In Progress</option><option>Done</option></select>`);
  const overdueChk = el('<label style="flex-direction:row;align-items:center;gap:6px;color:var(--text)"><input type="checkbox"/> Overdue only</label>');
  toolbar.append(statusSel, overdueChk);
  wrap.append(toolbar);

  const listHost = el('<div class="card"></div>');
  wrap.append(listHost);
  setView(wrap);

  async function load() {
    const params = new URLSearchParams({ mine: 'true' });
    if (statusSel.value) params.set('status', statusSel.value);
    if ($('input', overdueChk).checked) params.set('overdue', 'true');
    const tasks = await api(`/tasks?${params.toString()}`);
    listHost.innerHTML = '';
    if (!tasks.length) {
      listHost.append(el('<div class="empty">No matching tasks.</div>'));
      return;
    }
    const table = el(`<table><thead><tr>
      <th>Task</th><th>Project</th><th>Priority</th><th>Status</th><th>Due</th><th></th>
    </tr></thead><tbody></tbody></table>`);
    const tb = $('tbody', table);
    tasks.forEach((t) => {
      const tr = el(`<tr>
        <td>${esc(t.title)}</td>
        <td class="muted">${esc(t.project.name)}</td>
        <td><span class="badge p-${t.priority}">${t.priority}</span></td>
        <td></td>
        <td>${isOverdue(t) ? `<span class="overdue-pill">${fmtDate(t.due_date)} ⚠</span>` : fmtDate(t.due_date)}</td>
        <td></td>
      </tr>`);
      // Inline status changer
      const sel = el(`<select class="btn-sm"></select>`);
      ['Todo', 'In Progress', 'Done'].forEach((s) => {
        const o = el(`<option value="${s}">${s}</option>`);
        if (s === t.status) o.selected = true;
        sel.append(o);
      });
      sel.addEventListener('change', async () => {
        await api(`/tasks/${t.id}/status`, { method: 'PATCH', body: { status: sel.value } });
        toast('Status updated');
        load();
      });
      tr.children[3].append(sel);
      tb.append(tr);
    });
    listHost.append(table);
  }
  statusSel.addEventListener('change', load);
  $('input', overdueChk).addEventListener('change', load);
  load();
}

/* ============================ Users (Admin) ============================ */
async function renderUsers() {
  const users = await api('/users');
  const wrap = el('<div></div>');
  const head = el(`<div class="page-head"><div><h2>Team</h2><p>${esc(State.org?.name || 'Your company')} · ${users.length} member(s).</p></div></div>`);
  const addBtn = el('<button class="btn btn-primary">+ New User</button>');
  addBtn.addEventListener('click', () => openUserModal());
  head.append(addBtn);
  wrap.append(head);

  const card = el('<div class="card" style="margin-bottom:20px"></div>');
  card.append(el('<h3 style="margin:0 0 12px">Members</h3>'));
  const table = el(`<table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Joined</th><th></th></tr></thead><tbody></tbody></table>`);
  const tb = $('tbody', table);
  users.forEach((u) => {
    const tr = el(`<tr>
      <td>${esc(u.name)}</td><td class="muted">${esc(u.email)}</td>
      <td><span class="badge role-${u.role}">${u.role}</span></td>
      <td class="muted">${fmtDate(u.created_at)}</td><td></td>
    </tr>`);
    const sel = el(`<select class="btn-sm"></select>`);
    ['Member', 'Admin'].forEach((r) => {
      const o = el(`<option value="${r}">${r}</option>`);
      if (r === u.role) o.selected = true;
      sel.append(o);
    });
    sel.addEventListener('change', async () => {
      await api(`/users/${u.id}/role`, { method: 'PATCH', body: { role: sel.value } });
      toast('Role updated');
      if (u.id === State.user.id) {
        setSession(State.token, { ...State.user, role: sel.value });
        showApp();
      }
    });
    tr.children[4].append(sel);
    tb.append(tr);
  });
  card.append(table);
  wrap.append(card);

  // Invitations section
  const invCard = el('<div class="card"></div>');
  invCard.append(el('<div class="row-between" style="margin-bottom:14px"><h3 style="margin:0">Email invitations</h3></div>'));

  const form = el('<div class="toolbar" style="margin-bottom:18px"></div>');
  const emailInput = el('<input type="email" placeholder="teammate@company.com" style="flex:1;min-width:220px" />');
  const roleSel = el('<select><option>Member</option><option>Admin</option></select>');
  const sendBtn = el('<button class="btn btn-primary">Send invite</button>');
  form.append(emailInput, roleSel, sendBtn);
  invCard.append(form);

  const invList = el('<div></div>');
  invCard.append(invList);
  wrap.append(invCard);
  setView(wrap);

  async function loadInvites() {
    const invites = await api('/invitations');
    invList.innerHTML = '';
    if (!invites.length) {
      invList.append(el('<div class="muted" style="padding:8px">No invitations yet.</div>'));
      return;
    }
    const t = el(`<table><thead><tr><th>Email</th><th>Role</th><th>Status</th><th>Sent</th><th></th></tr></thead><tbody></tbody></table>`);
    const tb = $('tbody', t);
    invites.forEach((inv) => {
      const tr = el(`<tr>
        <td>${esc(inv.email)}</td>
        <td><span class="badge role-${inv.role}">${inv.role}</span></td>
        <td><span class="badge ${inv.status === 'accepted' ? 's-done' : inv.status === 'revoked' ? 's-todo' : 's-inprogress'}">${inv.status}</span></td>
        <td class="muted">${fmtDate(inv.created_at)}</td>
        <td></td>
      </tr>`);
      const actions = el('<div style="display:flex;gap:6px;justify-content:flex-end"></div>');
      if (inv.status === 'pending') {
        const copy = el('<button class="btn btn-sm">Copy link</button>');
        copy.addEventListener('click', () => {
          navigator.clipboard?.writeText(inv.accept_url);
          toast('Invite link copied');
        });
        const revoke = el('<button class="btn btn-sm btn-danger">Revoke</button>');
        revoke.addEventListener('click', async () => {
          if (!confirm(`Revoke the invite for ${inv.email}?`)) return;
          await api(`/invitations/${inv.id}`, { method: 'DELETE' });
          toast('Invitation revoked');
          loadInvites();
        });
        actions.append(copy, revoke);
      }
      tr.children[4].append(actions);
      tb.append(tr);
    });
    invList.append(t);
  }

  sendBtn.addEventListener('click', async () => {
    if (!emailInput.value.trim()) return toast('Enter an email address', 'err');
    try {
      const inv = await api('/invitations', {
        method: 'POST',
        body: { email: emailInput.value, role: roleSel.value },
      });
      emailInput.value = '';
      toast('Invitation sent');
      if (inv.accept_url) {
        navigator.clipboard?.writeText(inv.accept_url);
        toast('Invite link copied to clipboard');
      }
      loadInvites();
    } catch (err) {
      toast(err.message, 'err');
    }
  });
  loadInvites();
}

/* ============================ Settings (Admin) ============================ */
async function renderSettings() {
  const org = await api('/org');
  const wrap = el('<div></div>');
  wrap.append(el('<div class="page-head"><div><h2>Company Settings</h2><p>Manage your company profile and join code.</p></div></div>'));

  // Rename company
  const nameCard = el('<div class="card" style="margin-bottom:20px"></div>');
  nameCard.append(el('<h3 style="margin:0 0 12px">Company name</h3>'));
  const row = el('<div style="display:flex;gap:10px"></div>');
  const nameInput = el(`<input style="flex:1" value="${esc(org.name)}" />`);
  const saveBtn = el('<button class="btn btn-primary">Save</button>');
  saveBtn.addEventListener('click', async () => {
    try {
      const updated = await api('/org', { method: 'PATCH', body: { name: nameInput.value } });
      setSession(State.token, State.user, { ...State.org, ...updated });
      $('#org-name').innerHTML = `<span>Company</span>${esc(updated.name)}`;
      toast('Company renamed');
    } catch (err) {
      toast(err.message, 'err');
    }
  });
  row.append(nameInput, saveBtn);
  nameCard.append(row);
  wrap.append(nameCard);

  // Join code + rotate
  const codeCard = el('<div class="card"></div>');
  codeCard.append(el('<h3 style="margin:0 0 6px">Join code</h3>'));
  codeCard.append(el('<div class="muted" style="margin-bottom:12px">Anyone with this code can self-join your company as a Member from the signup screen. Rotating it invalidates the old code.</div>'));
  const box = el(`<div class="code-box"><code id="jc">${esc(org.join_code)}</code></div>`);
  const copyBtn = el('<button class="btn btn-sm">Copy</button>');
  copyBtn.addEventListener('click', () => {
    navigator.clipboard?.writeText($('#jc').textContent);
    toast('Join code copied');
  });
  const rotateBtn = el('<button class="btn btn-sm">Rotate</button>');
  rotateBtn.addEventListener('click', async () => {
    if (!confirm('Rotate the join code? The current code will stop working.')) return;
    const updated = await api('/org/rotate-code', { method: 'POST' });
    $('#jc').textContent = updated.join_code;
    setSession(State.token, State.user, { ...State.org, join_code: updated.join_code });
    toast('Join code rotated');
  });
  box.append(copyBtn, rotateBtn);
  codeCard.append(box);
  wrap.append(codeCard);
  setView(wrap);
}

/* ============================ Modals ============================ */
function openModal({ title, bodyNodes, onSubmit, submitLabel = 'Save' }) {
  const overlay = el('<div class="modal-overlay"></div>');
  const modal = el(`<div class="modal">
    <div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn">×</button></div>
    <form><div class="modal-body"></div>
    <div class="modal-foot">
      <button type="button" class="btn btn-ghost" data-cancel>Cancel</button>
      <button type="submit" class="btn btn-primary">${esc(submitLabel)}</button>
    </div></form>
  </div>`);
  $('.modal-body', modal).append(...bodyNodes);
  const close = () => overlay.remove();
  $('.icon-btn', modal).addEventListener('click', close);
  $('[data-cancel]', modal).addEventListener('click', close);
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  $('form', modal).addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await onSubmit();
      close();
    } catch (err) {
      toast(err.message, 'err');
    }
  });
  overlay.append(modal);
  $('#modal-root').append(overlay);
}

function field(label, input) {
  const l = el(`<label>${esc(label)}</label>`);
  l.append(input);
  return l;
}

function openProjectModal(project = null) {
  const name = el(`<input required value="${esc(project?.name || '')}" />`);
  const desc = el(`<textarea rows="3">${esc(project?.description || '')}</textarea>`);
  openModal({
    title: project ? 'Edit Project' : 'New Project',
    submitLabel: project ? 'Save changes' : 'Create project',
    bodyNodes: [field('Project name', name), field('Description', desc)],
    onSubmit: async () => {
      const body = { name: name.value, description: desc.value };
      if (project) {
        await api(`/projects/${project.id}`, { method: 'PUT', body });
        toast('Project updated');
        renderProjectDetail(project.id);
      } else {
        const p = await api('/projects', { method: 'POST', body });
        toast('Project created');
        navigate('project', p.id);
      }
    },
  });
}

function openTaskModal(project, users, task = null) {
  const title = el(`<input required value="${esc(task?.title || '')}" />`);
  const desc = el(`<textarea rows="3">${esc(task?.description || '')}</textarea>`);
  const status = el(`<select>${['Todo', 'In Progress', 'Done']
    .map((s) => `<option ${task?.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>`);
  const priority = el(`<select>${['Low', 'Medium', 'High']
    .map((p) => `<option ${(task?.priority || 'Medium') === p ? 'selected' : ''}>${p}</option>`).join('')}</select>`);
  const members = project.members;
  const assignee = el(`<select><option value="">Unassigned</option>${members
    .map((m) => `<option value="${m.id}" ${task?.assignee?.id === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>`);
  const due = el(`<input type="date" value="${task?.due_date ? task.due_date.slice(0, 10) : ''}" />`);

  const row1 = el('<div class="form-row"></div>');
  row1.append(field('Status', status), field('Priority', priority));
  const row2 = el('<div class="form-row"></div>');
  row2.append(field('Assignee', assignee), field('Due date', due));

  const bodyNodes = [field('Title', title), field('Description', desc), row1, row2];

  const submit = async () => {
    const body = {
      project_id: project.id,
      title: title.value,
      description: desc.value,
      status: status.value,
      priority: priority.value,
      assignee_id: assignee.value ? Number(assignee.value) : null,
      due_date: due.value || null,
    };
    if (task) {
      await api(`/tasks/${task.id}`, { method: 'PUT', body });
      toast('Task updated');
    } else {
      await api('/tasks', { method: 'POST', body });
      toast('Task created');
    }
    renderProjectDetail(project.id);
  };

  openModal({
    title: task ? 'Edit Task' : 'New Task',
    submitLabel: task ? 'Save changes' : 'Create task',
    bodyNodes,
    onSubmit: submit,
  });

  // Allow deleting from the edit modal.
  if (task) {
    const foot = document.querySelector('#modal-root .modal-foot');
    const delBtn = el('<button type="button" class="btn btn-danger" style="margin-right:auto">Delete</button>');
    delBtn.addEventListener('click', async () => {
      if (!confirm('Delete this task?')) return;
      try {
        await api(`/tasks/${task.id}`, { method: 'DELETE' });
        toast('Task deleted');
        document.querySelector('.modal-overlay').remove();
        renderProjectDetail(project.id);
      } catch (err) {
        toast(err.message, 'err');
      }
    });
    foot.prepend(delBtn);
  }
}

function openUserModal() {
  const name = el('<input required />');
  const email = el('<input type="email" required />');
  const password = el('<input type="password" minlength="6" required />');
  const role = el('<select><option>Member</option><option>Admin</option></select>');
  openModal({
    title: 'New User',
    submitLabel: 'Create user',
    bodyNodes: [field('Full name', name), field('Email', email), field('Password', password), field('Role', role)],
    onSubmit: async () => {
      await api('/users', {
        method: 'POST',
        body: { name: name.value, email: email.value, password: password.value, role: role.value },
      });
      toast('User created');
      renderUsers();
    },
  });
}

/* ============================ Invite accept screen ============================ */
function showInvite() {
  $('#auth-screen').classList.add('hidden');
  $('#app').classList.add('hidden');
  $('#invite-screen').classList.remove('hidden');
}

async function renderInviteScreen(token) {
  showInvite();
  const body = $('#invite-body');
  body.innerHTML = '<p class="auth-sub">Loading invitation…</p>';
  let invite;
  try {
    invite = await api(`/invitations/token/${token}`);
  } catch (err) {
    body.innerHTML = `<p class="auth-sub">${esc(err.message)}</p>`;
    const back = el('<button class="btn btn-primary btn-block">Go to login</button>');
    back.addEventListener('click', goToLogin);
    body.append(back);
    return;
  }

  body.innerHTML = `<p class="auth-sub">You've been invited to join
    <strong>${esc(invite.company_name)}</strong> as <strong>${esc(invite.role)}</strong>.</p>`;
  const form = el('<form class="auth-form"></form>');
  const emailLbl = el(`<label>Email<input value="${esc(invite.email)}" disabled /></label>`);
  const nameInput = el('<input type="text" required placeholder="Jane Doe" />');
  const pwInput = el('<input type="password" required minlength="6" placeholder="Choose a password (min 6)" />');
  const submit = el('<button type="submit" class="btn btn-primary btn-block">Accept & join</button>');
  const errBox = el('<div class="error-banner hidden"></div>');
  form.append(emailLbl, field('Full name', nameInput), field('Password', pwInput), submit, errBox);
  body.append(form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    try {
      const data = await api(`/invitations/token/${token}/accept`, {
        method: 'POST',
        body: { name: nameInput.value, password: pwInput.value },
      });
      setSession(data.token, data.user, data.org);
      history.replaceState(null, '', '/');
      showApp();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    }
  });
}

function goToLogin() {
  history.replaceState(null, '', '/');
  showAuth();
}

/* ============================ Boot ============================ */
(async function boot() {
  // Invite acceptance links: /invite/<token>
  const inviteMatch = location.pathname.match(/^\/invite\/([A-Za-z0-9]+)$/);
  if (inviteMatch) {
    await renderInviteScreen(inviteMatch[1]);
    return;
  }

  if (State.token) {
    try {
      const { user, org } = await api('/auth/me');
      setSession(State.token, user, org);
      showApp();
      return;
    } catch {
      logout();
    }
  }
  showAuth();
})();
