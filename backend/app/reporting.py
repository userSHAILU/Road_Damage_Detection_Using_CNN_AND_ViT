
import secrets
import sqlite3

from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
IMAGE_DIR = DATA_DIR / "images"
DATABASE_PATH = DATA_DIR / "road_reports.db"

PENDING_CLASSIFICATION = "Pending Department Review"


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def get_connection():
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(DATABASE_PATH), timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 30000")
    return conn


def initialize_database():
    IMAGE_DIR.mkdir(parents=True, exist_ok=True)

    with closing(get_connection()) as conn:
        with conn:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS reports (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    tracking_id TEXT NOT NULL UNIQUE,
                    image_filename TEXT NOT NULL,
                    original_filename TEXT,
                    description TEXT,
                    predicted_class TEXT NOT NULL,
                    confidence_percent REAL NOT NULL,
                    status TEXT NOT NULL DEFAULT 'Submitted',
                    latitude REAL,
                    longitude REAL,
                    gps_accuracy REAL,
                    location_consent INTEGER NOT NULL DEFAULT 0,
                    capture_time_utc TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
            """)

            conn.execute("""
                CREATE TABLE IF NOT EXISTS status_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    report_id INTEGER NOT NULL,
                    old_status TEXT,
                    new_status TEXT NOT NULL,
                    note TEXT,
                    changed_by TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(report_id) REFERENCES reports(id)
                )
            """)

            conn.execute("""
                CREATE TABLE IF NOT EXISTS comments (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    report_id INTEGER NOT NULL,
                    author_name TEXT NOT NULL,
                    message TEXT NOT NULL,
                    author_role TEXT NOT NULL DEFAULT 'public',
                    moderation_status TEXT NOT NULL DEFAULT 'pending',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(report_id) REFERENCES reports(id)
                )
            """)

            conn.execute("""
                CREATE TABLE IF NOT EXISTS notifications (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    report_id INTEGER NOT NULL,
                    notification_type TEXT NOT NULL,
                    message TEXT NOT NULL,
                    is_read INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(report_id) REFERENCES reports(id)
                )
            """)

            # Add columns without deleting existing reports.
            existing = {
                row["name"]
                for row in conn.execute(
                    "PRAGMA table_info(reports)"
                )
            }

            upgrades = {
                "location_label": "TEXT",
                "emergency_reported": "INTEGER NOT NULL DEFAULT 0",
                "emergency_verified": "INTEGER NOT NULL DEFAULT 0",
                "severity_score": "INTEGER",
                "severity_level": "TEXT",
                "severity_status": "TEXT NOT NULL DEFAULT 'Pending'",
                "severity_extent": "INTEGER",
                "severity_depth": "INTEGER",
                "severity_traffic": "INTEGER",
                "severity_safety": "INTEGER",
                "severity_note": "TEXT",
                "severity_assessed_by": "TEXT",
                "severity_verified_by": "TEXT",
                "severity_verified_at": "TEXT",
            }

            for name, definition in upgrades.items():
                if name not in existing:
                    conn.execute(
                        f"ALTER TABLE reports ADD COLUMN "
                        f"{name} {definition}"
                    )

            conn.execute("""
                CREATE TABLE IF NOT EXISTS severity_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    report_id INTEGER NOT NULL,
                    score INTEGER,
                    level TEXT,
                    assessment_status TEXT NOT NULL,
                    emergency_verified INTEGER NOT NULL DEFAULT 0,
                    note TEXT,
                    changed_by TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(report_id) REFERENCES reports(id)
                )
            """)

            conn.execute("""
                CREATE TABLE IF NOT EXISTS detection_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    report_id INTEGER NOT NULL,
                    predicted_class TEXT NOT NULL,
                    confidence_percent REAL NOT NULL,
                    detected_by TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(report_id) REFERENCES reports(id)
                )
            """)

            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_reports_status
                ON reports(status)
            """)

            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_reports_severity
                ON reports(severity_level, severity_status)
            """)

            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_comments_moderation
                ON comments(moderation_status)
            """)

            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_notifications_read
                ON notifications(is_read)
            """)

    print("ROAD VISION AI reporting database ready.")


def create_report(
    image_bytes,
    original_filename,
    description,
    prediction=None,
    latitude=None,
    longitude=None,
    gps_accuracy=None,
    location_consent=False,
    capture_time_utc=None,
    user_id=None,
    location_label=None,
    emergency_reported=False
):
    """
    Citizens submit images without running DACT-Net.
    Existing reports are not modified.
    """

    IMAGE_DIR.mkdir(parents=True, exist_ok=True)

    if user_id is None:
        raise ValueError("Authenticated report owner is required.")

    filename = secrets.token_hex(16) + ".jpg"
    path = IMAGE_DIR / filename
    now = utc_now()

    original_name = Path(
        (original_filename or "road-image.jpg").replace("\\", "/")
    ).name

    with path.open("xb") as output:
        output.write(image_bytes)

    try:
        for attempt in range(5):
            tracking_id = "RD-" + secrets.token_hex(6).upper()

            try:
                with closing(get_connection()) as conn:
                    with conn:
                        cursor = conn.execute("""
                            INSERT INTO reports (
                                tracking_id, image_filename,
                                original_filename, description,
                                predicted_class, confidence_percent,
                                status, latitude, longitude,
                                gps_accuracy, location_consent,
                                capture_time_utc, created_at, updated_at,
                                user_id, location_label, emergency_reported
                            )
                            VALUES (
                                ?, ?, ?, ?, ?, ?, ?, ?, ?,
                                ?, ?, ?, ?, ?, ?, ?, ?
                            )
                        """, (
                            tracking_id,
                            filename,
                            original_name,
                            description,
                            PENDING_CLASSIFICATION,
                            0.0,
                            "Submitted",
                            latitude if location_consent else None,
                            longitude if location_consent else None,
                            gps_accuracy if location_consent else None,
                            int(bool(location_consent)),
                            capture_time_utc,
                            now,
                            now,
                            user_id,
                            location_label,
                            int(bool(emergency_reported))
                        ))

                        report_id = cursor.lastrowid

                        conn.execute("""
                            INSERT INTO status_history (
                                report_id, old_status, new_status,
                                note, changed_by, created_at
                            )
                            VALUES (?, ?, ?, ?, ?, ?)
                        """, (
                            report_id, None, "Submitted",
                            "Complaint received for department review",
                            "System", now
                        ))

                        message = (
                            f"New road complaint: {tracking_id}"
                        )

                        if emergency_reported:
                            message = (
                                f"URGENT REVIEW REQUESTED: {tracking_id}"
                            )

                        conn.execute("""
                            INSERT INTO notifications (
                                report_id, notification_type,
                                message, is_read, created_at
                            )
                            VALUES (?, ?, ?, 0, ?)
                        """, (
                            report_id,
                            "emergency_report" if emergency_reported
                            else "new_report",
                            message,
                            now
                        ))

                return {
                    "tracking_id": tracking_id,
                    "status": "Submitted",
                    "severity_status": "Pending",
                    "created_at": now
                }

            except sqlite3.IntegrityError as exc:
                if (
                    "reports.tracking_id" in str(exc)
                    and attempt < 4
                ):
                    continue
                raise

        raise RuntimeError("Unable to generate tracking ID.")

    except Exception:
        path.unlink(missing_ok=True)
        raise


def public_report_from_row(row):
    result = dict(row)

    # Only verified severity is shown publicly.
    if result.get("severity_status") != "Verified":
        result["severity_level"] = None

    result.pop("severity_status", None)
    return result


def get_public_report(tracking_id):
    with closing(get_connection()) as conn:
        row = conn.execute("""
            SELECT
                id, tracking_id, description, location_label,
                status, severity_level, severity_status,
                created_at, updated_at
            FROM reports
            WHERE tracking_id = ?
        """, (tracking_id.strip().upper(),)).fetchone()

        if row is None:
            return None

        history = conn.execute("""
            SELECT
                old_status, new_status, note,
                changed_by, created_at
            FROM status_history
            WHERE report_id = ?
            ORDER BY id ASC
        """, (row["id"],)).fetchall()

    result = public_report_from_row(row)
    result.pop("id", None)
    result["history"] = [dict(item) for item in history]
    return result


def list_public_complaints(limit=50, offset=0, status=None):
    where = ""
    parameters = []

    if status:
        where = "WHERE status = ?"
        parameters.append(status)

    with closing(get_connection()) as conn:
        total = conn.execute(
            f"SELECT COUNT(*) FROM reports {where}",
            parameters
        ).fetchone()[0]

        rows = conn.execute(f"""
            SELECT
                tracking_id, description, location_label,
                status, severity_level, severity_status,
                created_at, updated_at
            FROM reports
            {where}
            ORDER BY id DESC
            LIMIT ? OFFSET ?
        """, [*parameters, limit, offset]).fetchall()

    return {
        "success": True,
        "total": total,
        "complaints": [
            public_report_from_row(row) for row in rows
        ]
    }


def get_staff_report(tracking_id):
    with closing(get_connection()) as conn:
        row = conn.execute("""
            SELECT *
            FROM reports
            WHERE tracking_id = ?
        """, (tracking_id.strip().upper(),)).fetchone()

    return dict(row) if row else None


def save_detection_result(tracking_id, prediction, actor):
    now = utc_now()
    tracking_id = tracking_id.strip().upper()

    with closing(get_connection()) as conn:
        with conn:
            report = conn.execute("""
                SELECT id FROM reports
                WHERE tracking_id = ?
            """, (tracking_id,)).fetchone()

            if report is None:
                raise ValueError("Report not found.")

            damage_class = prediction["predicted_class"]
            confidence = float(prediction["confidence_percent"])

            conn.execute("""
                UPDATE reports
                SET predicted_class = ?,
                    confidence_percent = ?,
                    updated_at = ?
                WHERE id = ?
            """, (
                damage_class, confidence, now, report["id"]
            ))

            conn.execute("""
                INSERT INTO detection_history (
                    report_id, predicted_class,
                    confidence_percent, detected_by, created_at
                )
                VALUES (?, ?, ?, ?, ?)
            """, (
                report["id"], damage_class,
                confidence, actor, now
            ))

    return {
        "tracking_id": tracking_id,
        "prediction": prediction,
        "updated_at": now
    }
