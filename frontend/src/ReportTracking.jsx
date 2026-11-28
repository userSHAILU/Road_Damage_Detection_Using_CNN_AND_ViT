
import React, { useEffect, useState } from "react";
import {
  Activity, CheckCircle2, Clock3,
  LoaderCircle, Search, ShieldCheck, XCircle
} from "lucide-react";

import ReportComments from "./ReportComments";

const API = "http://127.0.0.1:8001";

const STEPS = [
  "Submitted",
  "Under Review",
  "Assigned",
  "In Progress",
  "Resolved",
];

function formatDate(value) {
  if (!value) return "Not available";

  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

export default function ReportTracking({
  initialTrackingId = "",
  citizenSession = null,
}) {
  const [query, setQuery] = useState(initialTrackingId);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [refreshNumber, setRefreshNumber] = useState(0);

  async function loadReport(id, signal) {
    const trackingId = id.trim().toUpperCase();

    if (!trackingId) {
      setError("Enter a tracking ID.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `${API}/api/reports/${encodeURIComponent(trackingId)}`,
        { signal }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          typeof data.detail === "string"
            ? data.detail
            : "Report not found."
        );
      }

      if (!signal?.aborted) {
        setReport(data.report);
        setQuery(trackingId);
        setRefreshNumber(prev => prev + 1);
      }
    } catch (err) {
      if (err.name !== "AbortError" && !signal?.aborted) {
        setReport(null);
        setError(err.message);
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    if (!initialTrackingId) return;

    const controller = new AbortController();
    setQuery(initialTrackingId);
    loadReport(initialTrackingId, controller.signal);

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTrackingId]);

  const currentStep = report
    ? STEPS.indexOf(report.status)
    : -1;

  return (
    <section className="mx-auto max-w-4xl space-y-5">
      <div className="rounded-2xl border bg-white p-6">
        <h2 className="text-2xl font-bold">
          Track Road Damage Report
        </h2>
        <p className="mt-2 text-sm text-slate-500">
          Use your report tracking ID to check repair progress.
        </p>

        <form
          onSubmit={event => {
            event.preventDefault();
            loadReport(query);
          }}
          className="mt-5 flex flex-col gap-3 sm:flex-row"
        >
          <input
            required
            maxLength={50}
            value={query}
            onChange={e => setQuery(e.target.value)}
            aria-label="Report tracking ID"
            placeholder="RD-XXXXXXXXXXXX"
            className="min-w-0 flex-1 rounded-xl border p-3 uppercase"
          />

          <button
            type="submit"
            disabled={loading}
            className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-white disabled:opacity-50"
          >
            {loading ? (
              <LoaderCircle size={18} className="animate-spin" />
            ) : (
              <Search size={18} />
            )}
            Track
          </button>
        </form>

        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
      </div>

      {report && (
        <>
          <div className="rounded-2xl border bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="break-all text-xl font-bold">
                {report.tracking_id}
              </h3>

              <span className="rounded-full bg-indigo-100 px-3 py-2 text-sm font-semibold text-indigo-800">
                {report.status}
              </span>
            </div>

            <div className="mt-5 grid gap-4 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
              <p><strong>Submitted:</strong> {formatDate(report.created_at)}</p>
              <p><strong>Updated:</strong> {formatDate(report.updated_at)}</p>
              <p>
                <strong>Verified Severity:</strong>{" "}
                {report.severity_level || "Pending"}
              </p>
              <p>
                <strong>Area:</strong>{" "}
                {report.location_label || "Not specified"}
              </p>
            </div>

            <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-7">
              {report.description || "No description provided."}
            </p>
          </div>

          <div className="rounded-2xl border bg-white p-6">
            <h3 className="mb-5 flex items-center gap-2 text-lg font-bold">
              <Activity size={21} className="text-indigo-600" />
              Repair Progress
            </h3>

            {report.status === "Rejected" ? (
              <p className="flex items-center gap-2 rounded-xl bg-red-50 p-4 text-sm text-red-700">
                <XCircle size={19} />
                This report was rejected. Review the status history.
              </p>
            ) : (
              <div className="space-y-4">
                {STEPS.map((step, index) => (
                  <div key={step} className="flex items-center gap-3">
                    <span
                      className={`flex h-9 w-9 items-center justify-center rounded-full ${
                        index <= currentStep
                          ? "bg-indigo-600 text-white"
                          : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      {index <= currentStep
                        ? <CheckCircle2 size={19} />
                        : <Clock3 size={18} />}
                    </span>

                    <span className={
                      index <= currentStep
                        ? "font-semibold text-indigo-800"
                        : "text-slate-400"
                    }>
                      {step}
                      {index === currentStep && " (Current)"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border bg-white p-6">
            <h3 className="text-lg font-bold">Status History</h3>

            <div className="mt-4 space-y-3">
              {(report.history || []).map((entry, index) => (
                <article
                  key={`${entry.created_at}-${index}`}
                  className="rounded-xl bg-slate-50 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <strong>{entry.new_status}</strong>
                    <time className="text-xs text-slate-500">
                      {formatDate(entry.created_at)}
                    </time>
                  </div>

                  {entry.note && (
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm">
                      {entry.note}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </div>

          <ReportComments
            key={`${report.tracking_id}-${refreshNumber}`}
            trackingId={report.tracking_id}
            citizenSession={citizenSession}
          />
        </>
      )}

      {!report && !loading && (
        <p className="flex items-center gap-2 rounded-xl bg-indigo-50 p-4 text-sm text-indigo-800">
          <ShieldCheck size={19} />
          Tracking is public. Restricted AI predictions and exact GPS
          coordinates remain available only to authorized staff.
        </p>
      )}
    </section>
  );
}
