// src/routes/events.js

const express = require('express');
const router  = express.Router();
const prisma  = require('../lib/prisma');
const { protect, authorize } = require('../middleware/auth');

// ── GET /api/events ───────────────────────────────────────────────────────────
router.get('/', protect, async (req, res) => {
  try {
    const events = await prisma.event.findMany({
      include: { createdBy: { select: { name: true, hrProfile: { select: { company: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json(events);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── GET /api/events/:id ───────────────────────────────────────────────────────
router.get('/:id', protect, async (req, res) => {
  try {
    const event = await prisma.event.findUnique({
      where:   { id: req.params.id },
      include: { createdBy: { select: { name: true } } },
    });
    if (!event) return res.status(404).json({ message: 'Event not found' });
    res.json(event);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── POST /api/events ──────────────────────────────────────────────────────────
router.post('/', protect, authorize('hr', 'admin'), async (req, res) => {
  try {
    const {
      title, type, date, time, venue,
      totalSeats, departments, description, company, logo,
    } = req.body;

    const event = await prisma.event.create({
      data: {
        title, type, date, time, venue,
        totalSeats: totalSeats ? parseInt(totalSeats) : null,
        departments, description, company, logo,
        createdById: req.user.id,
      },
    });

    res.status(201).json({ message: 'Event created', event });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── PUT /api/events/:id ───────────────────────────────────────────────────────
router.put('/:id', protect, authorize('hr', 'admin'), async (req, res) => {
  try {
    const event = await prisma.event.update({
      where: { id: req.params.id },
      data:  req.body,
    });
    res.json({ message: 'Event updated', event });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// ── DELETE /api/events/:id ────────────────────────────────────────────────────
router.delete('/:id', protect, authorize('hr', 'admin'), async (req, res) => {
  try {
    await prisma.event.delete({ where: { id: req.params.id } });
    res.json({ message: 'Event deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
