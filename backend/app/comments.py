
# ============================================================
# ROAD VISION AI
# FILE: backend/app/comments.py
# PUBLIC COMMENTS, ADMIN MODERATION AND OFFICIAL REPLIES
# ============================================================

from contextlib import closing

from fastapi import (
    APIRouter,
    Depends,
    HTTPException
)

from pydantic import BaseModel, Field

from app.auth import (
    require_admin,
    require_staff,
    require_citizen
)

from app.reporting import (
    get_connection,
    utc_now
)


router = APIRouter()


# ============================================================
# REQUEST MODELS
# ============================================================

class PublicCommentInput(BaseModel):
    # Retained for compatibility with older frontend requests.
    # The backend uses the authenticated citizen's real account name.
    author_name: str | None = Field(
        default=None,
        max_length=70
    )

    message: str = Field(
        min_length=1,
        max_length=1200
    )


class ModerationInput(BaseModel):
    decision: str


class OfficialReplyInput(BaseModel):
    message: str = Field(
        min_length=1,
        max_length=1200
    )


# ============================================================
# FIND REPORT ID
# ============================================================

def get_report_id(conn, tracking_id):
    normalized_id = tracking_id.strip().upper()

    row = conn.execute("""
        SELECT id
        FROM reports
        WHERE tracking_id = ?
    """, (normalized_id,)).fetchone()

    if row is None:
        raise HTTPException(
            status_code=404,
            detail="Report tracking ID not found."
        )

    return row["id"]


# ============================================================
# VIEW APPROVED PUBLIC COMMENTS
# NO LOGIN REQUIRED
# ============================================================

@router.get(
    "/api/reports/{tracking_id}/comments",
    tags=["Public Comments"]
)
def list_comments(tracking_id: str):
    normalized_id = tracking_id.strip().upper()

    with closing(get_connection()) as conn:
        report_id = get_report_id(
            conn,
            normalized_id
        )

        rows = conn.execute("""
            SELECT
                id,
                author_name,
                message,
                author_role,
                created_at
            FROM comments
            WHERE report_id = ?
              AND moderation_status = 'approved'
            ORDER BY id ASC
            LIMIT 200
        """, (report_id,)).fetchall()

    return {
        "success": True,
        "tracking_id": normalized_id,
        "comments": [
            dict(row) for row in rows
        ]
    }


# ============================================================
# CITIZEN COMMENT SUBMISSION
# CITIZEN LOGIN REQUIRED
# ============================================================

@router.post(
    "/api/reports/{tracking_id}/comments",
    tags=["Public Comments"],
    status_code=201
)
def submit_comment(
    tracking_id: str,
    payload: PublicCommentInput,
    citizen=Depends(require_citizen)
):
    normalized_id = tracking_id.strip().upper()

    # IMPORTANT:
    # The name comes from the authenticated citizen account,
    # not from the frontend request.
    name = citizen["full_name"]
    message = payload.message.strip()

    if not message:
        raise HTTPException(
            status_code=422,
            detail="Comment cannot be empty."
        )

    now = utc_now()

    with closing(get_connection()) as conn:
        with conn:
            report_id = get_report_id(
                conn,
                normalized_id
            )

            cursor = conn.execute("""
                INSERT INTO comments (
                    report_id,
                    author_name,
                    message,
                    author_role,
                    moderation_status,
                    created_at
                )
                VALUES (?, ?, ?, ?, ?, ?)
            """, (
                report_id,
                name,
                message,
                "public",
                "pending",
                now
            ))

            comment_id = cursor.lastrowid

            # Notify administrators about pending comment.
            conn.execute("""
                INSERT INTO notifications (
                    report_id,
                    notification_type,
                    message,
                    is_read,
                    created_at
                )
                VALUES (?, ?, ?, ?, ?)
            """, (
                report_id,
                "new_comment",
                (
                    f"New public comment awaiting approval "
                    f"for report {normalized_id}"
                ),
                0,
                now
            ))

    return {
        "success": True,
        "comment_id": comment_id,
        "tracking_id": normalized_id,
        "author_name": name,
        "moderation_status": "pending",
        "message": (
            "Comment submitted successfully. "
            "It will appear after administrator approval."
        )
    }


# ============================================================
# ADMINISTRATOR - VIEW PENDING COMMENTS
# ADMIN ONLY
# ============================================================

@router.get(
    "/api/admin/comments/pending",
    tags=["Administrator Comments"]
)
def pending_comments(
    admin=Depends(require_admin)
):
    with closing(get_connection()) as conn:
        rows = conn.execute("""
            SELECT
                c.id,
                r.tracking_id,
                c.author_name,
                c.message,
                c.author_role,
                c.moderation_status,
                c.created_at
            FROM comments AS c
            INNER JOIN reports AS r
                ON r.id = c.report_id
            WHERE c.moderation_status = 'pending'
            ORDER BY c.id ASC
            LIMIT 200
        """).fetchall()

    return {
        "success": True,
        "comments": [
            dict(row) for row in rows
        ]
    }


# ============================================================
# ADMINISTRATOR - APPROVE OR REJECT COMMENT
# ADMIN ONLY
# ============================================================

@router.patch(
    "/api/admin/comments/{comment_id}/moderation",
    tags=["Administrator Comments"]
)
def moderate_comment(
    comment_id: int,
    payload: ModerationInput,
    admin=Depends(require_admin)
):
    decision = payload.decision.strip().lower()

    if decision not in ("approved", "rejected"):
        raise HTTPException(
            status_code=422,
            detail=(
                "Decision must be either "
                "'approved' or 'rejected'."
            )
        )

    with closing(get_connection()) as conn:
        with conn:
            result = conn.execute("""
                UPDATE comments
                SET moderation_status = ?
                WHERE id = ?
                  AND moderation_status = 'pending'
                  AND author_role = 'public'
            """, (
                decision,
                comment_id
            ))

            if result.rowcount == 0:
                existing = conn.execute("""
                    SELECT id, moderation_status
                    FROM comments
                    WHERE id = ?
                """, (comment_id,)).fetchone()

                if existing is None:
                    raise HTTPException(
                        status_code=404,
                        detail="Comment not found."
                    )

                raise HTTPException(
                    status_code=409,
                    detail=(
                        "This comment cannot be moderated "
                        "or was already moderated."
                    )
                )

    return {
        "success": True,
        "comment_id": comment_id,
        "moderation_status": decision,
        "message": (
            f"Comment {decision} successfully."
        )
    }


# ============================================================
# DEPARTMENT / ADMINISTRATOR OFFICIAL REPLIES
# ============================================================

@router.post(
    "/api/admin/reports/{tracking_id}/reply",
    tags=["Official Replies"],
    status_code=201
)
def official_reply(
    tracking_id: str,
    payload: OfficialReplyInput,
    staff=Depends(require_staff)
):
    normalized_id = tracking_id.strip().upper()
    message = payload.message.strip()

    if not message:
        raise HTTPException(
            status_code=422,
            detail="Official reply cannot be empty."
        )

    now = utc_now()

    with closing(get_connection()) as conn:
        with conn:
            report_id = get_report_id(
                conn,
                normalized_id
            )

            cursor = conn.execute("""
                INSERT INTO comments (
                    report_id,
                    author_name,
                    message,
                    author_role,
                    moderation_status,
                    created_at
                )
                VALUES (?, ?, ?, ?, ?, ?)
            """, (
                report_id,
                staff["full_name"],
                message,
                "admin",
                "approved",
                now
            ))

            reply_id = cursor.lastrowid

    return {
        "success": True,
        "reply_id": reply_id,
        "tracking_id": normalized_id,
        "author_name": staff["full_name"],
        "author_role": "admin",
        "moderation_status": "approved",
        "message": "Official reply published successfully."
    }


# ============================================================
# END OF COMMENTS.PY
# ============================================================
