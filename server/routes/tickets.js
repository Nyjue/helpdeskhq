const express = require('express');
const ticketService = require('../services/ticketService');
const triageService = require('../services/triageService');
const { HttpError } = require('../errors');
const { authenticate, requireRole } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');

const router = express.Router();

// Every ticket route requires a logged-in user.
router.use(authenticate);

// POST /api/tickets  { title, description, category, priority }
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const ticket = await ticketService.createTicket(req.user, req.body);
    res.status(201).json({ ticket });
  })
);

// POST /api/tickets/triage  { title, description } -> { category, priority, source }
// Suggests a category and urgency before the ticket is submitted.
router.post(
  '/triage',
  asyncHandler(async (req, res) => {
    const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
    const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
    if (!title && !description) {
      throw new HttpError(400, 'Add a title or description first so we have something to go on.');
    }
    const suggestion = await triageService.triage({ title, description });
    res.json({ suggestion });
  })
);

// GET /api/tickets/mine  -> the logged-in user's own tickets, newest first
router.get(
  '/mine',
  asyncHandler(async (req, res) => {
    const tickets = await ticketService.listMyTickets(req.user);
    res.json({ tickets });
  })
);

// GET /api/tickets/queue  -> unresolved tickets for staff, most urgent first
// Declared before '/:id' so "queue" is not mistaken for a ticket id.
router.get(
  '/queue',
  requireRole('technician', 'manager'),
  asyncHandler(async (req, res) => {
    const tickets = await ticketService.getQueue();
    res.json({ tickets });
  })
);

// GET /api/tickets/:id  -> one ticket (owner or staff only)
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const ticket = await ticketService.getTicketForUser(req.user, req.params.id);
    res.json({ ticket });
  })
);

// PATCH /api/tickets/:id  { status?, assigneeId? }  -> staff update a ticket
router.patch(
  '/:id',
  requireRole('technician', 'manager'),
  asyncHandler(async (req, res) => {
    const ticket = await ticketService.updateTicket(req.user, req.params.id, req.body || {});
    res.json({ ticket });
  })
);

module.exports = router;
