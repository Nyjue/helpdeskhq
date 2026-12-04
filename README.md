# HelpDeskHQ

![CI/CD](https://github.com/Nyjue/helpdeskhq/actions/workflows/ci.yml/badge.svg)

A lightweight IT help desk ticket tracker for small teams that can't justify tools like ServiceNow or Jira Service Management. Users submit tickets and track their status. Technicians work a prioritized queue, assign tickets to themselves, and update status. AI triage suggests a category and urgency for every new ticket.

**Live app:** https://helpdeskhq.onrender.com
**Jira:** https://nyjue.atlassian.net/jira/software/projects/HEL/boards/35/backlog

![Technician queue](docs/screenshots/queue.png)

---

## Features

| Feature | Who | Details |
|---|---|---|
| Accounts + roles | Everyone | Register and log in (JWT). Roles: requester, technician, manager |
| Submit tickets | Requesters | Title, description, category, and urgency, with field-level validation |
| AI triage | Requesters | "Suggest category & urgency" fills both fields. Uses an AI model if `AI_API_KEY` is set, otherwise keyword rules |
| My tickets | Requesters | Your own tickets, newest first, with live status and assignee |
| Queue | Technicians / managers | All unresolved tickets, most urgent first, then oldest first |
| Update tickets | Technicians / managers | Change status, assign to yourself, or unassign |

## Tech Stack

| Layer | Tech |
|---|---|
| Frontend | React 19 + Vite |
| Backend | Node.js 22, Express 5 |
| Database | SQLite via Sequelize ORM |
| Auth | JSON Web Tokens + bcrypt password hashing |
| Testing | Jest + Supertest (in-memory SQLite) |
| CI/CD | GitHub Actions → Render deploy hook |
| Hosting | Render (one web service serves the API and the React build) |

---

## Getting Started

### Prerequisites
- Node.js 20 or newer (`node -v`)
- npm

### Run it locally
```bash
git clone https://github.com/Nyjue/helpdeskhq.git
cd helpdeskhq
npm install                    # backend dependencies
npm install --prefix client    # frontend dependencies
npm run setup                  # creates the database + demo accounts
```

Then start both halves in two terminals:
```bash
npm run dev:server   # API on http://localhost:3000
npm run dev:client   # React app on http://localhost:5173 (proxies /api to the server)
```

### Demo accounts
All use the password `HelpDesk123!`.

| Role | Email |
|---|---|
| Technician | tech@helpdeskhq.dev |
| Manager | manager@helpdeskhq.dev |
| Requester | requester@helpdeskhq.dev |

### Environment variables
| Variable | Required | Default | Purpose |
|---|---|---|---|
| `JWT_SECRET` | In production | dev secret | Signs login tokens. The app refuses to start in production without it |
| `PORT` | No | 3000 | Server port |
| `DB_STORAGE` | No | `data/helpdeskhq.sqlite` | SQLite file location |
| `AI_API_KEY` | No | none | Turns on the AI triage strategy. Without it, keyword triage is used |
| `SEED_DEMO_USERS` | No | true | Set to `false` to skip creating demo accounts |
| `DEMO_PASSWORD` | No | `HelpDesk123!` | Password for the demo accounts |

### Scripts
| Command | What it does |
|---|---|
| `npm test` | Runs all tests |
| `npm run test:coverage` | Tests + coverage report |
| `npm run build` | Builds the React app into `client/dist` |
| `npm start` | Production server (API + built React app) |

---

## Architecture

```
React (client/src)  ──fetch /api──▶  Express app (server/app.js)
                                       │
                         middleware: authenticate → requireRole → errorHandler
                                       │
                         routes/      HTTP only: read request, send JSON
                                       │
                         services/    business rules: validation, permissions,
                                       │            queue order, AI triage
                         models/      Sequelize models (User, Ticket) → SQLite
```

- **Routes** stay thin. They read the request, call a service, and send JSON.
- **Services** hold every business rule, so the rules can be unit tested without HTTP.
- **Models** define the data: one User submits many Tickets, and one technician can be assigned many Tickets.
- **Errors**: services throw an `HttpError(status, message, fields)`. One error-handling middleware turns every error into the same JSON shape: `{ "error": "...", "fields": { ... } }`.
- In production, Express also serves the built React app, so the whole thing deploys as one service on one URL.

### API
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/health` | none | Health check (Render uses it) |
| POST | `/api/auth/register` | none | Create a requester account |
| POST | `/api/auth/login` | none | Returns a JWT |
| GET | `/api/auth/me` | any user | Current user |
| POST | `/api/tickets` | any user | Submit a ticket |
| POST | `/api/tickets/triage` | any user | AI suggestion `{ category, priority, source }` |
| GET | `/api/tickets/mine` | any user | Your tickets |
| GET | `/api/tickets/queue` | staff | Unresolved tickets, most urgent first |
| GET | `/api/tickets/:id` | owner or staff | One ticket |
| PATCH | `/api/tickets/:id` | staff | Update `{ status?, assigneeId? }` |

---

## Design Patterns

### 1. Strategy: AI triage (`server/services/triageService.js`)
Every triage strategy has the same interface, `suggest({ title, description }) → { category, priority }`. There are two:
- **`aiStrategy`** asks an AI model and only accepts answers that match the app's real categories and priorities.
- **`keywordStrategy`** uses whole-word keyword rules. It needs no API key and never fails.

`createTriageService({ primary, fallback })` runs the primary strategy and falls back to keywords if it throws.

**Why:** AI is useful but unreliable. It can be down, slow, unconfigured, or return junk. With Strategy, the rest of the app calls `triage()` and never knows which strategy answered. The AI can't break ticket submission, the app still works with no API key, and tests swap in fake strategies without calling the internet.

### 2. Chain of Responsibility: middleware (`server/middleware/`)
Each protected request passes through a chain: `authenticate` → `requireRole(...)` → route handler → `errorHandler`. Each link either handles the request (rejects with 401/403, or sends an error response) or passes it on with `next()`.

**Why:** login checks, permission checks, and error formatting live in exactly one place each, instead of being copied into every route. Adding a new staff-only route is one line: `requireRole('technician', 'manager')`.

### 3. Factory: `createApp()` (`server/app.js`)
`createApp()` builds and returns a fully configured Express app without starting a server. `server/index.js` calls it and listens on a port. Tests call it and hand it to Supertest.

**Why:** every test file gets a fresh app with its own in-memory database. Tests never fight over a port or share state.

The code is also organized as a **layered architecture** (routes → services → models), described above.

---

## Testing

```bash
npm test
npm run test:coverage
```

**81 tests across 5 suites, about 97% line coverage.** Each test file runs against its own throwaway in-memory SQLite database (`tests/setup.js`), so tests never touch real data.

| Suite | Type | Covers |
|---|---|---|
| `services.unit.test.js` | Unit | Validation, queue sorting, roles |
| `triage.unit.test.js` | Unit | Keyword rules, AI strategy (with a fake `fetch`), fallback, update validation |
| `auth.api.test.js` | Integration | Register, login, `/me`, bad tokens |
| `tickets.api.test.js` | Integration | Submit, my tickets, queue, ownership rules |
| `tickets.update.api.test.js` | Integration | Status and assignment updates, triage endpoint |

Error handling is tested throughout: missing or invalid fields return **400** with per-field messages, no token returns **401**, the wrong role returns **403**, a missing or someone else's ticket returns **404**, and invalid JSON returns **400**.

---

## CI/CD

The workflow lives in `.github/workflows/ci.yml`.

1. **On every pull request**, GitHub Actions installs dependencies, runs the full test suite, and builds the React app. A red check means the PR shouldn't be merged.
2. **On every push to `main`**, the same tests run. Only if they pass does the `deploy` job call Render's deploy hook, and Render then rebuilds and redeploys the live app.

Render's own auto-deploy is turned off, so **broken code can't reach production**. A failing test stops the deploy.

**Setup** (one time):
1. Render → your service → Settings → copy the **Deploy Hook** URL, and set Auto-Deploy to **Off**.
2. GitHub → repo → Settings → Secrets and variables → Actions → New secret named `RENDER_DEPLOY_HOOK`, with the hook URL as its value.

---

## Monitoring & Error Handling
- `GET /api/health` returns `{ "status": "ok" }`. Render pings it and restarts the service if it fails.
- Unexpected server errors are logged with `console.error` (visible in Render → Logs), and users get a friendly 500 message instead of a stack trace.
- AI triage failures are logged as warnings, and the user automatically gets a keyword suggestion instead.

---

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| Tickets disappear after a deploy | Render's free plan has no persistent disk, so the SQLite file resets on each deploy | Expected on the free plan. Demo accounts are re-created on startup. For real use, add a Render disk and point `DB_STORAGE` at it |
| First page load takes 30–60 seconds | Free Render services sleep after 15 minutes idle | Wait for it to wake up. This is normal on the free plan |
| `JWT_SECRET must be set when NODE_ENV=production` | Missing secret in production | Add `JWT_SECRET` in Render → Environment (the blueprint generates one) |
| `sqlite3` build errors on install | Native module didn't match the Node version | Use Node 20+, delete `node_modules`, run `npm install` again |
| React app shows "Cannot reach the server" locally | API isn't running | Start `npm run dev:server` in a second terminal |
| "Your session has expired" | JWTs last 8 hours | Log in again |
| Suggestions always say "from keywords" | No `AI_API_KEY` set, or the AI call failed | Set `AI_API_KEY` and check Render logs for a triage warning |
| Deploy job fails with "RENDER_DEPLOY_HOOK secret is not set" | Missing GitHub secret | See CI/CD setup above |
| Tests fail locally but pass in CI | Old dependencies | Run `npm ci` to install exactly what's in `package-lock.json` |

**Debugging tips**
- Run one test file: `npx jest tests/tickets.update.api.test.js`
- Run tests matching a name: `npx jest -t "assigns"`
- Check the API directly: `curl http://localhost:3000/api/health`
- Look at the database: open `data/helpdeskhq.sqlite` in DB Browser for SQLite

---

## Project Management
Built over three sprints, tracked in [Jira](https://nyjue.atlassian.net/jira/software/projects/HEL/boards/35/backlog).
- **Sprint 1 (MVP):** accounts and roles, ticket submission, my tickets, technician queue, deploy
- **Sprint 2:** test suite and deployment fixes
- **Sprint 3:** technician status and assignment updates, AI triage (Strategy pattern), CI/CD pipeline, documentation

## Author
Nyjuel Bennett: Newberry College, Computer Science
