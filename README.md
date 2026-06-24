# TaskFlow — Project & Task Management

A full-stack, **multi-tenant** web app where multiple companies each run their
own isolated workspace — creating projects, assigning tasks, and tracking
progress with **role-based access control** (Admin / Member).

## Features

- **Multi-tenancy** — every company is an isolated tenant. Users, projects and
  tasks are scoped to a company; no company can see another's data.
- **Onboarding, two ways**
  - **Self-service join code** — at signup you either **create a company**
    (becoming its Admin and receiving a shareable join code) or **join an
    existing company** with its join code (becoming a Member).
  - **Email invitations** — an Admin invites a specific email with a chosen
    role; an invite link is generated and emailed. The invitee opens the link,
    sets their name & password, and joins that company with the assigned role.
    Invites can be revoked while pending.
- **Company settings** (Admin) — rename the company and rotate the join code
  (which invalidates the old one).
- **Authentication** — signup & login with hashed passwords (bcrypt) and JWT sessions.
- **Projects & teams** — create projects, add/remove team members.
- **Tasks** — create, assign, prioritize, set due dates, and track status
  (Todo → In Progress → Done) on a Kanban board.
- **Dashboard** — totals by status, overdue count, and your open tasks.
- **Role-based access control** (scoped to each company)
  - **Admin** — full access to every project *in their company*, plus the Team
    page to create users, change roles, and share the join code. A company can
    have **multiple Admins**.
  - **Member** — sees only projects they own or belong to; can manage their
    own projects and update tasks assigned to them.
- **REST API + SQL database** (SQLite) with validation, relationships, and
  cascading deletes.

## Tech stack

| Layer    | Choice                                            |
|----------|---------------------------------------------------|
| Backend  | Node.js, Express                                  |
| Database | SQLite via `better-sqlite3` (SQL, relational)     |
| Auth     | JWT (`jsonwebtoken`) + `bcryptjs`                 |
| Frontend | Vanilla JS SPA (no build step), served by Express |

## Getting started

```bash
npm install          # install dependencies
npm run seed         # (optional) load demo users, project & tasks
npm start            # start the server
```

Then open <http://localhost:3000>.

### Demo data (after `npm run seed`)

Two fully isolated companies are created so you can see tenant separation:

**Acme Inc** — join code `ACME-7F3X`

| Role   | Email           | Password    |
|--------|-----------------|-------------|
| Admin  | admin@acme.com  | password123 |
| Member | bob@acme.com    | password123 |
| Member | carol@acme.com  | password123 |

**Globex Corp** — join code `GLOB-Q9K2`

| Role   | Email             | Password    |
|--------|-------------------|-------------|
| Admin  | admin@globex.com  | password123 |
| Member | erin@globex.com   | password123 |

> Log in as an Acme user and a Globex user side by side — neither can see the
> other's projects, tasks, or people.

> Without seeding, sign up and choose **Create a company** to start a fresh
> tenant (you become its Admin); others join it with the code shown on your
> Team page.

## Configuration

Copy `.env.example` to `.env` to override `PORT`, `JWT_SECRET`,
`JWT_EXPIRES_IN`, `DB_PATH`, or `APP_URL` (base URL used in invite links).

### Sending real invite emails

Out of the box there is no SMTP server, so invitations are "delivered" by
logging the link to the **server console**, and the link is also shown in the
UI (and copied to the Admin's clipboard) so it can be shared manually. To send
real email, implement the transport in `src/mailer.js` (`deliver()`) — e.g.
with `nodemailer` — and set `APP_URL` so links point at your deployed host.

## REST API

All `/api` routes except signup/login require an `Authorization: Bearer <token>` header.

### Auth
| Method | Path               | Description                                  |
|--------|--------------------|----------------------------------------------|
| POST   | `/api/auth/signup` | Register — see modes below; returns token, user, org |
| POST   | `/api/auth/login`  | Log in, returns token + user + org           |
| GET    | `/api/auth/me`     | Current user + company                        |

`POST /api/auth/signup` takes one of two modes:

```jsonc
// Create a new company (you become its Admin)
{ "mode": "create", "name": "Jane Doe", "email": "jane@acme.com",
  "password": "secret123", "company_name": "Acme Inc" }

// Join an existing company by code (you become a Member)
{ "mode": "join", "name": "John Roe", "email": "john@acme.com",
  "password": "secret123", "join_code": "ACME-7F3X" }
```

The `join_code` is only returned to Admins (via login / `me`), shown on the
Team page to share with teammates.

### Users (Admin for writes)
| Method | Path                   | Description                  |
|--------|------------------------|------------------------------|
| GET    | `/api/users`           | List users in your company   |
| POST   | `/api/users`           | Create user with role (Admin)|
| PATCH  | `/api/users/:id/role`  | Change a user's role (Admin) |

### Company (org settings)
| Method | Path                   | Description                                |
|--------|------------------------|--------------------------------------------|
| GET    | `/api/org`             | Your company (Admins also get `join_code`) |
| PATCH  | `/api/org`             | Rename the company (Admin)                 |
| POST   | `/api/org/rotate-code` | Generate a new join code (Admin)           |

### Invitations
| Method | Path                                      | Description                              |
|--------|-------------------------------------------|------------------------------------------|
| GET    | `/api/invitations`                        | List your company's invites (Admin)      |
| POST   | `/api/invitations`                        | Invite `{ email, role }`, sends link (Admin) |
| DELETE | `/api/invitations/:id`                     | Revoke a pending invite (Admin)          |
| GET    | `/api/invitations/token/:token`           | Public — preview an invite               |
| POST   | `/api/invitations/token/:token/accept`    | Public — accept `{ name, password }`, auto-logs in |

### Projects
| Method | Path                                  | Description                       |
|--------|---------------------------------------|-----------------------------------|
| GET    | `/api/projects`                       | List accessible projects          |
| POST   | `/api/projects`                       | Create project (you become owner) |
| GET    | `/api/projects/:id`                   | Project detail + members + counts |
| PUT    | `/api/projects/:id`                   | Update (owner/Admin)              |
| DELETE | `/api/projects/:id`                   | Delete (owner/Admin)              |
| POST   | `/api/projects/:id/members`           | Add member (owner/Admin)          |
| DELETE | `/api/projects/:id/members/:userId`   | Remove member (owner/Admin)       |

### Tasks
| Method | Path                      | Description                                            |
|--------|---------------------------|-------------------------------------------------------|
| GET    | `/api/tasks`              | Filter by `project_id`, `assignee_id`, `status`, `mine`, `overdue` |
| POST   | `/api/tasks`             | Create task in an accessible project                  |
| PUT    | `/api/tasks/:id`         | Full update                                           |
| PATCH  | `/api/tasks/:id/status`  | Quick status change                                  |
| DELETE | `/api/tasks/:id`         | Delete                                               |

### Dashboard
| Method | Path             | Description                          |
|--------|------------------|--------------------------------------|
| GET    | `/api/dashboard` | Aggregated stats scoped to the user  |

## Data model

```
organizations (1) ──< users
organizations (1) ──< projects
organizations (1) ──< invitations
users (1) ──< projects (owner)
users (M) ──< project_members >── (M) projects
projects (1) ──< tasks >── (assignee) users
```

Every `user` and `project` carries an `org_id`; all queries are filtered by the
caller's company, so tenants are isolated. Foreign keys enforce relationships;
deleting an organization cascades to its users, projects, memberships and tasks,
and deleting a project cascades to its tasks and memberships.
