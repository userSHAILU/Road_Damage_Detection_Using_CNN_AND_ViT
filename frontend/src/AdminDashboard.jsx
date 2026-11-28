
import React, { useEffect, useState } from "react";
import {
  CheckCircle2, LoaderCircle, RefreshCw,
  ShieldCheck, UserPlus, Users, XCircle
} from "lucide-react";

import DepartmentDashboard from "./DepartmentDashboard";

const API = "http://127.0.0.1:8001";

async function parseResponse(response) {
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : `Request failed (${response.status})`
    );
  }

  return data;
}

const EMPTY_STAFF = {
  full_name: "",
  username: "",
  email: "",
  password: "",
  role: "road_damage_safety_department",
};

export default function AdminDashboard() {
  const [session, setSession] = useState(null);

  const [staff, setStaff] = useState([]);
  const [comments, setComments] = useState([]);
  const [newStaff, setNewStaff] = useState(EMPTY_STAFF);

  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const token = session?.token || "";

  async function api(path, options = {}, accessToken = token) {
    return parseResponse(
      await fetch(`${API}${path}`, {
        ...options,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(options.body
            ? { "Content-Type": "application/json" }
            : {}),
          ...(options.headers || {}),
        },
      })
    );
  }

  async function loadAdminData(accessToken = token) {
    const [staffData, commentData] = await Promise.all([
      api("/api/auth/staff", {}, accessToken),
      api("/api/admin/comments/pending", {}, accessToken),
    ]);

    setStaff(staffData.users || []);
    setComments(commentData.comments || []);
  }

  useEffect(() => {
    if (!token) return;

    let active = true;

    loadAdminData(token).catch(err => {
      if (active) setError(err.message);
    });

    return () => { active = false; };
    // Session token changes only on login/logout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function action(key, callback, message) {
    setBusy(key);
    setError("");
    setSuccess("");

    try {
      await callback();
      await loadAdminData();
      setSuccess(message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function createStaff(event) {
    event.preventDefault();

    await action(
      "create",
      async () => {
        await api("/api/auth/staff", {
          method: "POST",
          body: JSON.stringify({
            ...newStaff,
            full_name: newStaff.full_name.trim(),
            username: newStaff.username.trim(),
            email: newStaff.email.trim() || null,
          }),
        });

        setNewStaff(EMPTY_STAFF);
      },
      "Staff account created successfully."
    );
  }

  function changeActive(user) {
    const enable = !Boolean(user.is_active);

    if (
      !window.confirm(
        `${enable ? "Enable" : "Disable"} ${user.username}?`
      )
    ) return;

    action(
      `active-${user.id}`,
      () =>
        api(`/api/auth/staff/${user.id}/active`, {
          method: "PATCH",
          body: JSON.stringify({ is_active: enable }),
        }),
      "Staff account updated."
    );
  }

  function moderate(id, decision) {
    action(
      `comment-${id}`,
      () =>
        api(`/api/admin/comments/${id}/moderation`, {
          method: "PATCH",
          body: JSON.stringify({ decision }),
        }),
      `Comment ${decision}.`
    );
  }

  return (
    <div className="space-y-8">
      <DepartmentDashboard
        requiredRole="admin"
        onSessionChange={value => {
          setSession(value);
          if (!value) {
            setStaff([]);
            setComments([]);
            setError("");
            setSuccess("");
          }
        }}
      />

      {session?.user?.role === "admin" && (
        <div className="mx-auto max-w-6xl space-y-7">
          <div className="border-t pt-6">
            <h2 className="flex items-center gap-2 text-2xl font-bold">
              <ShieldCheck size={25} className="text-indigo-600" />
              Administrator-Only Controls
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              Manage authorized staff and approve public comments.
              All department features are available above.
            </p>
          </div>

          {error && (
            <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
              {error}
            </p>
          )}

          {success && (
            <p role="status" className="rounded-xl bg-green-50 p-4 text-sm text-green-800">
              {success}
            </p>
          )}

          <section className="rounded-2xl border bg-white p-6">
            <h3 className="flex items-center gap-2 text-lg font-bold">
              <UserPlus size={21} /> Create Staff Account
            </h3>

            <form
              onSubmit={createStaff}
              className="mt-5 grid gap-3 sm:grid-cols-2"
            >
              <input
                required
                minLength={2}
                maxLength={100}
                placeholder="Full name"
                value={newStaff.full_name}
                onChange={e =>
                  setNewStaff(prev => ({
                    ...prev,
                    full_name: e.target.value,
                  }))
                }
                className="rounded-xl border p-3"
              />

              <input
                required
                minLength={3}
                maxLength={30}
                placeholder="Username"
                value={newStaff.username}
                onChange={e =>
                  setNewStaff(prev => ({
                    ...prev,
                    username: e.target.value,
                  }))
                }
                className="rounded-xl border p-3"
              />

              <input
                type="email"
                maxLength={254}
                placeholder="Email (optional)"
                value={newStaff.email}
                onChange={e =>
                  setNewStaff(prev => ({
                    ...prev,
                    email: e.target.value,
                  }))
                }
                className="rounded-xl border p-3"
              />

              <input
                required
                type="password"
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                placeholder="Password (at least 12 characters)"
                value={newStaff.password}
                onChange={e =>
                  setNewStaff(prev => ({
                    ...prev,
                    password: e.target.value,
                  }))
                }
                className="rounded-xl border p-3"
              />

              <select
                value={newStaff.role}
                onChange={e =>
                  setNewStaff(prev => ({
                    ...prev,
                    role: e.target.value,
                  }))
                }
                className="rounded-xl border p-3 sm:col-span-2"
              >
                <option value="road_damage_safety_department">
                  Road Damage Safety Department
                </option>
                <option value="admin">Administrator</option>
              </select>

              <button
                type="submit"
                disabled={!!busy}
                className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 p-3 text-white disabled:opacity-50 sm:col-span-2"
              >
                {busy === "create" && (
                  <LoaderCircle size={17} className="animate-spin" />
                )}
                Create Staff Account
              </button>
            </form>
          </section>

          <section className="rounded-2xl border bg-white p-6">
            <div className="flex items-center justify-between gap-3">
              <h3 className="flex items-center gap-2 text-lg font-bold">
                <Users size={21} /> Staff Accounts
              </h3>
              <button
                type="button"
                disabled={!!busy}
                onClick={() =>
                  action("refresh", async () => {}, "Accounts refreshed.")
                }
                aria-label="Refresh staff accounts"
              >
                <RefreshCw size={19} />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {staff.map(user => (
                <div
                  key={user.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
                >
                  <div>
                    <p className="font-semibold">{user.full_name}</p>
                    <p className="text-sm text-slate-600">
                      {user.username}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {user.role === "admin"
                        ? "Administrator"
                        : "Road Damage Safety Department"}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={!!busy || user.id === session.user.id}
                    onClick={() => changeActive(user)}
                    className={`rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50 ${
                      user.is_active
                        ? "bg-red-50 text-red-700"
                        : "bg-green-50 text-green-700"
                    }`}
                  >
                    {user.is_active ? "Disable" : "Enable"}
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border bg-white p-6">
            <h3 className="text-lg font-bold">
              Pending Public Comments ({comments.length})
            </h3>

            <div className="mt-4 space-y-3">
              {comments.length === 0 && (
                <p className="text-sm text-slate-500">
                  No comments awaiting approval.
                </p>
              )}

              {comments.map(comment => (
                <div key={comment.id} className="rounded-xl border p-4">
                  <p className="font-semibold">
                    {comment.author_name}
                  </p>
                  <p className="text-xs text-slate-500">
                    Report: {comment.tracking_id}
                  </p>
                  <p className="mt-3 whitespace-pre-wrap break-words text-sm">
                    {comment.message}
                  </p>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => moderate(comment.id, "approved")}
                      className="flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2 text-white disabled:opacity-50"
                    >
                      <CheckCircle2 size={17} /> Approve
                    </button>

                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => moderate(comment.id, "rejected")}
                      className="flex items-center gap-2 rounded-lg bg-red-50 px-4 py-2 text-red-700 disabled:opacity-50"
                    >
                      <XCircle size={17} /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
