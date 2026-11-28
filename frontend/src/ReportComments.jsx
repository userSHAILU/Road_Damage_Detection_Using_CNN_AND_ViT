
import React, { useEffect, useState } from "react";
import {
  CheckCircle2, LoaderCircle, MessageSquare,
  RefreshCw, Send, ShieldCheck
} from "lucide-react";

const API = "http://127.0.0.1:8001";

function formatDate(value) {
  if (!value) return "";

  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

export default function ReportComments({
  trackingId,
  citizenSession = null,
}) {
  const [comments, setComments] = useState([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!trackingId) return;

    const controller = new AbortController();

    async function loadComments() {
      setLoading(true);
      setError("");

      try {
        const response = await fetch(
          `${API}/api/reports/${encodeURIComponent(trackingId)}/comments`,
          { signal: controller.signal }
        );

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            typeof data.detail === "string"
              ? data.detail
              : "Unable to load comments."
          );
        }

        if (!controller.signal.aborted) {
          setComments(data.comments || []);
        }
      } catch (err) {
        if (err.name !== "AbortError") {
          setError(err.message);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    loadComments();

    return () => controller.abort();
  }, [trackingId, refresh]);

  async function submitComment(event) {
    event.preventDefault();

    if (!citizenSession?.token) {
      setError("Please sign in as a citizen first.");
      return;
    }

    if (!message.trim()) {
      setError("Enter your comment.");
      return;
    }

    setSubmitting(true);
    setError("");
    setSuccess("");

    try {
      const response = await fetch(
        `${API}/api/reports/${encodeURIComponent(trackingId)}/comments`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${citizenSession.token}`,
          },
          body: JSON.stringify({
            author_name: citizenSession.user.full_name,
            message: message.trim(),
          }),
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          typeof data.detail === "string"
            ? data.detail
            : "Unable to submit comment."
        );
      }

      setMessage("");
      setSuccess("Comment submitted for administrator approval.");
      setRefresh(prev => prev + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mt-5 rounded-2xl border bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-xl font-bold">
          <MessageSquare size={22} className="text-indigo-600" />
          Public Comments
        </h3>

        <button
          type="button"
          disabled={loading}
          onClick={() => setRefresh(prev => prev + 1)}
          className="flex items-center gap-2 rounded-lg border px-4 py-2 text-sm disabled:opacity-50"
        >
          <RefreshCw size={17} />
          Refresh
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {success && (
        <p role="status" className="mt-4 flex items-center gap-2 rounded-xl bg-green-50 p-3 text-sm text-green-700">
          <CheckCircle2 size={18} /> {success}
        </p>
      )}

      {loading && (
        <p className="mt-4 flex items-center gap-2 text-sm text-slate-500">
          <LoaderCircle size={18} className="animate-spin" />
          Loading comments...
        </p>
      )}

      <div className="mt-5 space-y-3">
        {!loading && comments.length === 0 && (
          <p className="rounded-xl bg-slate-50 p-5 text-sm text-slate-500">
            No approved comments yet.
          </p>
        )}

        {comments.map(comment => {
          const official = comment.author_role === "admin";

          return (
            <article
              key={comment.id}
              className={`rounded-xl border p-4 ${
                official
                  ? "border-indigo-200 bg-indigo-50"
                  : "bg-slate-50"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  {comment.author_name}
                </p>

                {official && (
                  <span className="flex items-center gap-1 rounded-full bg-indigo-600 px-3 py-1 text-xs text-white">
                    <ShieldCheck size={13} />
                    Official Staff
                  </span>
                )}
              </div>

              <p className="mt-2 text-xs text-slate-500">
                {formatDate(comment.created_at)}
              </p>

              <p className="mt-3 whitespace-pre-wrap break-words text-sm">
                {comment.message}
              </p>
            </article>
          );
        })}
      </div>

      {citizenSession ? (
        <form
          onSubmit={submitComment}
          className="mt-6 space-y-3 border-t pt-5"
        >
          <h4 className="font-semibold">Add a Comment</h4>
          <p className="text-xs text-slate-500">
            Commenting as {citizenSession.user.full_name}.
            Please avoid sharing private information.
          </p>

          <textarea
            required
            rows={4}
            maxLength={1200}
            value={message}
            onChange={e => setMessage(e.target.value)}
            placeholder="Enter your comment"
            className="w-full rounded-xl border p-3"
          />

          <button
            type="submit"
            disabled={submitting || !message.trim()}
            className="flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-white disabled:opacity-50"
          >
            {submitting ? (
              <LoaderCircle size={18} className="animate-spin" />
            ) : (
              <Send size={18} />
            )}
            Submit Comment
          </button>
        </form>
      ) : (
        <p className="mt-6 rounded-xl bg-indigo-50 p-4 text-sm text-indigo-800">
          Sign in through Citizen Login to add a public comment.
          Approved comments remain visible to everyone.
        </p>
      )}
    </section>
  );
}
