// Integration tests for Sprint 3: technicians update status and assignment
// (PATCH /api/tickets/:id), including role rules and bad input.

const request = require('supertest');
const sequelize = require('../server/db');
const { createApp } = require('../server/app');
const { createUser, auth, validTicket } = require('./helpers');

const app = createApp();
let alice; // requester
let tech; // technician
let ticketId;

beforeAll(async () => {
  await sequelize.sync({ force: true });
  alice = await createUser({ name: 'Alice', email: 'alice@example.com' });
  tech = await createUser({ name: 'Tess Tech', email: 'tech@example.com', role: 'technician' });
  const res = await request(app).post('/api/tickets').set(auth(alice.token)).send(validTicket());
  ticketId = res.body.ticket.id;
});

afterAll(async () => {
  await sequelize.close();
});

describe('PATCH /api/tickets/:id', () => {
  test('technician changes the status', async () => {
    const res = await request(app)
      .patch(`/api/tickets/${ticketId}`)
      .set(auth(tech.token))
      .send({ status: 'In Progress' });
    expect(res.status).toBe(200);
    expect(res.body.ticket.status).toBe('In Progress');
  });

  test('technician assigns the ticket to themselves', async () => {
    const res = await request(app)
      .patch(`/api/tickets/${ticketId}`)
      .set(auth(tech.token))
      .send({ assigneeId: tech.user.id });
    expect(res.status).toBe(200);
    expect(res.body.ticket.assignee).toEqual({ id: tech.user.id, name: 'Tess Tech' });
  });

  test('the requester sees the update on their ticket', async () => {
    const res = await request(app).get(`/api/tickets/${ticketId}`).set(auth(alice.token));
    expect(res.body.ticket).toMatchObject({ status: 'In Progress', assignee: { name: 'Tess Tech' } });
  });

  test('technician can unassign with null', async () => {
    const res = await request(app)
      .patch(`/api/tickets/${ticketId}`)
      .set(auth(tech.token))
      .send({ assigneeId: null });
    expect(res.status).toBe(200);
    expect(res.body.ticket.assignee).toBeNull();
  });

  test('resolved tickets leave the queue', async () => {
    await request(app).patch(`/api/tickets/${ticketId}`).set(auth(tech.token)).send({ status: 'Resolved' });
    const res = await request(app).get('/api/tickets/queue').set(auth(tech.token));
    expect(res.body.tickets.map((t) => t.id)).not.toContain(ticketId);
  });

  test('requesters cannot update tickets (403)', async () => {
    const res = await request(app)
      .patch(`/api/tickets/${ticketId}`)
      .set(auth(alice.token))
      .send({ status: 'Closed' });
    expect(res.status).toBe(403);
  });

  test('requires login (401)', async () => {
    const res = await request(app).patch(`/api/tickets/${ticketId}`).send({ status: 'Closed' });
    expect(res.status).toBe(401);
  });

  test('rejects an unknown status (400)', async () => {
    const res = await request(app)
      .patch(`/api/tickets/${ticketId}`)
      .set(auth(tech.token))
      .send({ status: 'Banana' });
    expect(res.status).toBe(400);
    expect(res.body.fields.status).toBeDefined();
  });

  test('rejects an empty update (400)', async () => {
    const res = await request(app).patch(`/api/tickets/${ticketId}`).set(auth(tech.token)).send({});
    expect(res.status).toBe(400);
  });

  test('cannot assign a ticket to a requester (400)', async () => {
    const res = await request(app)
      .patch(`/api/tickets/${ticketId}`)
      .set(auth(tech.token))
      .send({ assigneeId: alice.user.id });
    expect(res.status).toBe(400);
    expect(res.body.fields.assigneeId).toBeDefined();
  });

  test('missing ticket returns 404', async () => {
    const res = await request(app).patch('/api/tickets/99999').set(auth(tech.token)).send({ status: 'Closed' });
    expect(res.status).toBe(404);
  });
});

describe('POST /api/tickets/triage', () => {
  test('suggests a category and urgency (keyword strategy without an API key)', async () => {
    const res = await request(app)
      .post('/api/tickets/triage')
      .set(auth(alice.token))
      .send({ title: 'Locked out of my account', description: 'Forgot my password, cannot work' });
    expect(res.status).toBe(200);
    expect(res.body.suggestion).toEqual({ category: 'Account Access', priority: 'High', source: 'keyword' });
  });

  test('needs a title or description (400)', async () => {
    const res = await request(app).post('/api/tickets/triage').set(auth(alice.token)).send({});
    expect(res.status).toBe(400);
  });

  test('requires login (401)', async () => {
    const res = await request(app).post('/api/tickets/triage').send({ title: 'wifi down' });
    expect(res.status).toBe(401);
  });
});
