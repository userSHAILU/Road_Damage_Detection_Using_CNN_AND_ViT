
import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  Camera,
  CheckCircle2,
  ClipboardList,
  ImagePlus,
  LoaderCircle,
  LogOut,
  MapPin,
  MessageSquare,
  Search,
  ShieldCheck,
  UploadCloud,
  UserRound,
  X
} from "lucide-react";

import AdminDashboard from "./AdminDashboard";
import DepartmentDashboard from "./DepartmentDashboard";
import PublicComplaints from "./PublicComplaints";
import ReportTracking from "./ReportTracking";

const API = "http://127.0.0.1:8001";
const MAX_FILE_SIZE = 10 * 1024 * 1024;

const NAVIGATION = [
  ["admin", "Admin Dashboard", ShieldCheck],
  ["citizen", "Citizen Login", UserRound],
  ["department", "Department", Activity],
  ["tracking", "Track Reports", Search],
  ["submit", "Submit Report", UploadCloud],
  ["complaints", "Public Complaints", MessageSquare],
];

async function readResponse(response) {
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

export default function App() {
  const [page, setPage] = useState("citizen");
  const [authMode, setAuthMode] = useState("login");

  const [form, setForm] = useState({
    full_name: "",
    username: "",
    email: "",
    password: "",
    confirm: "",
  });

  const [citizen, setCitizen] = useState(null);
  const [image, setImage] = useState(null);
  const [preview, setPreview] = useState("");
  const [captureTime, setCaptureTime] = useState("");

  const [description, setDescription] = useState("");
  const [locationLabel, setLocationLabel] = useState("");
  const [locationConsent, setLocationConsent] = useState(false);
  const [gps, setGps] = useState(null);
  const [emergency, setEmergency] = useState(false);

  const [submitted, setSubmitted] = useState(null);
  const [trackingId, setTrackingId] = useState("");

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);

  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const fileInput = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const cameraRequest = useRef(0);
  const gpsRequest = useRef(0);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  useEffect(() => {
    return () => {
      cameraRequest.current += 1;
      streamRef.current?.getTracks().forEach(t => t.stop());
    };
  }, []);

  function clearMessages() {
    setError("");
    setSuccess("");
  }

  function stopCamera() {
    cameraRequest.current += 1;

    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setCameraOpen(false);
    setCameraReady(false);
  }

  function navigate(destination) {
    stopCamera();
    setPage(destination);
    clearMessages();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function updateForm(field, value) {
    setForm(prev => ({ ...prev, [field]: value }));
  }

  async function register(event) {
    event.preventDefault();
    clearMessages();

    if (form.password !== form.confirm) {
      setError("Passwords do not match.");
      return;
    }

    setBusy("register");

    try {
      await readResponse(
        await fetch(`${API}/api/auth/register`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            full_name: form.full_name.trim(),
            username: form.username.trim(),
            email: form.email.trim() || null,
            password: form.password,
          }),
        })
      );

      setAuthMode("login");
      setForm(prev => ({
        ...prev,
        password: "",
        confirm: "",
      }));

      setSuccess("Account created successfully. Please sign in.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function login(event) {
    event.preventDefault();
    clearMessages();
    setBusy("login");

    let issuedToken = "";

    try {
      const data = await readResponse(
        await fetch(`${API}/api/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: form.username.trim(),
            password: form.password,
          }),
        })
      );

      issuedToken = data.access_token || "";

      if (data.user?.role !== "citizen" || !issuedToken) {
        throw new Error(
          "Use Admin Dashboard or Department for staff accounts."
        );
      }

      setCitizen({
        user: data.user,
        token: issuedToken,
      });

      setForm(prev => ({
        ...prev,
        password: "",
        confirm: "",
      }));

      setSuccess(`Welcome, ${data.user.full_name}!`);
    } catch (err) {
      if (issuedToken) {
        await fetch(`${API}/api/auth/logout`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${issuedToken}`,
          },
        }).catch(() => {});
      }

      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function logout() {
    if (busy) return;

    stopCamera();

    if (citizen?.token) {
      await fetch(`${API}/api/auth/logout`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${citizen.token}`,
        },
      }).catch(() => {});
    }

    setCitizen(null);
    setImage(null);
    setPreview("");
    setSubmitted(null);
    setDescription("");
    setLocationLabel("");
    setEmergency(false);
    setCaptureTime("");

    gpsRequest.current += 1;
    setGps(null);
    setLocationConsent(false);
    setGpsLoading(false);

    setPage("citizen");
    clearMessages();
  }

  function selectImage(file) {
    clearMessages();

    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Select a JPG, PNG or WEBP image.");
      return;
    }

    if (!file.size || file.size > MAX_FILE_SIZE) {
      setError("Image size must be between 1 byte and 10 MB.");
      return;
    }

    setImage(file);
    setPreview(URL.createObjectURL(file));
    setCaptureTime(new Date().toISOString());
    setSubmitted(null);
  }

  async function openCamera() {
    clearMessages();
    stopCamera();

    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera requires permission and localhost or HTTPS.");
      return;
    }

    const requestId = ++cameraRequest.current;
    setCameraOpen(true);

    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });

      if (requestId !== cameraRequest.current) {
        media.getTracks().forEach(t => t.stop());
        return;
      }

      streamRef.current = media;

      if (videoRef.current) {
        videoRef.current.srcObject = media;
        await videoRef.current.play();
        if (requestId === cameraRequest.current) {
          setCameraReady(true);
        }
      }
    } catch (err) {
      if (requestId === cameraRequest.current) {
        stopCamera();
        setError(`Camera error: ${err.message}`);
      }
    }
  }

  function capturePhoto() {
    const video = videoRef.current;

    if (!video?.videoWidth) {
      setError("Camera is not ready.");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const ctx = canvas.getContext("2d");

    if (!ctx) {
      setError("Unable to capture image.");
      return;
    }

    ctx.drawImage(video, 0, 0);

    canvas.toBlob(blob => {
      if (!blob) {
        setError("Photo capture failed.");
        return;
      }

      stopCamera();

      selectImage(
        new File(
          [blob],
          `road-${Date.now()}.jpg`,
          { type: "image/jpeg" }
        )
      );
    }, "image/jpeg", 0.9);
  }

  function changeGpsConsent(value) {
    setLocationConsent(value);

    if (!value) {
      gpsRequest.current += 1;
      setGps(null);
      setGpsLoading(false);
    }
  }

  function getLocation() {
    if (!locationConsent) {
      setError("Enable location consent first.");
      return;
    }

    if (!navigator.geolocation) {
      setError("GPS is unavailable in this browser.");
      return;
    }

    const requestId = ++gpsRequest.current;
    setGpsLoading(true);
    clearMessages();

    navigator.geolocation.getCurrentPosition(
      position => {
        if (requestId !== gpsRequest.current) return;

        setGps({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        });

        setGpsLoading(false);
        setSuccess("GPS coordinates captured.");
      },
      err => {
        if (requestId !== gpsRequest.current) return;
        setGpsLoading(false);
        setError(err.message);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  }

  async function submitReport(event) {
    event.preventDefault();
    clearMessages();

    if (!citizen || !image) {
      setError("Sign in and upload a road image.");
      return;
    }

    if (locationConsent && !gps) {
      setError("Capture GPS or disable location sharing.");
      return;
    }

    setBusy("submit");

    try {
      const body = new FormData();

      body.append("file", image);
      body.append("description", description.trim());
      body.append("location_label", locationLabel.trim());
      body.append("location_consent", String(locationConsent));
      body.append("emergency_reported", String(emergency));

      if (captureTime) {
        body.append("capture_time_utc", captureTime);
      }

      if (locationConsent && gps) {
        body.append("latitude", String(gps.latitude));
        body.append("longitude", String(gps.longitude));
        body.append("gps_accuracy", String(gps.accuracy));
      }

      // Citizen submissions do not invoke /predict.
      const data = await readResponse(
        await fetch(`${API}/api/reports`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${citizen.token}`,
          },
          body,
        })
      );

      if (!data.report?.tracking_id) {
        throw new Error("The backend did not return a tracking ID.");
      }

      setSubmitted(data.report);
      setTrackingId(data.report.tracking_id);
      setSuccess("Complaint submitted to the department.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  function resetReport() {
    setImage(null);
    setPreview("");
    setDescription("");
    setLocationLabel("");
    setCaptureTime("");
    setEmergency(false);
    setSubmitted(null);

    gpsRequest.current += 1;
    setGps(null);
    setGpsLoading(false);
    setLocationConsent(false);

    if (fileInput.current) fileInput.current.value = "";
    clearMessages();
  }

  function renderCitizenLogin() {
    const isRegister = authMode === "register";

    return (
      <section className="mx-auto max-w-md rounded-2xl border bg-white p-7 shadow-sm">
        <h2 className="text-2xl font-bold">
          {isRegister ? "Create Citizen Account" : "Citizen Login"}
        </h2>

        <p className="mt-2 text-sm text-slate-500">
          Register or sign in to submit road complaints,
          track reports and add comments.
        </p>

        {citizen ? (
          <div className="mt-5 space-y-4">
            <p className="rounded-xl bg-green-50 p-4 text-green-800">
              Signed in as {citizen.user.full_name}
            </p>

            <button
              type="button"
              onClick={() => navigate("submit")}
              className="w-full rounded-xl bg-indigo-600 p-3 font-semibold text-white"
            >
              Submit a Report
            </button>

            <button
              type="button"
              onClick={logout}
              disabled={!!busy}
              className="w-full rounded-xl border p-3 disabled:opacity-50"
            >
              Sign Out
            </button>
          </div>
        ) : (
          <>
            <form
              onSubmit={isRegister ? register : login}
              className="mt-5 space-y-4"
            >
              {isRegister && (
                <input
                  required
                  minLength={2}
                  maxLength={100}
                  autoComplete="name"
                  placeholder="Full name"
                  value={form.full_name}
                  onChange={e => updateForm("full_name", e.target.value)}
                  className="w-full rounded-xl border p-3"
                />
              )}

              <input
                required
                minLength={3}
                maxLength={30}
                autoComplete="username"
                placeholder="Username"
                value={form.username}
                onChange={e => updateForm("username", e.target.value)}
                className="w-full rounded-xl border p-3"
              />

              {isRegister && (
                <input
                  type="email"
                  maxLength={254}
                  placeholder="Email (optional)"
                  autoComplete="email"
                  value={form.email}
                  onChange={e => updateForm("email", e.target.value)}
                  className="w-full rounded-xl border p-3"
                />
              )}

              <input
                type="password"
                required
                minLength={isRegister ? 12 : undefined}
                maxLength={128}
                autoComplete={
                  isRegister ? "new-password" : "current-password"
                }
                placeholder="Password"
                value={form.password}
                onChange={e => updateForm("password", e.target.value)}
                className="w-full rounded-xl border p-3"
              />

              {isRegister && (
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="Confirm password"
                  value={form.confirm}
                  onChange={e => updateForm("confirm", e.target.value)}
                  className="w-full rounded-xl border p-3"
                />
              )}

              <button
                type="submit"
                disabled={!!busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 p-3 font-semibold text-white disabled:opacity-50"
              >
                {busy && <LoaderCircle size={17} className="animate-spin" />}
                {isRegister ? "Create Account" : "Sign In"}
              </button>
            </form>

            <button
              type="button"
              onClick={() => {
                setAuthMode(isRegister ? "login" : "register");
                setForm(prev => ({
                  ...prev, password: "", confirm: "",
                }));
                clearMessages();
              }}
              className="mt-4 w-full text-sm font-semibold text-indigo-700"
            >
              {isRegister
                ? "Already registered? Sign in"
                : "New citizen? Create an account"}
            </button>
          </>
        )}
      </section>
    );
  }

  function renderSubmission() {
    if (!citizen) {
      return (
        <section className="mx-auto max-w-xl rounded-2xl border bg-white p-7 text-center">
          <UserRound size={35} className="mx-auto text-indigo-600" />
          <h2 className="mt-3 text-xl font-bold">Citizen Login Required</h2>
          <p className="mt-2 text-sm text-slate-500">
            Sign in or create an account before submitting a complaint.
          </p>
          <button
            type="button"
            onClick={() => navigate("citizen")}
            className="mt-5 rounded-xl bg-indigo-600 px-6 py-3 text-white"
          >
            Citizen Login / Sign Up
          </button>
        </section>
      );
    }

    if (submitted) {
      return (
        <section className="mx-auto max-w-2xl rounded-2xl border bg-white p-8 text-center">
          <CheckCircle2 size={45} className="mx-auto text-green-600" />
          <h2 className="mt-3 text-2xl font-bold">
            Report Submitted Successfully
          </h2>
          <p className="mt-3 text-sm text-slate-500">Tracking ID</p>
          <p className="mt-1 break-all text-2xl font-bold">
            {submitted.tracking_id}
          </p>
          <p className="mt-3 text-slate-600">
            Department review pending.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate("tracking")}
              className="rounded-xl bg-indigo-600 px-5 py-3 text-white"
            >
              Track Report
            </button>
            <button
              type="button"
              onClick={resetReport}
              className="rounded-xl border px-5 py-3"
            >
              Submit Another
            </button>
          </div>
        </section>
      );
    }

    return (
      <section className="mx-auto max-w-3xl rounded-2xl border bg-white p-6 shadow-sm">
        <h2 className="text-2xl font-bold">Submit Road Damage Report</h2>
        <p className="mt-2 text-sm text-slate-500">
          Upload an existing road photo or capture a live image.
          AI analysis will be performed by authorized staff.
        </p>

        <form onSubmit={submitReport} className="mt-6 space-y-5">
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={e => {
              selectImage(e.target.files?.[0]);
              e.target.value = "";
            }}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              disabled={!!busy}
              onClick={() => fileInput.current?.click()}
              className="flex items-center justify-center gap-2 rounded-xl bg-indigo-50 p-3 font-semibold text-indigo-700 disabled:opacity-50"
            >
              <ImagePlus size={19} /> Upload Image
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={openCamera}
              className="flex items-center justify-center gap-2 rounded-xl border p-3 font-semibold disabled:opacity-50"
            >
              <Camera size={19} /> Live Camera
            </button>
          </div>

          {cameraOpen && (
            <div className="rounded-xl bg-slate-100 p-3">
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="w-full rounded-xl bg-black"
              />
              <div className="mt-3 flex gap-3">
                <button
                  type="button"
                  disabled={!cameraReady}
                  onClick={capturePhoto}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-white disabled:opacity-50"
                >
                  Capture Photo
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="rounded-lg border bg-white px-4 py-2"
                >
                  Close Camera
                </button>
              </div>
            </div>
          )}

          {preview ? (
            <div className="rounded-xl bg-slate-50 p-3">
              <div className="mb-3 flex items-center justify-between">
                <span className="truncate text-sm">{image?.name}</span>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => {
                    setImage(null);
                    setPreview("");
                    setCaptureTime("");
                  }}
                  aria-label="Remove selected image"
                >
                  <X size={20} className="text-red-600" />
                </button>
              </div>
              <img
                src={preview}
                alt="Road damage preview"
                className="max-h-80 w-full rounded-lg object-contain"
              />
            </div>
          ) : (
            <div className="rounded-xl border-2 border-dashed p-8 text-center text-sm text-slate-500">
              No road image selected (JPG/PNG/WEBP, maximum 10 MB).
            </div>
          )}

          <label className="block text-sm font-semibold">
            Road Location / Landmark
            <input
              maxLength={120}
              value={locationLabel}
              onChange={e => setLocationLabel(e.target.value)}
              placeholder="Example: Main road, near bus stop"
              className="mt-2 w-full rounded-xl border p-3 font-normal"
            />
          </label>

          <label className="block text-sm font-semibold">
            Description
            <textarea
              rows={4}
              maxLength={1000}
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Describe the road damage"
              className="mt-2 w-full rounded-xl border p-3 font-normal"
            />
          </label>

          <div className="space-y-3 rounded-xl border p-4">
            <h3 className="flex items-center gap-2 font-semibold">
              <MapPin size={19} /> Optional GPS
            </h3>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={locationConsent}
                onChange={e => changeGpsConsent(e.target.checked)}
                className="mt-1"
              />
              I consent to sharing GPS coordinates with
              authorized department staff and administrators.
            </label>

            {locationConsent && (
              <>
                <button
                  type="button"
                  disabled={gpsLoading}
                  onClick={getLocation}
                  className="rounded-lg bg-indigo-50 px-4 py-2 text-sm text-indigo-700 disabled:opacity-50"
                >
                  {gpsLoading ? "Capturing GPS..." : "Capture GPS Location"}
                </button>
                {gps && (
                  <p className="text-sm text-green-700">
                    Latitude: {gps.latitude.toFixed(6)} | Longitude:{" "}
                    {gps.longitude.toFixed(6)} | Accuracy:{" "}
                    {gps.accuracy.toFixed(1)} m
                  </p>
                )}
              </>
            )}
          </div>

          <label className="flex items-start gap-3 rounded-xl bg-amber-50 p-4 text-sm">
            <input
              type="checkbox"
              checked={emergency}
              onChange={e => setEmergency(e.target.checked)}
              className="mt-1"
            />
            <span>
              <strong>Possible urgent safety hazard</strong>
              <span className="mt-1 block text-amber-800">
                Flag this complaint for priority review if the
                damaged road presents an immediate danger.
                Department staff will verify the hazard.
              </span>
            </span>
          </label>

          <button
            type="submit"
            disabled={!!busy || !image}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 p-4 font-semibold text-white disabled:opacity-50"
          >
            {busy === "submit" && (
              <LoaderCircle size={19} className="animate-spin" />
            )}
            Submit Report
          </button>
        </form>
      </section>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-5">
          <div className="flex items-center gap-3">
            <Activity size={30} className="text-indigo-600" />
            <div>
              <h1 className="text-xl font-bold">ROAD VISION AI</h1>
              <p className="text-xs text-slate-500">
                Road Damage Detection and Public Complaint Management
              </p>
            </div>
          </div>

          {citizen && (
            <div className="flex items-center gap-3">
              <span className="text-sm font-medium">
                {citizen.user.full_name}
              </span>
              <button
                type="button"
                disabled={!!busy}
                onClick={logout}
                className="flex items-center gap-2 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700 disabled:opacity-50"
              >
                <LogOut size={17} /> Sign Out
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8">
        <div className="mb-7 text-center">
          <h2 className="text-3xl font-bold">
            Intelligent Road Safety Monitoring
          </h2>
          <p className="mt-2 text-sm text-slate-500">
            Public reporting, authorized AI detection,
            severity assessment and repair tracking.
          </p>
        </div>

        <nav
          aria-label="Main navigation"
          className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6"
        >
          {NAVIGATION.map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              disabled={!!busy}
              onClick={() => navigate(key)}
              className={`flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border p-3 text-center text-sm font-semibold disabled:opacity-50 ${
                page === key
                  ? "border-indigo-600 bg-indigo-600 text-white"
                  : "bg-white text-slate-700 hover:border-indigo-300"
              }`}
            >
              <Icon size={22} />
              {label}
            </button>
          ))}
        </nav>

        {error && (
          <p role="alert" className="mb-5 rounded-xl bg-red-50 p-4 text-sm text-red-700">
            <AlertCircle size={17} className="mr-2 inline" />
            {error}
          </p>
        )}

        {success && (
          <p role="status" className="mb-5 rounded-xl bg-green-50 p-4 text-sm text-green-700">
            <CheckCircle2 size={17} className="mr-2 inline" />
            {success}
          </p>
        )}

        {page === "citizen" && renderCitizenLogin()}
        {page === "submit" && renderSubmission()}

        {page === "tracking" && (
          <ReportTracking
            initialTrackingId={trackingId}
            citizenSession={citizen}
          />
        )}

        {page === "complaints" && (
          <PublicComplaints citizenSession={citizen} />
        )}

        {page === "department" && <DepartmentDashboard />}
        {page === "admin" && <AdminDashboard />}

        <p className="mx-auto mt-10 max-w-4xl rounded-xl bg-indigo-50 p-4 text-center text-xs text-indigo-800">
          AI damage detection and severity verification are restricted
          to authorized department staff and administrators.
        </p>
      </main>
    </div>
  );
}
