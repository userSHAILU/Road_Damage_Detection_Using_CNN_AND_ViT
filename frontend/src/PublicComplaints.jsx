
import React, { useEffect, useState } from "react";
import {
  AlertCircle, ClipboardList, LoaderCircle,
  MessageSquare, RefreshCw, Search
} from "lucide-react";

import ReportComments from "./ReportComments";

const API = "http://127.0.0.1:8001";

const STATUSES = [
  "",
  "Submitted",
  "Under Review",
  "Assigned",
  "In Progress",
  "Resolved",
  "Rejected",
];

function formatDate(value) {
  if (!value) return "Not available";

  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString();
}

export default function PublicComplaints({ citizenSession = null }) {
  const [complaints, setComplaints] = useState([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [opened, setOpened] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const limit = 20;

  useEffect(() => {
    const controller = new AbortController();

    async function loadComplaints() {
      setLoading(true);
      setError("");

      try {
        const params = new URLSearchParams({
          limit: String(limit),
          offset: String(offset),
        });

        if (status) params.set("status", status);

        const response = await fetch(
          `${API}/api/complaints?${params}`,
          { signal: controller.signal }
        );

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            typeof data.detail === "string"
              ? data.detail
              : "Unable to load complaints."
          );
        }

        if (!controller.signal.aborted) {
          setComplaints(data.complaints || []);
          setTotal(data.total || 0);
        }
      } catch (err) {
        if (err.name !== "AbortError") {
          setError(err.message);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    loadComplaints();

    return () => controller.abort();
  }, [status, offset, refresh]);

  const visible = complaints.filter(item => {
    const term = search.trim().toLowerCase();

    if (!term) return true;

    return [
      item.tracking_id,
      item.description,
      item.location_label,
    ].some(value => String(value || "").toLowerCase().includes(term));
  });

  const severityColor = level => {
    if (level === "High") return "bg-red-100 text-red-800";
    if (level === "Medium") return "bg-amber-100 text-amber-800";
    if (level === "Low") return "bg-green-100 text-green-800";
    return "bg-slate-100 text-slate-600";
  };

  return (
    <section className="mx-auto max-w-5xl space-y-5">
      <div>
        <h2 className="flex items-center gap-2 text-2xl font-bold">
          <ClipboardList size={25} className="text-indigo-600" />
          Public Road Complaints
        </h2>
        <p className="mt-2 text-sm text-slate-500">
          View submitted complaints, general locations,
          verified severity and maintenance progress.
        </p>
      </div>

      <div className="grid gap-3 rounded-2xl border bg-white p-5 sm:grid-cols-3">
        <label className="sm:col-span-2">
          <span className="mb-2 block text-sm font-semibold">
            Search This Page
          </span>
          <div className="relative">
            <Search size={18} className="absolute left-3 top-3 text-slate-400" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Tracking ID, road or description"
              className="w-full rounded-xl border py-3 pl-10 pr-3"
            />
          </div>
        </label>

        <label>
          <span className="mb-2 block text-sm font-semibold">
            Status
          </span>
          <select
            value={status}
            onChange={e => {
              setStatus(e.target.value);
              setOffset(0);
              setOpened("");
            }}
            className="w-full rounded-xl border p-3"
          >
            {STATUSES.map(value => (
              <option key={value} value={value}>
                {value || "All Statuses"}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">
          {total} public complaint(s)
        </p>
        <button
          type="button"
          onClick={() => setRefresh(prev => prev + 1)}
          className="flex items-center gap-2 text-sm font-semibold text-indigo-700"
        >
          <RefreshCw size={17} /> Refresh
        </button>
      </div>

      {error && (
        <p role="alert" className="flex items-center gap-2 rounded-xl bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle size={18} /> {error}
        </p>
      )}

      {loading && (
        <p className="flex items-center gap-2 py-5 text-sm text-slate-500">
          <LoaderCircle size={18} className="animate-spin" />
          Loading complaints...
        </p>
      )}

      {!loading && visible.length === 0 && (
        <p className="rounded-xl border bg-white p-6 text-slate-500">
          No matching complaints found on this page.
        </p>
      )}

      {visible.map(complaint => (
        <article
          key={complaint.tracking_id}
          className="rounded-2xl border bg-white p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-bold">
              {complaint.tracking_id}
            </h3>
            <span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-semibold text-indigo-800">
              {complaint.status}
            </span>
          </div>

          <p className="mt-3 whitespace-pre-wrap break-words text-sm text-slate-700">
            {complaint.description || "No description provided."}
          </p>

          {complaint.location_label && (
            <p className="mt-2 text-sm text-slate-500">
              Area: {complaint.location_label}
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
            <span className="text-slate-500">
              {formatDate(complaint.created_at)}
            </span>

            <span className={`rounded-full px-3 py-1 font-semibold ${
              severityColor(complaint.severity_level)
            }`}>
              {complaint.severity_level
                ? `${complaint.severity_level} Severity`
                : "Severity Pending"}
            </span>
          </div>

          <button
            type="button"
            onClick={() =>
              setOpened(prev =>
                prev === complaint.tracking_id
                  ? ""
                  : complaint.tracking_id
              )
            }
            className="mt-4 flex items-center gap-2 rounded-lg bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700"
          >
            <MessageSquare size={17} />
            {opened === complaint.tracking_id
              ? "Hide Comments"
              : "View Comments / Reply"}
          </button>

          {opened === complaint.tracking_id && (
            <ReportComments
              trackingId={complaint.tracking_id}
              citizenSession={citizenSession}
            />
          )}
        </article>
      ))}

      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={offset === 0}
          onClick={() => setOffset(prev => Math.max(0, prev - limit))}
          className="rounded-xl border bg-white px-4 py-2 text-sm disabled:opacity-40"
        >
          Previous
        </button>

        <span className="text-sm text-slate-500">
          Page {Math.floor(offset / limit) + 1} of{" "}
          {Math.max(1, Math.ceil(total / limit))}
        </span>

        <button
          type="button"
          disabled={offset + limit >= total}
          onClick={() => setOffset(prev => prev + limit)}
          className="rounded-xl border bg-white px-4 py-2 text-sm disabled:opacity-40"
        >
          Next
        </button>
      </div>

      <p className="text-xs text-slate-500">
        Search filters the current page. Exact GPS coordinates,
        personal accounts and AI prediction details are not published.
      </p>
    </section>
  );
}
