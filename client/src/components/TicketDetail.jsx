import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { STATUSES, formatDate, ticketNumber } from '../format.js';
import { PriorityBadge, StatusBadge } from './Badges.jsx';

const isStaff = (user) => user && (user.role === 'technician' || user.role === 'manager');

export default function TicketDetail({ id, user, onBack }) {
  const [ticket, setTicket] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState('');

  // Technicians and managers change status / assignment through one PATCH call.
  async function save(changes, message) {
    setSaving(true);
    setError('');
    setSaved('');
    try {
      const data = await api.updateTicket(ticket.id, changes);
      setTicket(data.ticket);
      setSaved(message);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setTicket(null);
    setError('');
    api
      .ticket(id)
      .then((data) => !cancelled && setTicket(data.ticket))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <section className="card">
      <button className="link back" onClick={onBack}>&larr; Back</button>

      {error && <p className="error banner" role="alert">{error}</p>}
      {!ticket && !error && <p className="muted">Loading ticket...</p>}

      {ticket && (
        <>
          <p className="ticket-num">{ticketNumber(ticket.id)}</p>
          <h2>{ticket.title}</h2>
          <div className="row">
            <StatusBadge status={ticket.status} />
            <PriorityBadge priority={ticket.priority} />
            <span className="badge">{ticket.category}</span>
          </div>

          <dl className="details">
            <dt>Submitted by</dt>
            <dd>{ticket.requester?.name}</dd>
            <dt>Submitted</dt>
            <dd>{formatDate(ticket.createdAt)}</dd>
            <dt>Assigned to</dt>
            <dd>{ticket.assignee ? ticket.assignee.name : 'Not assigned yet'}</dd>
          </dl>

          {isStaff(user) && (
            <div className="staff-actions">
              <h3>Update ticket</h3>
              <div className="row">
                <label htmlFor="status">Status</label>
                <select
                  id="status"
                  value={ticket.status}
                  disabled={saving}
                  onChange={(e) => save({ status: e.target.value }, `Status changed to ${e.target.value}.`)}
                >
                  {STATUSES.map((s) => <option key={s}>{s}</option>)}
                </select>
                {ticket.assignee?.id === user.id ? (
                  <button className="btn small" disabled={saving} onClick={() => save({ assigneeId: null }, 'Ticket unassigned.')}>
                    Unassign me
                  </button>
                ) : (
                  <button className="btn small primary" disabled={saving} onClick={() => save({ assigneeId: user.id }, 'Ticket assigned to you.')}>
                    Assign to me
                  </button>
                )}
              </div>
              {saved && <p className="success banner" role="status">{saved}</p>}
            </div>
          )}

          <h3>Description</h3>
          <p className="description">{ticket.description}</p>
        </>
      )}
    </section>
  );
}
