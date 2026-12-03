import { useCallback, useEffect, useState } from "react";
import { api, downloadCsv, setAccessToken, type EventItem, type User } from "./api.js";
import Dashboard from "./Dashboard.js";
import UserManagement from "./UserManagement.js";

type Registration = {
  id: number;
  status: "BOOKED" | "CANCELLED";
  title: string;
  venue: string;
  starts_at: string;
};

type Report = {
  event_id: number;
  title: string;
  status: string;
  capacity: number;
  seats_available: number;
  active_registrations: number;
  cancellations: number;
  utilisation_percent: number;
};

type Attendee = {
  id: number;
  name: string;
  email: string;
  status: "BOOKED" | "CANCELLED";
  booked_at: string;
};

const formatDate = (date: string) => new Date(date).toLocaleString(undefined, {
  dateStyle: "medium", timeStyle: "short"
});

const localDateTime = (date: string) => {
  const value = new Date(date);
  value.setMinutes(value.getMinutes() - value.getTimezoneOffset());
  return value.toISOString().slice(0, 16);
};

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [bookings, setBookings] = useState<Registration[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [attendees, setAttendees] = useState<{ eventId: number; title: string; rows: Attendee[] } | null>(null);
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [tab, setTab] = useState("dashboard");
  const [search, setSearch] = useState("");
  const [reportFilters, setReportFilters] = useState({ from: "", to: "", status: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const loadEvents = useCallback(async () => {
    const path = user?.role === "ORGANISER" || user?.role === "SUPER_ADMIN" ? "/api/events/mine" : "/api/events";
    const result = await api<{ events: EventItem[] }>(path);
    setEvents(result.events);
  }, [user]);

  const loadBookings = useCallback(async () => {
    const result = await api<{ registrations: Registration[] }>("/api/registrations/mine");
    setBookings(result.registrations);
  }, []);

  const loadReports = useCallback(async (filters = reportFilters) => {
    const params = new URLSearchParams();
    if (filters.from) params.set("from", new Date(filters.from).toISOString());
    if (filters.to) params.set("to", new Date(filters.to).toISOString());
    if (filters.status) params.set("status", filters.status);
    const query = params.toString();
    const result = await api<{ reports: Report[] }>(`/api/admin/reports${query ? `?${query}` : ""}`);
    setReports(result.reports);
  }, [reportFilters]);

  const loadUser = useCallback(async () => {
    try {
      const { accessToken } = await api<{ accessToken: string }>("/api/auth/refresh", { method: "POST" }, false);
      setAccessToken(accessToken);
      const result = await api<{ user: User }>("/api/auth/me");
      setUser(result.user);
    } catch (error) {
      setAccessToken(null);
      if (error instanceof TypeError) {
        setMessage("Unable to connect. Check your connection and try again.");
      }
    }
  }, []);

  useEffect(() => { void loadUser(); }, [loadUser]);
  useEffect(() => {
    if (!user || user.mustChangePassword) return;
    void loadEvents().catch((error: Error) => setMessage(error.message));
    if (user.role === "PARTICIPANT") void loadBookings().catch((error: Error) => setMessage(error.message));
    if (user.role === "SUPER_ADMIN") void loadReports().catch((error: Error) => setMessage(error.message));
  }, [user, loadEvents, loadBookings, loadReports]);

  async function submitAuth(form: HTMLFormElement) {
    setBusy(true);
    setMessage("");
    try {
      const values = Object.fromEntries(new FormData(form));
      const registering = values.mode === "register";
      if (registering) {
        await api("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({ name: values.name, email: values.email, password: values.password })
        }, false);
      }
      const result = await api<{ accessToken: string; user: User }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: values.email, password: values.password })
      }, false);
      setAccessToken(result.accessToken);
      setTab("dashboard");
      setUser(result.user);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitPasswordChange(form: HTMLFormElement) {
    setBusy(true);
    setMessage("");
    try {
      const values = Object.fromEntries(new FormData(form));
      await api("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: values.currentPassword,
          newPassword: values.newPassword
        })
      });
      if (user) setUser({ ...user, mustChangePassword: false });
      setAccessToken(null);
      await logout();
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST" }, false);
    setAccessToken(null);
    setUser(null);
    setTab("dashboard");
    setEvents([]);
    setBookings([]);
  }

  async function action(work: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage("");
    try {
      await work();
      setMessage(success);
      await loadEvents();
      if (user?.role === "PARTICIPANT") await loadBookings();
      if (user?.role === "SUPER_ADMIN") await loadReports();
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function createEvent(form: HTMLFormElement) {
    const fields = Object.fromEntries(new FormData(form));
    const startsAt = new Date(String(fields.startsAt)).toISOString();
    const endsAt = new Date(String(fields.endsAt)).toISOString();
    await action(async () => {
      await api("/api/events", {
        method: "POST",
        body: JSON.stringify({
          title: fields.title,
          description: fields.description,
          venue: fields.venue,
          startsAt,
          endsAt,
          capacity: Number(fields.capacity)
        })
      });
      form.reset();
    }, "Draft event created.");
  }

  async function saveEvent(form: HTMLFormElement, event: EventItem) {
    const fields = Object.fromEntries(new FormData(form));
    await action(async () => {
      await api(`/api/events/${event.id}`, {
        method: "PUT",
        body: JSON.stringify({
          title: fields.title,
          description: fields.description,
          venue: fields.venue,
          startsAt: new Date(String(fields.startsAt)).toISOString(),
          endsAt: new Date(String(fields.endsAt)).toISOString(),
          capacity: Number(fields.capacity)
        })
      });
      setEditingEvent(null);
    }, "Draft event updated.");
  }

  async function showAttendees(event: EventItem) {
    setBusy(true);
    setMessage("");
    try {
      const result = await api<{ registrations: Attendee[] }>(`/api/events/${event.id}/registrations`);
      setAttendees({ eventId: event.id, title: event.title, rows: result.registrations });
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const visibleEvents = events.filter((event) => {
    const text = `${event.title} ${event.venue} ${event.description}`.toLowerCase();
    return text.includes(search.toLowerCase());
  });

  if (!user) {
    return (
      <main className="auth-page">
        <form className="auth-card" onSubmit={(event) => { event.preventDefault(); void submitAuth(event.currentTarget); }}>
          <div className="brand-mark">X</div>
          <p className="eyebrow">XYZ EVENTS</p>
          <h1>Make room for<br /><span>what's next.</span></h1>
          <p className="muted">Discover events, reserve your place, and bring people together.</p>
          {message && <div className="notice error">{message}</div>}
          <label>Name <input name="name" autoComplete="name" placeholder="Your name" /></label>
          <label>Email <input name="email" type="email" required autoComplete="email" placeholder="you@example.com" /></label>
          <label>Password <input name="password" type="password" minLength={12} required autoComplete="current-password" placeholder="At least 12 characters" /></label>
          <div className="auth-actions">
            <button type="button" disabled={busy} onClick={(event) => {
              const form = event.currentTarget.form;
              const mode = form?.elements.namedItem("mode") as HTMLInputElement;
              if (mode) mode.value = "login";
              const name = form?.elements.namedItem("name") as HTMLInputElement;
              if (name) name.required = false;
              if (!form?.reportValidity()) return;
              void submitAuth(form);
            }}>Sign in</button>
            <button type="button" className="secondary" disabled={busy} onClick={(event) => {
              const form = event.currentTarget.form;
              const mode = form?.elements.namedItem("mode") as HTMLInputElement;
              if (mode) mode.value = "register";
              const name = form?.elements.namedItem("name") as HTMLInputElement;
              if (name) name.required = true;
              if (!form?.reportValidity()) return;
              void submitAuth(form);
            }}>Create account</button>
          </div>
          <input type="hidden" name="mode" value="login" />
        </form>
      </main>
    );
  }

  if (user.mustChangePassword) {
    return (
      <main className="auth-page">
        <form className="auth-card" onSubmit={(event) => {
          event.preventDefault();
          void submitPasswordChange(event.currentTarget);
        }}>
          <div className="brand-mark">X</div>
          <p className="eyebrow">PASSWORD UPDATE REQUIRED</p>
          <h1>Choose a new password</h1>
          <p className="muted">Your current credentials must be changed before continuing.</p>
          {message && <div className="notice error">{message}</div>}
          <label>Current password<input name="currentPassword" type="password" required autoComplete="current-password" /></label>
          <label>New password<input name="newPassword" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label>
          <div className="auth-actions">
            <button disabled={busy}>Update password</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => void logout()}>Sign out</button>
          </div>
        </form>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="wordmark" href="#" onClick={() => setTab("events")}><span className="brand-mark small">X</span> XYZ Events</a>
        <div className="user-menu"><span>{user.name} <i>{user.role.replace("_", " ").toLowerCase()}</i></span><button className="quiet" onClick={() => void logout()}>Sign out</button></div>
      </header>
      <section className="hero">
        <div><p className="eyebrow">YOUR NEXT GREAT MEMORY</p><h1>Find your <span>people.</span></h1><p>Explore the moments worth showing up for.</p></div>
        <div className="hero-decoration">✳</div>
      </section>
      <nav className="tabs">
        <button className={tab === "dashboard" ? "active" : ""} onClick={() => setTab("dashboard")}>Dashboard</button>
        <button className={tab === "events" ? "active" : ""} onClick={() => setTab("events")}>{user.role === "PARTICIPANT" ? "Explore events" : "Manage events"}</button>
        {user.role === "PARTICIPANT" && <button className={tab === "bookings" ? "active" : ""} onClick={() => setTab("bookings")}>My bookings</button>}
        {user.role !== "PARTICIPANT" && <button className={tab === "create" ? "active" : ""} onClick={() => setTab("create")}>Create event</button>}
        {user.role === "SUPER_ADMIN" && <button className={tab === "reports" ? "active" : ""} onClick={() => setTab("reports")}>Reports</button>}
        {user.role === "SUPER_ADMIN" && <button className={tab === "users" ? "active" : ""} onClick={() => setTab("users")}>Users</button>}
      </nav>
      {message && <div className="notice">{message}<button className="quiet" onClick={() => setMessage("")}>Dismiss</button></div>}
      {tab === "dashboard" && <Dashboard role={user.role} onNavigate={setTab} />}
      {tab === "events" && <>
        <div className="section-heading"><div><p className="eyebrow">{user.role === "PARTICIPANT" ? "CURATED FOR YOU" : "YOUR WORKSPACE"}</p><h2>{user.role === "PARTICIPANT" ? "Upcoming events" : "Your events"}</h2></div><input className="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search events" /></div>
        {(user.role === "ORGANISER" || user.role === "SUPER_ADMIN") && <p className="muted">Create an event from the tab above, then publish it when it's ready.</p>}
        {visibleEvents.length ? <div className="event-grid">{visibleEvents.map((event) => {
          const registrationClosed = new Date(event.starts_at).getTime() <= Date.now();
          return <article className="event-card" key={event.id}>
          <div className="card-art"><span>{new Date(event.starts_at).toLocaleDateString(undefined, { month: "short" }).toUpperCase()}</span><strong>{new Date(event.starts_at).getDate()}</strong><b>{event.status}</b></div>
          <div className="card-body"><div className="meta">{formatDate(event.starts_at)} · {event.venue}</div><h3>{event.title}</h3><p>{event.description || "A great event is waiting to happen."}</p><div className="card-footer"><span>{event.seats_available} seats left</span>
            {user.role === "PARTICIPANT" && <button disabled={busy || event.seats_available === 0 || registrationClosed} onClick={() => void action(() => api(`/api/events/${event.id}/registrations`, { method: "POST" }), "You're booked. See you there!")}>{registrationClosed ? "Registration closed" : "Book a seat"}</button>}
            {(user.role === "ORGANISER" || user.role === "SUPER_ADMIN") && <span className="event-actions">
              <button className="secondary" disabled={busy} onClick={() => void showAttendees(event)}>Attendees</button>
              {event.status === "DRAFT" && <button className="secondary" disabled={busy} onClick={() => setEditingEvent(event)}>Edit</button>}
              {event.status === "DRAFT" && <button disabled={busy} onClick={() => void action(() => api(`/api/events/${event.id}/publish`, { method: "POST" }), "Event published.")}>Publish</button>}
              {event.status === "PUBLISHED" && <button className="secondary" disabled={busy} onClick={() => void action(() => api(`/api/events/${event.id}/unpublish`, { method: "POST" }), "Event moved back to draft.")}>Unpublish</button>}
              {event.status === "PUBLISHED" && new Date(event.ends_at).getTime() <= Date.now() && <button className="secondary" disabled={busy} onClick={() => {
                if (window.confirm(`Mark "${event.title}" as completed? This event cannot be reopened.`)) {
                  void action(() => api(`/api/events/${event.id}/complete`, { method: "POST" }), "Event marked completed.");
                }
              }}>Complete</button>}
              {["DRAFT", "PUBLISHED"].includes(event.status) && <button className="danger" disabled={busy} onClick={() => {
                if (window.confirm(`Cancel "${event.title}" and cancel its active bookings?`)) {
                  void action(() => api(`/api/events/${event.id}/cancel`, { method: "POST" }), "Event cancelled.");
                }
              }}>Cancel</button>}
            </span>}
          </div></div>
        </article>;
        })}</div> : <div className="empty"><div>◌</div><h3>No events found</h3><p>Try a different search or check back later.</p></div>}
      </>}
      {tab === "create" && <section className="form-panel"><p className="eyebrow">START SOMETHING GOOD</p><h2>Create an event</h2><p className="muted">New events start as drafts. Publish when all the details are in place.</p>
        <form className="event-form" onSubmit={(event) => { event.preventDefault(); void createEvent(event.currentTarget); }}>
          <label>Event name<input name="title" required maxLength={200} placeholder="e.g. Design Futures Meetup" /></label>
          <label>Venue<input name="venue" required maxLength={200} placeholder="Venue or address" /></label>
          <label>Description<textarea name="description" rows={4} maxLength={10000} placeholder="What should people know?" /></label>
          <div className="form-row"><label>Starts<input name="startsAt" type="datetime-local" required /></label><label>Ends<input name="endsAt" type="datetime-local" required /></label><label>Capacity<input name="capacity" type="number" min="1" max="100000" required /></label></div>
          <button disabled={busy}>Save draft</button>
        </form>
      </section>}
      {tab === "users" && user.role === "SUPER_ADMIN" && <UserManagement currentUserId={user.id} />}
      {tab === "bookings" && <section><div className="section-heading"><div><p className="eyebrow">YOUR PLANS</p><h2>My bookings</h2></div></div>
        {bookings.length ? <div className="table-wrap"><table><thead><tr><th>Event</th><th>Venue</th><th>Date</th><th>Status</th><th></th></tr></thead><tbody>{bookings.map((booking) => <tr key={booking.id}><td>{booking.title}</td><td>{booking.venue}</td><td>{formatDate(booking.starts_at)}</td><td><span className={`status ${booking.status.toLowerCase()}`}>{booking.status}</span></td><td>{booking.status === "BOOKED" && <button className="secondary" disabled={busy} onClick={() => {
          if (window.confirm(`Cancel your booking for "${booking.title}"?`)) {
            void action(() => api(`/api/registrations/${booking.id}/cancel`, { method: "POST" }), "Booking cancelled.");
          }
        }}>Cancel booking</button>}</td></tr>)}</tbody></table></div> : <div className="empty"><div>◌</div><h3>No bookings yet</h3><p>Your next memory starts with a seat.</p><button onClick={() => setTab("events")}>Explore events</button></div>}
      </section>}
      {tab === "reports" && <section>
        <div className="section-heading"><div><p className="eyebrow">THE BIG PICTURE</p><h2>Event reports</h2></div></div>
        <form className="report-filters" onSubmit={(event) => {
          event.preventDefault();
          void loadReports(reportFilters).catch((error: Error) => setMessage(error.message));
        }}>
          <label>Starts from<input type="datetime-local" value={reportFilters.from} onChange={(event) => setReportFilters({ ...reportFilters, from: event.target.value })} /></label>
          <label>Starts to<input type="datetime-local" value={reportFilters.to} onChange={(event) => setReportFilters({ ...reportFilters, to: event.target.value })} /></label>
          <label>Status<select value={reportFilters.status} onChange={(event) => setReportFilters({ ...reportFilters, status: event.target.value })}><option value="">All statuses</option><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option><option value="CANCELLED">Cancelled</option><option value="COMPLETED">Completed</option></select></label>
          <button type="submit" disabled={busy}>Apply filters</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => {
            const cleared = { from: "", to: "", status: "" };
            setReportFilters(cleared);
            void loadReports(cleared).catch((error: Error) => setMessage(error.message));
          }}>Clear</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => {
            const params = new URLSearchParams();
            if (reportFilters.from) params.set("from", new Date(reportFilters.from).toISOString());
            if (reportFilters.to) params.set("to", new Date(reportFilters.to).toISOString());
            if (reportFilters.status) params.set("status", reportFilters.status);
            void action(() => downloadCsv(`/api/admin/reports.csv${params.size ? `?${params.toString()}` : ""}`), "Report downloaded.");
          }}>Export CSV</button>
        </form>
        <div className="table-wrap"><table><thead><tr><th>Event</th><th>Status</th><th>Bookings</th><th>Cancellations</th><th>Seats left</th><th>Utilisation</th></tr></thead><tbody>{reports.map((report) => <tr key={report.event_id}><td>{report.title}</td><td>{report.status}</td><td>{report.active_registrations}</td><td>{report.cancellations}</td><td>{report.seats_available} / {report.capacity}</td><td><div className="util"><span style={{ width: `${report.utilisation_percent}%` }} /></div>{report.utilisation_percent}%</td></tr>)}</tbody></table></div>
        {!reports.length && <div className="empty"><h3>No matching events</h3><p>Change your filters or create an event.</p></div>}
      </section>}
      {editingEvent && <div className="modal-backdrop" onMouseDown={(event) => {
        if (event.target === event.currentTarget) setEditingEvent(null);
      }}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="edit-event-title">
        <button className="quiet modal-close" aria-label="Close" onClick={() => setEditingEvent(null)}>×</button>
        <p className="eyebrow">DRAFT EVENT</p><h2 id="edit-event-title">Edit event</h2>
        <form className="event-form" onSubmit={(event) => {
          event.preventDefault();
          void saveEvent(event.currentTarget, editingEvent);
        }}>
          <label>Event name<input name="title" required maxLength={200} defaultValue={editingEvent.title} /></label>
          <label>Venue<input name="venue" required maxLength={200} defaultValue={editingEvent.venue} /></label>
          <label>Description<textarea name="description" rows={4} maxLength={10000} defaultValue={editingEvent.description} /></label>
          <div className="form-row"><label>Starts<input name="startsAt" type="datetime-local" required defaultValue={localDateTime(editingEvent.starts_at)} /></label><label>Ends<input name="endsAt" type="datetime-local" required defaultValue={localDateTime(editingEvent.ends_at)} /></label><label>Capacity<input name="capacity" type="number" min="1" max="100000" required defaultValue={editingEvent.capacity} /></label></div>
          <button disabled={busy}>Save changes</button>
        </form>
      </section></div>}
      {attendees && <div className="modal-backdrop" onMouseDown={(event) => {
        if (event.target === event.currentTarget) setAttendees(null);
      }}><section className="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="attendees-title">
        <button className="quiet modal-close" aria-label="Close" onClick={() => setAttendees(null)}>×</button>
        <p className="eyebrow">REGISTRATION LIST</p><h2 id="attendees-title">{attendees.title}</h2>
        <div className="modal-actions"><span>{attendees.rows.filter((row) => row.status === "BOOKED").length} active registrations</span><button className="secondary" onClick={() => void action(() => downloadCsv(`/api/events/${attendees.eventId}/registrations.csv`), "Attendee list downloaded.")}>Export CSV</button></div>
        {attendees.rows.length ? <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Booked</th></tr></thead><tbody>{attendees.rows.map((row) => <tr key={row.id}><td>{row.name}</td><td>{row.email}</td><td>{row.status}</td><td>{formatDate(row.booked_at)}</td></tr>)}</tbody></table></div> : <p className="muted">No registrations yet.</p>}
      </section></div>}
      <footer>Make good things happen. <span>XYZ Events</span></footer>
    </main>
  );
}
