
import React, { useEffect, useState } from "react";
import {
  Activity, Bell, Camera, CheckCircle2,
  ClipboardList, LoaderCircle, LogOut,
  MapPin, MessageSquare, RefreshCw,
  ShieldCheck, XCircle
} from "lucide-react";

const API = "http://127.0.0.1:8001";
const DEPARTMENT = "road_damage_safety_department";

const TRANSITIONS = {
  Submitted: ["Under Review", "Rejected"],
  "Under Review": ["Assigned", "Rejected"],
  Assigned: ["In Progress", "Rejected"],
  "In Progress": ["Resolved", "Rejected"],
  Resolved: [],
  Rejected: [],
};

const SCORE_LABELS = [
  ["extent", "Damage Extent", ["Small", "Moderate", "Large"]],
  ["depth", "Depth / Deformation", ["Minor", "Moderate", "Severe"]],
  ["traffic", "Traffic Impact", ["Low", "Moderate", "High"]],
  ["safety", "Safety Exposure", ["Low", "Moderate", "High"]],
];

function dateText(value) {
  if (!value) return "Not available";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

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

function initialSeverity() {
  return {
    extent: 1,
    depth: 1,
    traffic: 1,
    safety: 1,
    emergency_verified: false,
    note: "",
  };
}

export default function DepartmentDashboard({
  requiredRole = DEPARTMENT,
  onSessionChange,
}) {
  const [loginForm, setLoginForm] = useState({
    username: "",
    password: "",
  });

  const [session, setSession] = useState(null);
  const [activeTab, setActiveTab] = useState("reports");

  const [overview, setOverview] = useState({});
  const [reports, setReports] = useState([]);
  const [notifications, setNotifications] = useState([]);

  const [severity, setSeverity] = useState({});
  const [selectedStatuses, setSelectedStatuses] = useState({});
  const [statusNotes, setStatusNotes] = useState({});
  const [replies, setReplies] = useState({});

  const [openedImage, setOpenedImage] = useState(null);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const token = session?.token || "";
  const staffRole = session?.user?.role;

  useEffect(() => {
    return () => {
      if (openedImage?.url) URL.revokeObjectURL(openedImage.url);
    };
  }, [openedImage]);

  async function api(path, options = {}, accessToken = token) {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(options.body
          ? { "Content-Type": "application/json" }
          : {}),
        ...(options.headers || {}),
      },
    });

    return parseResponse(response);
  }

  async function loadDashboard(accessToken = token) {
    const [stats, reportData, notificationData] = await Promise.all([
      api("/api/admin/overview", {}, accessToken),
      api("/api/admin/reports?limit=200", {}, accessToken),
      api("/api/admin/notifications?limit=200", {}, accessToken),
    ]);

    setOverview(stats);
    setReports(reportData.reports || []);
    setNotifications(notificationData.notifications || []);
  }

  async function login(event) {
    event.preventDefault();
    setError("");
    setSuccess("");
    setWorking("login");

    let issuedToken = "";

    try {
      const response = await fetch(`${API}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: loginForm.username.trim(),
          password: loginForm.password,
        }),
      });

      const data = await parseResponse(response);
      issuedToken = data.access_token || "";

      if (!issuedToken || data.user?.role !== requiredRole) {
        throw new Error(
          requiredRole === "admin"
            ? "Administrator credentials are required."
            : "Road Damage Safety Department credentials are required."
        );
      }

      await loadDashboard(issuedToken);

      const next = {
        token: issuedToken,
        user: data.user,
      };

      setSession(next);
      onSessionChange?.(next);
      setLoginForm(prev => ({ ...prev, password: "" }));
      setSuccess("Signed in successfully.");
    } catch (err) {
      if (issuedToken) {
        await fetch(`${API}/api/auth/logout`, {
          method: "POST",
          headers: { Authorization: `Bearer ${issuedToken}` },
        }).catch(() => {});
      }
      setError(err.message);
    } finally {
      setWorking("");
    }
  }

  async function logout() {
    setWorking("logout");

    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch {
      // Clear local session regardless.
    }

    setSession(null);
    onSessionChange?.(null);
    setLoginForm({ username: "", password: "" });
    setReports([]);
    setOverview({});
    setNotifications([]);
    setOpenedImage(null);
    setSeverity({});
    setSelectedStatuses({});
    setStatusNotes({});
    setReplies({});
    setActiveTab("reports");
    setError("");
    setSuccess("");
    setWorking("");
  }

  async function action(key, callback, message, refresh = true) {
    setWorking(key);
    setError("");
    setSuccess("");

    try {
      const result = await callback();
      if (refresh) await loadDashboard();
      setSuccess(message);
      return result;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setWorking("");
    }
  }

  async function viewImage(trackingId) {
    await action(
      `image-${trackingId}`,
      async () => {
        const response = await fetch(
          `${API}/api/admin/reports/${encodeURIComponent(trackingId)}/image`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        if (!response.ok) {
          await parseResponse(response);
          return;
        }

        const blob = await response.blob();

        setOpenedImage({
          trackingId,
          url: URL.createObjectURL(blob),
        });
      },
      "Road image loaded.",
      false
    );
  }

  function getSeverity(trackingId) {
    return severity[trackingId] || initialSeverity();
  }

  function updateSeverity(trackingId, field, value) {
    setSeverity(prev => ({
      ...prev,
      [trackingId]: {
        ...(prev[trackingId] || initialSeverity()),
        [field]: value,
      },
    }));
  }

  async function assessSeverity(trackingId) {
    const values = getSeverity(trackingId);

    await action(
      `severity-${trackingId}`,
      () =>
        api(
          `/api/admin/reports/${encodeURIComponent(trackingId)}/severity`,
          {
            method: "POST",
            body: JSON.stringify(values),
          }
        ),
      "Provisional severity calculated. Verify after reviewing the measurements."
    );
  }

  async function verifySeverity(trackingId) {
    if (
      !window.confirm(
        "Confirm this severity assessment after staff review?"
      )
    ) {
      return;
    }

    await action(
      `verify-${trackingId}`,
      () =>
        api(
          `/api/admin/reports/${encodeURIComponent(trackingId)}/severity/verify`,
          {
            method: "PATCH",
            body: JSON.stringify({
              note: "Assessment verified by authorized staff.",
            }),
          }
        ),
      "Severity verified successfully."
    );
  }

  async function updateStatus(report) {
    const id = report.tracking_id;
    const status = selectedStatuses[id];
    const note = (statusNotes[id] || "").trim();

    if (!status) {
      setError("Select the next report status.");
      return;
    }

    if (status === "Rejected" && !note) {
      setError("A rejection reason is required.");
      return;
    }

    await action(
      `status-${id}`,
      async () => {
        await api(
          `/api/admin/reports/${encodeURIComponent(id)}/status`,
          {
            method: "PATCH",
            body: JSON.stringify({ status, note }),
          }
        );

        setSelectedStatuses(prev => ({ ...prev, [id]: "" }));
        setStatusNotes(prev => ({ ...prev, [id]: "" }));
      },
      `Status updated for ${id}.`
    );
  }

  async function publishReply(trackingId) {
    const message = (replies[trackingId] || "").trim();

    if (!message) {
      setError("Enter an official reply.");
      return;
    }

    await action(
      `reply-${trackingId}`,
      async () => {
        await api(
          `/api/admin/reports/${encodeURIComponent(trackingId)}/reply`,
          {
            method: "POST",
            body: JSON.stringify({ message }),
          }
        );

        setReplies(prev => ({ ...prev, [trackingId]: "" }));
      },
      "Official reply published.",
      false
    );
  }

  if (!session) {
    return (
      <section className="mx-auto max-w-md rounded-2xl border bg-white p-7 shadow-sm">
        <ShieldCheck size={36} className="mb-4 text-indigo-600" />

        <h2 className="text-2xl font-bold">
          {requiredRole === "admin"
            ? "Administrator Login"
            : "Road Damage Safety Department Login"}
        </h2>

        <p className="mt-2 text-sm text-slate-500">
          Authorized personnel only.
        </p>

        <form onSubmit={login} className="mt-5 space-y-4">
          <input
            required
            autoComplete="username"
            value={loginForm.username}
            onChange={e =>
              setLoginForm(prev => ({
                ...prev,
                username: e.target.value,
              }))
            }
            placeholder="Username"
            className="w-full rounded-xl border p-3"
          />

          <input
            required
            type="password"
            autoComplete="current-password"
            value={loginForm.password}
            onChange={e =>
              setLoginForm(prev => ({
                ...prev,
                password: e.target.value,
              }))
            }
            placeholder="Password"
            className="w-full rounded-xl border p-3"
          />

          <button
            type="submit"
            disabled={!!working}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 p-3 font-semibold text-white disabled:opacity-50"
          >
            {working === "login" && (
              <LoaderCircle size={18} className="animate-spin" />
            )}
            Sign In
          </button>
        </form>

        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">
            {staffRole === "admin"
              ? "Administrator — Road Management"
              : "Road Damage Safety Department"}
          </h2>
          <p className="text-sm text-slate-500">
            {session.user.full_name}
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            disabled={!!working}
            onClick={() =>
              action(
                "refresh",
                () => loadDashboard(),
                "Dashboard refreshed.",
                false
              )
            }
            className="flex items-center gap-2 rounded-lg border bg-white px-4 py-2 disabled:opacity-50"
          >
            <RefreshCw size={17} /> Refresh
          </button>

          <button
            type="button"
            disabled={!!working}
            onClick={logout}
            className="flex items-center gap-2 rounded-lg bg-red-50 px-4 py-2 text-red-700 disabled:opacity-50"
          >
            <LogOut size={17} /> Logout
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ["Total Reports", overview.total_reports ?? 0],
          ["Pending AI", overview.pending_detection ?? 0],
          ["Pending Severity", overview.pending_severity ?? 0],
          ["High Severity", overview.high_severity_reports ?? 0],
        ].map(([label, count]) => (
          <div key={label} className="rounded-xl border bg-white p-4">
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-bold">{count}</p>
          </div>
        ))}
      </div>

      {overview.unverified_emergency_flags > 0 && (
        <div className="rounded-xl bg-red-50 p-4 font-semibold text-red-800">
          {overview.unverified_emergency_flags} reported emergency
          hazard(s) need staff verification.
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
          {error}
        </p>
      )}

      {success && (
        <p role="status" className="rounded-xl bg-green-50 p-4 text-sm text-green-700">
          {success}
        </p>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setActiveTab("reports")}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 ${
            activeTab === "reports"
              ? "bg-indigo-600 text-white"
              : "border bg-white"
          }`}
        >
          <ClipboardList size={18} /> Road Reports
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("notifications")}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 ${
            activeTab === "notifications"
              ? "bg-indigo-600 text-white"
              : "border bg-white"
          }`}
        >
          <Bell size={18} /> Notifications
        </button>
      </div>

      {activeTab === "reports" && (
        <div className="space-y-5">
          {reports.length === 0 && (
            <p className="rounded-xl border bg-white p-6">
              No reports available.
            </p>
          )}

          {reports.map(report => {
            const id = report.tracking_id;
            const scores = getSeverity(id);
            const totalScore =
              scores.extent +
              scores.depth +
              scores.traffic +
              scores.safety;

            const calculatedLevel =
              scores.emergency_verified || totalScore >= 9
                ? "High"
                : totalScore >= 6
                ? "Medium"
                : "Low";

            const pendingAI =
              report.predicted_class === "Pending Department Review";

            return (
              <article
                key={id}
                className="rounded-2xl border bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-lg font-bold">{id}</h3>
                  <span className="rounded-full bg-indigo-50 px-3 py-1 text-sm text-indigo-800">
                    {report.status}
                  </span>
                </div>

                <p className="mt-2 text-xs text-slate-500">
                  Submitted: {dateText(report.created_at)}
                </p>

                <p className="mt-3 whitespace-pre-wrap break-words text-sm">
                  {report.description || "No description provided."}
                </p>

                {report.location_label && (
                  <p className="mt-2 flex items-center gap-2 text-sm">
                    <MapPin size={16} />
                    {report.location_label}
                  </p>
                )}

                {Boolean(report.location_consent) &&
                  report.latitude != null &&
                  report.longitude != null && (
                    <div className="mt-3 rounded-xl bg-blue-50 p-3 text-sm text-blue-800">
                      <p>
                        GPS: {report.latitude}, {report.longitude}
                      </p>
                      <a
                        href={`https://www.google.com/maps?q=${encodeURIComponent(
                          `${report.latitude},${report.longitude}`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-block font-semibold underline"
                      >
                        View Location on Map
                      </a>
                    </div>
                  )}

                {Boolean(report.emergency_reported) && (
                  <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">
                    Citizen-reported possible emergency hazard.
                    Department verification required.
                  </p>
                )}

                <div className="mt-4 rounded-xl bg-slate-50 p-4">
                  <h4 className="font-semibold">AI Damage Detection</h4>

                  <p className="mt-2 text-sm">
                    Result: {report.predicted_class || "Pending"}
                  </p>

                  {!pendingAI && (
                    <p className="text-sm">
                      Confidence:{" "}
                      {Number(report.confidence_percent || 0).toFixed(2)}%
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!!working}
                      onClick={() => viewImage(id)}
                      className="flex items-center gap-2 rounded-lg border bg-white px-4 py-2 text-sm disabled:opacity-50"
                    >
                      <Camera size={17} /> View Image
                    </button>

                    <button
                      type="button"
                      disabled={!!working}
                      onClick={() =>
                        action(
                          `detect-${id}`,
                          () =>
                            api(
                              `/api/admin/reports/${encodeURIComponent(id)}/detect`,
                              { method: "POST" }
                            ),
                          "DACT-Net detection completed."
                        )
                      }
                      className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white disabled:opacity-50"
                    >
                      <Activity size={17} />
                      {pendingAI ? "Run AI Detection" : "Run AI Again"}
                    </button>
                  </div>

                  {openedImage?.trackingId === id && (
                    <div className="mt-4">
                      <img
                        src={openedImage.url}
                        alt={`Road damage for ${id}`}
                        className="max-h-80 w-full rounded-xl object-contain"
                      />
                      <button
                        type="button"
                        onClick={() => setOpenedImage(null)}
                        className="mt-2 text-sm text-indigo-700"
                      >
                        Close Image
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-5 rounded-xl border p-4">
                  <h4 className="text-lg font-semibold">
                    Road Severity Assessment
                  </h4>

                  <p className="mt-2 text-sm">
                    Current:{" "}
                    <strong>
                      {report.severity_level || "Not assessed"}
                    </strong>{" "}
                    ({report.severity_status || "Pending"})
                  </p>

                  <p className="mt-2 text-xs text-slate-500">
                    Score each factor from 1 to 3.
                    These rules require staff verification.
                  </p>

                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {SCORE_LABELS.map(([key, label, options]) => (
                      <label key={key} className="text-sm font-semibold">
                        {label}
                        <select
                          value={scores[key]}
                          onChange={e =>
                            updateSeverity(id, key, Number(e.target.value))
                          }
                          className="mt-2 w-full rounded-lg border p-3 font-normal"
                        >
                          {options.map((option, index) => (
                            <option key={option} value={index + 1}>
                              {index + 1} — {option}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>

                  <label className="mt-4 flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={scores.emergency_verified}
                      onChange={e =>
                        updateSeverity(
                          id,
                          "emergency_verified",
                          e.target.checked
                        )
                      }
                      className="mt-1"
                    />
                    Verified immediate safety hazard
                  </label>

                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={scores.note}
                    onChange={e =>
                      updateSeverity(id, "note", e.target.value)
                    }
                    placeholder="Assessment observations and measurements"
                    className="mt-3 w-full rounded-lg border p-3 text-sm"
                  />

                  <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
                    Proposed severity:{" "}
                    <strong>{calculatedLevel}</strong>{" "}
                    (score {totalScore}/12)
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!!working}
                      onClick={() => assessSeverity(id)}
                      className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      Calculate Provisional Severity
                    </button>

                    {report.severity_status === "Provisional" && (
                      <button
                        type="button"
                        disabled={!!working}
                        onClick={() => verifySeverity(id)}
                        className="flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2 text-sm text-white disabled:opacity-50"
                      >
                        <CheckCircle2 size={17} />
                        Verify Severity
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-5 rounded-xl border p-4">
                  <h4 className="font-semibold">Repair Status</h4>

                  {(TRANSITIONS[report.status] || []).length ? (
                    <>
                      <select
                        value={selectedStatuses[id] || ""}
                        onChange={e =>
                          setSelectedStatuses(prev => ({
                            ...prev,
                            [id]: e.target.value,
                          }))
                        }
                        className="mt-3 w-full rounded-lg border p-3"
                      >
                        <option value="">Choose Next Status</option>
                        {TRANSITIONS[report.status].map(status => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>

                      <textarea
                        rows={2}
                        maxLength={1000}
                        value={statusNotes[id] || ""}
                        onChange={e =>
                          setStatusNotes(prev => ({
                            ...prev,
                            [id]: e.target.value,
                          }))
                        }
                        placeholder="Status note (required for rejection)"
                        className="mt-3 w-full rounded-lg border p-3"
                      />

                      <button
                        type="button"
                        disabled={!!working || !selectedStatuses[id]}
                        onClick={() => updateStatus(report)}
                        className="mt-3 rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white disabled:opacity-50"
                      >
                        Save Status
                      </button>
                    </>
                  ) : (
                    <p className="mt-2 text-sm text-slate-500">
                      This report has reached a final status.
                    </p>
                  )}
                </div>

                <div className="mt-5 rounded-xl border p-4">
                  <h4 className="flex items-center gap-2 font-semibold">
                    <MessageSquare size={18} /> Official Reply
                  </h4>

                  <textarea
                    rows={3}
                    maxLength={1200}
                    value={replies[id] || ""}
                    onChange={e =>
                      setReplies(prev => ({
                        ...prev,
                        [id]: e.target.value,
                      }))
                    }
                    placeholder="Write an official response"
                    className="mt-3 w-full rounded-lg border p-3"
                  />

                  <button
                    type="button"
                    disabled={!!working || !replies[id]?.trim()}
                    onClick={() => publishReply(id)}
                    className="mt-3 rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white disabled:opacity-50"
                  >
                    Publish Reply
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {activeTab === "notifications" && (
        <div className="space-y-3">
          {notifications.length === 0 && (
            <p className="rounded-xl border bg-white p-5">
              No notifications available.
            </p>
          )}

          {notifications.map(item => (
            <div key={item.id} className="rounded-xl border bg-white p-4">
              <p className="font-semibold">{item.message}</p>
              <p className="mt-1 text-xs text-slate-500">
                {item.tracking_id} · {dateText(item.created_at)}
              </p>

              {!item.is_read && (
                <button
                  type="button"
                  disabled={!!working}
                  onClick={() =>
                    action(
                      `notification-${item.id}`,
                      () =>
                        api(
                          `/api/admin/notifications/${item.id}/read`,
                          { method: "PATCH" }
                        ),
                      "Notification marked as read."
                    )
                  }
                  className="mt-3 text-sm font-semibold text-indigo-700 disabled:opacity-50"
                >
                  Mark as Read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
