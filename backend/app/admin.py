
from contextlib import closing

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query
)
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.auth import require_staff
from app.inference import model_service

from app.reporting import (
    IMAGE_DIR,
    PENDING_CLASSIFICATION,
    get_connection,
    get_staff_report,
    save_detection_result,
    utc_now
)


router = APIRouter(
    prefix="/api/admin",
    tags=["Department and Administrator"],
    dependencies=[Depends(require_staff)]
)


TRANSITIONS = {
    "Submitted": {"Under Review", "Rejected"},
    "Under Review": {"Assigned", "Rejected"},
    "Assigned": {"In Progress", "Rejected"},
    "In Progress": {"Resolved", "Rejected"},
    "Resolved": set(),
    "Rejected": set()
}


class StatusUpdate(BaseModel):
    status: str
    note: str = Field(default="", max_length=1000)


class SeverityAssessment(BaseModel):
    extent: int = Field(ge=1, le=3)
    depth: int = Field(ge=1, le=3)
    traffic: int = Field(ge=1, le=3)
    safety: int = Field(ge=1, le=3)
    emergency_verified: bool = False
    note: str = Field(default="", max_length=1000)


class SeverityVerification(BaseModel):
    note: str = Field(default="", max_length=1000)


def severity_from_score(score, emergency=False):
    if emergency or score >= 9:
        return "High"

    if score >= 6:
        return "Medium"

    return "Low"


def require_report(tracking_id):
    report = get_staff_report(tracking_id)

    if report is None:
        raise HTTPException(
            status_code=404,
            detail="Road damage report not found."
        )

    return report


def get_image_path(report):
    filename = report.get("image_filename")

    if not filename:
        raise HTTPException(
            status_code=404,
            detail="Report image not found."
        )

    # Prevent access outside the image storage folder.
    path = (IMAGE_DIR / filename).resolve()

    if path.parent != IMAGE_DIR.resolve():
        raise HTTPException(
            status_code=400,
            detail="Invalid image path."
        )

    if not path.is_file():
        raise HTTPException(
            status_code=404,
            detail="Image does not exist."
        )

    return path


# ============================================================
# DASHBOARD OVERVIEW
# ============================================================

@router.get("/overview")
def overview():
    with closing(get_connection()) as conn:
        total = conn.execute("""
            SELECT COUNT(*) FROM reports
        """).fetchone()[0]

        pending_ai = conn.execute("""
            SELECT COUNT(*) FROM reports
            WHERE predicted_class = ?
        """, (PENDING_CLASSIFICATION,)).fetchone()[0]

        pending_severity = conn.execute("""
            SELECT COUNT(*) FROM reports
            WHERE severity_status != 'Verified'
        """).fetchone()[0]

        emergency_flags = conn.execute("""
            SELECT COUNT(*) FROM reports
            WHERE emergency_reported = 1
              AND emergency_verified = 0
              AND status NOT IN ('Resolved', 'Rejected')
        """).fetchone()[0]

        high_severity = conn.execute("""
            SELECT COUNT(*) FROM reports
            WHERE severity_level = 'High'
              AND status NOT IN ('Resolved', 'Rejected')
        """).fetchone()[0]

        pending_comments = conn.execute("""
            SELECT COUNT(*) FROM comments
            WHERE moderation_status = 'pending'
        """).fetchone()[0]

        unread = conn.execute("""
            SELECT COUNT(*) FROM notifications
            WHERE is_read = 0
        """).fetchone()[0]

        rows = conn.execute("""
            SELECT status, COUNT(*) AS total
            FROM reports
            GROUP BY status
        """).fetchall()

    return {
        "success": True,
        "total_reports": total,
        "pending_detection": pending_ai,
        "pending_severity": pending_severity,
        "unverified_emergency_flags": emergency_flags,
        "high_severity_reports": high_severity,
        "pending_comments": pending_comments,
        "unread_notifications": unread,
        "status_counts": {
            row["status"]: row["total"]
            for row in rows
        }
    }


# ============================================================
# STAFF REPORT LIST
# SORT POTENTIAL EMERGENCIES FIRST
# ============================================================

@router.get("/reports")
def list_reports(
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0)
):
    with closing(get_connection()) as conn:
        rows = conn.execute("""
            SELECT
                id, tracking_id, description,
                original_filename, location_label,
                predicted_class, confidence_percent,
                status, latitude, longitude, gps_accuracy,
                location_consent, emergency_reported,
                emergency_verified, severity_score,
                severity_level, severity_status,
                severity_note, created_at, updated_at,
                user_id
            FROM reports
            ORDER BY
                CASE
                    WHEN status IN ('Resolved', 'Rejected') THEN 3
                    WHEN emergency_reported = 1
                         AND severity_status != 'Verified' THEN 0
                    WHEN severity_level = 'High' THEN 1
                    ELSE 2
                END ASC,
                id DESC
            LIMIT ? OFFSET ?
        """, (limit, offset)).fetchall()

        total = conn.execute("""
            SELECT COUNT(*) FROM reports
        """).fetchone()[0]

    return {
        "success": True,
        "total": total,
        "reports": [dict(row) for row in rows]
    }


# ============================================================
# VIEW REPORT DETAILS
# ============================================================

@router.get("/reports/{tracking_id}")
def report_details(tracking_id: str):
    report = require_report(tracking_id)

    report.pop("image_filename", None)

    return {
        "success": True,
        "report": report
    }


# ============================================================
# VIEW SAVED ROAD IMAGE
# ============================================================

@router.get("/reports/{tracking_id}/image")
def report_image(tracking_id: str):
    report = require_report(tracking_id)
    path = get_image_path(report)

    return FileResponse(
        path,
        media_type="image/jpeg",
        content_disposition_type="inline",
        headers={"Cache-Control": "no-store"}
    )


# ============================================================
# DACT-NET DETECTION
# DEPARTMENT AND ADMIN ONLY
# ============================================================

@router.post("/reports/{tracking_id}/detect")
def detect_report(
    tracking_id: str,
    staff=Depends(require_staff)
):
    report = require_report(tracking_id)
    image_path = get_image_path(report)

    try:
        prediction = model_service.predict(
            image_path.read_bytes()
        )

    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc)
        ) from exc

    result = save_detection_result(
        tracking_id,
        prediction,
        staff["username"]
    )

    return {
        "success": True,
        "message": "DACT-Net detection completed.",
        **result
    }


# ============================================================
# RULE-BASED SEVERITY ASSESSMENT
# ============================================================

@router.post("/reports/{tracking_id}/severity")
def assess_severity(
    tracking_id: str,
    payload: SeverityAssessment,
    staff=Depends(require_staff)
):
    tracking_id = tracking_id.strip().upper()
    score = (
        payload.extent +
        payload.depth +
        payload.traffic +
        payload.safety
    )

    level = severity_from_score(
        score,
        payload.emergency_verified
    )

    now = utc_now()

    with closing(get_connection()) as conn:
        with conn:
            report = conn.execute("""
                SELECT id
                FROM reports
                WHERE tracking_id = ?
            """, (tracking_id,)).fetchone()

            if report is None:
                raise HTTPException(
                    status_code=404,
                    detail="Report not found."
                )

            conn.execute("""
                UPDATE reports
                SET severity_extent = ?,
                    severity_depth = ?,
                    severity_traffic = ?,
                    severity_safety = ?,
                    severity_score = ?,
                    severity_level = ?,
                    severity_status = 'Provisional',
                    emergency_verified = ?,
                    severity_note = ?,
                    severity_assessed_by = ?,
                    severity_verified_by = NULL,
                    severity_verified_at = NULL,
                    updated_at = ?
                WHERE id = ?
            """, (
                payload.extent,
                payload.depth,
                payload.traffic,
                payload.safety,
                score,
                level,
                int(payload.emergency_verified),
                payload.note.strip(),
                staff["username"],
                now,
                report["id"]
            ))

            conn.execute("""
                INSERT INTO severity_history (
                    report_id, score, level,
                    assessment_status, emergency_verified,
                    note, changed_by, created_at
                )
                VALUES (?, ?, ?, 'Provisional', ?, ?, ?, ?)
            """, (
                report["id"],
                score,
                level,
                int(payload.emergency_verified),
                payload.note.strip(),
                staff["username"],
                now
            ))

    return {
        "success": True,
        "tracking_id": tracking_id,
        "severity_score": score,
        "severity_level": level,
        "severity_status": "Provisional",
        "emergency_verified": payload.emergency_verified,
        "message": "Severity assessed. Verification required."
    }


# ============================================================
# VERIFY SEVERITY AFTER STAFF REVIEW
# ============================================================

@router.patch("/reports/{tracking_id}/severity/verify")
def verify_severity(
    tracking_id: str,
    payload: SeverityVerification,
    staff=Depends(require_staff)
):
    tracking_id = tracking_id.strip().upper()
    now = utc_now()

    with closing(get_connection()) as conn:
        with conn:
            conn.execute("BEGIN IMMEDIATE")

            report = conn.execute("""
                SELECT
                    id, severity_score, severity_level,
                    severity_status, emergency_verified
                FROM reports
                WHERE tracking_id = ?
            """, (tracking_id,)).fetchone()

            if report is None:
                raise HTTPException(
                    status_code=404,
                    detail="Report not found."
                )

            if report["severity_status"] != "Provisional":
                raise HTTPException(
                    status_code=409,
                    detail="A provisional assessment is required."
                )

            conn.execute("""
                UPDATE reports
                SET severity_status = 'Verified',
                    severity_verified_by = ?,
                    severity_verified_at = ?,
                    updated_at = ?
                WHERE id = ?
            """, (
                staff["username"],
                now,
                now,
                report["id"]
            ))

            conn.execute("""
                INSERT INTO severity_history (
                    report_id, score, level,
                    assessment_status, emergency_verified,
                    note, changed_by, created_at
                )
                VALUES (?, ?, ?, 'Verified', ?, ?, ?, ?)
            """, (
                report["id"],
                report["severity_score"],
                report["severity_level"],
                report["emergency_verified"],
                payload.note.strip(),
                staff["username"],
                now
            ))

    return {
        "success": True,
        "tracking_id": tracking_id,
        "severity_level": report["severity_level"],
        "severity_score": report["severity_score"],
        "severity_status": "Verified",
        "verified_by": staff["username"]
    }


# ============================================================
# REPAIR STATUS UPDATES
# ============================================================

@router.patch("/reports/{tracking_id}/status")
def change_status(
    tracking_id: str,
    payload: StatusUpdate,
    staff=Depends(require_staff)
):
    tracking_id = tracking_id.strip().upper()
    new_status = payload.status.strip()
    note = payload.note.strip()

    if new_status == "Rejected" and not note:
        raise HTTPException(
            status_code=422,
            detail="A rejection reason is required."
        )

    now = utc_now()

    with closing(get_connection()) as conn:
        with conn:
            conn.execute("BEGIN IMMEDIATE")

            row = conn.execute("""
                SELECT id, status
                FROM reports
                WHERE tracking_id = ?
            """, (tracking_id,)).fetchone()

            if row is None:
                raise HTTPException(
                    status_code=404,
                    detail="Report not found."
                )

            old_status = row["status"]

            if new_status not in TRANSITIONS.get(
                old_status, set()
            ):
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"Invalid status change: "
                        f"{old_status} to {new_status}."
                    )
                )

            conn.execute("""
                UPDATE reports
                SET status = ?, updated_at = ?
                WHERE id = ?
            """, (new_status, now, row["id"]))

            conn.execute("""
                INSERT INTO status_history (
                    report_id, old_status, new_status,
                    note, changed_by, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?)
            """, (
                row["id"],
                old_status,
                new_status,
                note,
                staff["username"],
                now
            ))

            conn.execute("""
                INSERT INTO notifications (
                    report_id, notification_type,
                    message, is_read, created_at
                )
                VALUES (?, 'status_updated', ?, 0, ?)
            """, (
                row["id"],
                f"Status changed: {tracking_id} to {new_status}",
                now
            ))

    return {
        "success": True,
        "tracking_id": tracking_id,
        "old_status": old_status,
        "new_status": new_status
    }


# ============================================================
# STAFF NOTIFICATIONS
# ============================================================

@router.get("/notifications")
def list_notifications(
    limit: int = Query(default=100, ge=1, le=200)
):
    with closing(get_connection()) as conn:
        rows = conn.execute("""
            SELECT
                n.id, r.tracking_id,
                n.notification_type, n.message,
                n.is_read, n.created_at
            FROM notifications n
            JOIN reports r ON r.id = n.report_id
            ORDER BY n.id DESC
            LIMIT ?
        """, (limit,)).fetchall()

    return {
        "success": True,
        "notifications": [dict(row) for row in rows]
    }


@router.patch("/notifications/{notification_id}/read")
def mark_notification_read(notification_id: int):
    with closing(get_connection()) as conn:
        with conn:
            result = conn.execute("""
                UPDATE notifications
                SET is_read = 1
                WHERE id = ?
            """, (notification_id,))

            if not result.rowcount:
                raise HTTPException(
                    status_code=404,
                    detail="Notification not found."
                )

    return {
        "success": True,
        "notification_id": notification_id,
        "is_read": True
    }
