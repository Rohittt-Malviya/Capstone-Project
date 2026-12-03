import { useCallback, useEffect, useState } from "react";
import { api, type User } from "./api.js";

type ManagedUser = {
  id: string;
  name: string;
  email: string;
  role: User["role"];
  is_active: boolean;
  must_change_password: boolean;
  created_at: string;
};

const formatDate = (date: string) => new Date(date).toLocaleDateString(undefined, {
  dateStyle: "medium"
});

export default function UserManagement({ currentUserId }: { currentUserId: string }) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [organiserMessage, setOrganiserMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyUser, setBusyUser] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadUsers = useCallback(async (filters: { search: string; role: string }) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (filters.search.trim()) params.set("search", filters.search.trim());
      if (filters.role) params.set("role", filters.role);
      const suffix = params.size ? `?${params.toString()}` : "";
      const result = await api<{ users: ManagedUser[] }>(`/api/admin/users${suffix}`);
      setUsers(result.users);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadUsers({ search: "", role: "" }); }, [loadUsers]);

  async function resetPassword(event: React.FormEvent<HTMLFormElement>, target: ManagedUser) {
    event.preventDefault();
    const form = event.currentTarget;
    const password = new FormData(form).get("password");
    setBusyUser(target.id);
    setMessage("");
    setError("");
    try {
      await api(`/api/admin/users/${target.id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ password })
      });
      form.reset();
      setMessage(`Password reset for ${target.email}. They must change it at next sign-in.`);
      await loadUsers({ search, role });
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusyUser("");
    }
  }

  async function changeStatus(target: ManagedUser) {
    const isActive = !target.is_active;
    const action = isActive ? "reactivate" : "deactivate";
    if (!window.confirm(`Are you sure you want to ${action} ${target.name}'s account?`)) return;
    setBusyUser(target.id);
    setMessage("");
    setError("");
    try {
      await api(`/api/admin/users/${target.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ isActive })
      });
      setMessage(`${target.name}'s account was ${isActive ? "reactivated" : "deactivated"}.`);
      await loadUsers({ search, role });
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusyUser("");
    }
  }

  return <section className="user-management">
    <div className="section-heading"><div><p className="eyebrow">ADMINISTRATION</p><h2>User management</h2><p className="muted">Search accounts, review roles, reset passwords, and manage access.</p></div></div>
    <details className="provision-organiser">
      <summary>Provision an organiser</summary>
      <form className="user-filters" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = Object.fromEntries(new FormData(form));
        setBusyUser("new-organiser");
        setMessage("");
        setError("");
        void api("/api/admin/organisers", {
          method: "POST",
          body: JSON.stringify({ name: fields.name, email: fields.email, password: fields.password })
        }).then(async () => {
          form.reset();
          setOrganiserMessage("Organiser account created.");
          await loadUsers({ search, role });
        }).catch((reason: Error) => setError(reason.message)).finally(() => setBusyUser(""));
      }}>
        <label>Full name<input name="name" required maxLength={120} autoComplete="name" /></label>
        <label>Email<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
        <label>Temporary password<input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label>
        <button disabled={busyUser === "new-organiser"}>Create organiser</button>
      </form>
    </details>
    {organiserMessage && <div className="notice" role="status">{organiserMessage}</div>}
    {message && <div className="notice" role="status">{message}</div>}
    {error && <div className="notice error" role="alert">{error}</div>}
    <form className="user-filters" onSubmit={(event) => {
      event.preventDefault();
      void loadUsers({ search, role });
    }}>
      <label>Search users<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or email" /></label>
      <label>Filter by role<select value={role} onChange={(event) => setRole(event.target.value)}><option value="">All roles</option><option value="SUPER_ADMIN">Super Admin</option><option value="ORGANISER">Organiser</option><option value="PARTICIPANT">Participant</option></select></label>
      <button type="submit" disabled={loading}>Apply filters</button>
    </form>
    {loading ? <div className="loading" role="status">Loading users…</div> : users.length ? <div className="table-wrap">
      <table><thead><tr><th>User</th><th>Role</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead><tbody>
        {users.map((target) => <tr key={target.id}>
          <td><strong>{target.name}</strong><br /><span className="muted">{target.email}</span></td>
          <td>{target.role.replace("_", " ")}</td>
          <td><span className={`status ${target.is_active ? "" : "cancelled"}`}>{target.is_active ? "ACTIVE" : "INACTIVE"}</span>{target.must_change_password && <span className="user-flag">Password change required</span>}</td>
          <td>{formatDate(target.created_at)}</td>
          <td><div className="user-actions">
            <details className="password-reset">
              <summary>Reset password</summary>
              <form onSubmit={(event) => void resetPassword(event, target)}>
                <label>Temporary password<input name="password" type="password" minLength={12} maxLength={128} required autoComplete="new-password" /></label>
                <button disabled={busyUser === target.id}>Reset</button>
              </form>
            </details>
            <button className={target.is_active ? "danger" : "secondary"} disabled={busyUser === target.id || (target.id === currentUserId && target.is_active)} onClick={() => void changeStatus(target)}>
              {target.is_active ? "Deactivate" : "Reactivate"}
            </button>
          </div></td>
        </tr>)}
      </tbody></table>
    </div> : <div className="empty"><h3>No matching users</h3><p>Change your search or role filter and try again.</p></div>}
    {!loading && <p className="muted user-count">Showing {users.length} user{users.length === 1 ? "" : "s"}.</p>}
  </section>;
}
