import { useEffect, useState } from "react";
import { api, type User } from "./api.js";

type Summary = Record<string, number>;

type DashboardPayload = {
  summary: Summary;
  eventStats?: Array<{
    event_id: number;
    title: string;
    status: string;
    starts_at: string;
    capacity: number;
    seats_available: number;
    active_registrations: number;
    cancellations: number;
    utilisation_percent: number;
  }>;
  recentEvents?: Array<{
    id: number;
    title: string;
    status: string;
    starts_at: string;
    organiser_name?: string;
  }>;
  recentRegistrations?: Array<{
    id: number;
    event_title: string;
    participant_name: string;
    status: string;
    booked_at: string;
  }>;
  recentUsers?: Array<{ id: number; name: string; role: string; created_at: string }>;
  recentParticipants?: Array<{
    participant_name: string;
    email: string;
    status: string;
    event_title: string;
    booked_at: string;
  }>;
  recentBookings?: Array<{
    registration_id: number;
    title: string;
    status: string;
    starts_at: string;
    booked_at: string;
  }>;
  upcomingEvents?: Array<{
    registration_id?: number;
    booking_status?: string;
    event_id?: number;
    id?: number;
    title: string;
    starts_at: string;
    venue?: string;
  }>;
};

const formatDate = (date: string) => new Date(date).toLocaleString(undefined, {
  dateStyle: "medium", timeStyle: "short"
});

const summaryLabels: Record<string, string> = {
  total_users: "Total users",
  total_participants: "Participants",
  total_organisers: "Organisers",
  total_events: "Total events",
  published_events: "Published",
  draft_events: "Draft",
  cancelled_events: "Cancelled events",
  completed_events: "Completed events",
  total_bookings: "Total bookings",
  confirmed_bookings: "Confirmed bookings",
  cancelled_bookings: "Cancelled bookings",
  available_seats: "Available seats",
  occupied_seats: "Occupied seats",
  my_total_events: "My total events",
  my_published_events: "Published events",
  my_draft_events: "Draft events",
  my_cancelled_events: "Cancelled events",
  my_completed_events: "Completed events",
  total_registrations: "Total registrations",
  upcoming_events: "Upcoming events",
  past_events: "Past events",
  available_events: "Available to explore"
};

function Kpis({ summary, keys }: { summary: Summary; keys: string[] }) {
  return <div className="kpi-grid">{keys.map((key) => (
    <article className="kpi-card" key={key}>
      <span>{summaryLabels[key] ?? key}</span>
      <strong>{summary[key] ?? 0}</strong>
    </article>
  ))}</div>;
}

export default function Dashboard({ role, onNavigate }: { role: User["role"]; onNavigate: (tab: string) => void }) {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const path = `/api/dashboard/${role === "SUPER_ADMIN" ? "admin" : role === "ORGANISER" ? "organiser" : "participant"}`;
    void api<DashboardPayload>(path)
      .then(setData)
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setLoading(false));
  }, [role]);

  if (loading) return <div className="loading" role="status">Loading your dashboard…</div>;
  if (error) return <div className="notice error" role="alert">{error}</div>;
  if (!data) return <div className="empty"><h3>Your dashboard is ready</h3></div>;

  if (role === "SUPER_ADMIN") {
    const keys = [
      "total_users", "total_participants", "total_organisers", "total_events",
      "published_events", "draft_events", "cancelled_events", "completed_events", "total_bookings",
      "confirmed_bookings", "cancelled_bookings", "available_seats", "occupied_seats"
    ];
    return <section className="dashboard">
      <div className="dashboard-heading"><div><p className="eyebrow">ORGANIZATION OVERVIEW</p><h2>Admin dashboard</h2><p className="muted">Live event, booking, capacity, and account totals.</p></div><button onClick={() => onNavigate("users")}>Manage users</button></div>
      <Kpis summary={data.summary} keys={keys} />
      <div className="dashboard-columns">
        <section className="dashboard-panel"><h3>Event-wise bookings</h3>
          {data.eventStats?.length ? <div className="table-wrap"><table><thead><tr><th>Event</th><th>Status</th><th>Confirmed</th><th>Cancelled</th><th>Capacity</th><th>Utilization</th></tr></thead><tbody>
            {data.eventStats.map((event) => <tr key={event.event_id}><td>{event.title}</td><td>{event.status}</td><td>{event.active_registrations}</td><td>{event.cancellations}</td><td>{event.capacity - event.seats_available} / {event.capacity}</td><td>{event.utilisation_percent}%</td></tr>)}
          </tbody></table></div> : <p className="empty-inline">No events have been created yet.</p>}
        </section>
        <section className="dashboard-panel"><h3>Recent events</h3>
          {data.recentEvents?.length ? <ul className="activity-list">{data.recentEvents.map((event) => <li key={event.id}><div><strong>{event.title}</strong><span>{event.organiser_name} · {formatDate(event.starts_at)}</span></div><span className="status">{event.status}</span></li>)}</ul> : <p className="empty-inline">No recent events.</p>}
        </section>
      </div>
      <div className="dashboard-columns">
        <section className="dashboard-panel"><h3>Recent registrations</h3>
          {data.recentRegistrations?.length ? <ul className="activity-list">{data.recentRegistrations.map((registration) => <li key={registration.id}><div><strong>{registration.participant_name}</strong><span>{registration.event_title} · {formatDate(registration.booked_at)}</span></div><span className={`status ${registration.status.toLowerCase()}`}>{registration.status}</span></li>)}</ul> : <p className="empty-inline">No registrations yet.</p>}
        </section>
        <section className="dashboard-panel"><h3>Recently added users</h3>
          {data.recentUsers?.length ? <ul className="activity-list">{data.recentUsers.map((recentUser) => <li key={recentUser.id}><div><strong>{recentUser.name}</strong><span>{formatDate(recentUser.created_at)}</span></div><span className="status">{recentUser.role.replace("_", " ")}</span></li>)}</ul> : <p className="empty-inline">No users found.</p>}
        </section>
      </div>
    </section>;
  }

  if (role === "ORGANISER") {
    const keys = [
      "my_total_events", "my_published_events", "my_draft_events", "my_cancelled_events", "my_completed_events",
      "total_registrations", "confirmed_bookings", "cancelled_bookings", "available_seats", "occupied_seats"
    ];
    return <section className="dashboard">
      <div className="dashboard-heading"><div><p className="eyebrow">YOUR EVENT PORTFOLIO</p><h2>Organiser dashboard</h2><p className="muted">Statistics and participants are limited to events you manage.</p></div><button onClick={() => onNavigate("create")}>Create event</button></div>
      <Kpis summary={data.summary} keys={keys} />
      <div className="dashboard-columns">
        <section className="dashboard-panel"><h3>My event statistics</h3>
          {data.eventStats?.length ? <div className="table-wrap"><table><thead><tr><th>Event</th><th>Status</th><th>Confirmed</th><th>Cancelled</th><th>Seats left</th><th>Utilization</th></tr></thead><tbody>
            {data.eventStats.map((event) => <tr key={event.event_id}><td>{event.title}</td><td>{event.status}</td><td>{event.active_registrations}</td><td>{event.cancellations}</td><td>{event.seats_available} / {event.capacity}</td><td>{event.utilisation_percent}%</td></tr>)}
          </tbody></table></div> : <p className="empty-inline">Create your first event to see its statistics.</p>}
        </section>
        <section className="dashboard-panel"><h3>Upcoming events</h3>
          {data.upcomingEvents?.length ? <ul className="activity-list">{data.upcomingEvents.map((event) => <li key={event.event_id ?? event.id}><div><strong>{event.title}</strong><span>{formatDate(event.starts_at)}</span></div></li>)}</ul> : <p className="empty-inline">No upcoming published events.</p>}
        </section>
      </div>
      <section className="dashboard-panel"><h3>Recent participants</h3>
        {data.recentParticipants?.length ? <div className="table-wrap"><table><thead><tr><th>Participant</th><th>Email</th><th>Event</th><th>Status</th><th>Booked</th></tr></thead><tbody>
          {data.recentParticipants.map((participant) => <tr key={`${participant.email}-${participant.booked_at}`}><td>{participant.participant_name}</td><td>{participant.email}</td><td>{participant.event_title}</td><td>{participant.status}</td><td>{formatDate(participant.booked_at)}</td></tr>)}
        </tbody></table></div> : <p className="empty-inline">Participants appear here after an event is booked.</p>}
      </section>
    </section>;
  }

  const keys = ["total_bookings", "upcoming_events", "confirmed_bookings", "cancelled_bookings", "past_events", "available_events"];
  return <section className="dashboard">
    <div className="dashboard-heading"><div><p className="eyebrow">YOUR EVENT ACTIVITY</p><h2>Participant dashboard</h2><p className="muted">Your bookings and upcoming plans, all in one place.</p></div><button onClick={() => onNavigate("events")}>Explore events</button></div>
    <Kpis summary={data.summary} keys={keys} />
    <div className="dashboard-columns">
      <section className="dashboard-panel"><h3>My upcoming events</h3>
        {data.upcomingEvents?.length ? <ul className="activity-list">{data.upcomingEvents.map((event) => <li key={event.registration_id ?? event.event_id ?? event.id ?? event.title}><div><strong>{event.title}</strong><span>{event.venue} · {formatDate(event.starts_at)}</span></div><span className="status">{event.booking_status}</span></li>)}</ul> : <p className="empty-inline">You have no upcoming events booked.</p>}
      </section>
      <section className="dashboard-panel"><h3>Recent bookings</h3>
        {data.recentBookings?.length ? <ul className="activity-list">{data.recentBookings.map((booking) => <li key={booking.registration_id}><div><strong>{booking.title}</strong><span>{formatDate(booking.booked_at)} · event {formatDate(booking.starts_at)}</span></div><span className={`status ${booking.status.toLowerCase()}`}>{booking.status}</span></li>)}</ul> : <p className="empty-inline">No booking history yet.</p>}
        <button className="secondary" onClick={() => onNavigate("bookings")}>View booking history</button>
      </section>
    </div>
  </section>;
}
