
import getpass
import hashlib
import hmac
import re
import secrets
import sqlite3
import sys

from contextlib import closing
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import (
    HTTPAuthorizationCredentials,
    HTTPBearer
)
from pydantic import BaseModel, Field

from app.reporting import (
    get_connection,
    initialize_database,
    utc_now
)


CITIZEN = "citizen"
DEPARTMENT = "road_damage_safety_department"
ADMIN = "admin"

STAFF_ROLES = {DEPARTMENT, ADMIN}
ALL_ROLES = {CITIZEN, DEPARTMENT, ADMIN}

router = APIRouter(prefix="/api/auth", tags=["Authentication"])
bearer = HTTPBearer(auto_error=False)

PASSWORD_ITERATIONS = 600_000
SESSION_HOURS = 12

USERNAME_PATTERN = re.compile(r"^[a-z0-9_.-]{3,30}$")
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class RegisterInput(BaseModel):
    full_name: str = Field(min_length=2, max_length=100)
    username: str = Field(min_length=3, max_length=30)
    email: str | None = Field(default=None, max_length=254)
    password: str = Field(min_length=12, max_length=128)


class LoginInput(BaseModel):
    username: str
    password: str


class StaffCreateInput(RegisterInput):
    role: str


class AccountStatusInput(BaseModel):
    is_active: bool


def hash_password(password):
    salt = secrets.token_bytes(16)

    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        PASSWORD_ITERATIONS
    )

    return (
        f"pbkdf2_sha256${PASSWORD_ITERATIONS}$"
        f"{salt.hex()}${digest.hex()}"
    )


def verify_password(password, stored):
    try:
        algorithm, iterations, salt, expected = stored.split("$")

        if algorithm != "pbkdf2_sha256":
            return False

        iterations = int(iterations)

        if iterations < 100_000 or iterations > 2_000_000:
            return False

        calculated = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            bytes.fromhex(salt),
            iterations
        )

        return hmac.compare_digest(
            calculated, bytes.fromhex(expected)
        )
    except (ValueError, TypeError, AttributeError):
        return False


def create_users_table(conn, name):
    if name not in ("users", "users_new"):
        raise ValueError("Invalid table name.")

    conn.execute(f"""
        CREATE TABLE {name} (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            full_name TEXT NOT NULL,
            username TEXT NOT NULL UNIQUE COLLATE NOCASE,
            email TEXT UNIQUE COLLATE NOCASE,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL CHECK (
                role IN (
                    'citizen',
                    'road_damage_safety_department',
                    'admin'
                )
            ),
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
        )
    """)


def migrate_users_table():
    """
    Extend the previous citizen/admin role constraint
    without deleting existing users or changing user IDs.
    """

    with closing(get_connection()) as conn:
        table = conn.execute("""
            SELECT sql
            FROM sqlite_master
            WHERE type = 'table' AND name = 'users'
        """).fetchone()

        if table is None:
            with conn:
                create_users_table(conn, "users")
            return

        if DEPARTMENT in (table["sql"] or "").lower():
            return

        # Must be changed outside an active transaction.
        conn.execute("PRAGMA foreign_keys = OFF")

        try:
            with conn:
                create_users_table(conn, "users_new")

                conn.execute("""
                    INSERT INTO users_new (
                        id, full_name, username,
                        email, password_hash, role,
                        is_active, created_at
                    )
                    SELECT
                        id, full_name, username,
                        email, password_hash, role,
                        is_active, created_at
                    FROM users
                """)

                conn.execute("DROP TABLE users")
                conn.execute(
                    "ALTER TABLE users_new RENAME TO users"
                )

                violations = conn.execute(
                    "PRAGMA foreign_key_check"
                ).fetchall()

                if violations:
                    raise RuntimeError(
                        "User migration failed foreign-key validation."
                    )

        finally:
            conn.execute("PRAGMA foreign_keys = ON")


def initialize_auth_database():
    initialize_database()
    migrate_users_table()

    with closing(get_connection()) as conn:
        with conn:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS auth_sessions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    token_hash TEXT NOT NULL UNIQUE,
                    created_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL,
                    revoked_at TEXT,
                    FOREIGN KEY(user_id) REFERENCES users(id)
                )
            """)

            columns = {
                row["name"]
                for row in conn.execute(
                    "PRAGMA table_info(reports)"
                )
            }

            if "user_id" not in columns:
                conn.execute("""
                    ALTER TABLE reports
                    ADD COLUMN user_id INTEGER REFERENCES users(id)
                """)

            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_reports_owner
                ON reports(user_id)
            """)

            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_sessions_token
                ON auth_sessions(token_hash)
            """)

    print("Authentication database ready.")


def create_user(
    full_name, username, email, password, role=CITIZEN
):
    full_name = full_name.strip()
    username = username.strip().lower()
    email = email.strip().lower() if email else None

    if not 2 <= len(full_name) <= 100:
        raise HTTPException(
            status_code=422,
            detail="Full name must contain 2-100 characters."
        )

    if not USERNAME_PATTERN.fullmatch(username):
        raise HTTPException(
            status_code=422,
            detail="Invalid username format."
        )

    if email and not EMAIL_PATTERN.fullmatch(email):
        raise HTTPException(
            status_code=422,
            detail="Invalid email address."
        )

    if not 12 <= len(password) <= 128:
        raise HTTPException(
            status_code=422,
            detail="Password must contain 12-128 characters."
        )

    if role not in ALL_ROLES:
        raise HTTPException(
            status_code=422,
            detail="Invalid account role."
        )

    try:
        with closing(get_connection()) as conn:
            with conn:
                cursor = conn.execute("""
                    INSERT INTO users (
                        full_name, username, email,
                        password_hash, role, is_active,
                        created_at
                    )
                    VALUES (?, ?, ?, ?, ?, 1, ?)
                """, (
                    full_name,
                    username,
                    email,
                    hash_password(password),
                    role,
                    utc_now()
                ))

                user_id = cursor.lastrowid

    except sqlite3.IntegrityError:
        raise HTTPException(
            status_code=409,
            detail="Username or email already exists."
        )

    return {
        "id": user_id,
        "full_name": full_name,
        "username": username,
        "email": email,
        "role": role,
        "is_active": True
    }


def create_session(user_id):
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode()).hexdigest()

    now = datetime.now(timezone.utc)
    expiry = now + timedelta(hours=SESSION_HOURS)

    with closing(get_connection()) as conn:
        with conn:
            conn.execute("""
                DELETE FROM auth_sessions
                WHERE expires_at <= ?
                   OR revoked_at IS NOT NULL
            """, (now.isoformat(),))

            conn.execute("""
                INSERT INTO auth_sessions (
                    user_id, token_hash,
                    created_at, expires_at
                )
                VALUES (?, ?, ?, ?)
            """, (
                user_id,
                token_hash,
                now.isoformat(),
                expiry.isoformat()
            ))

    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_at": expiry.isoformat()
    }


def require_user(
    credentials: HTTPAuthorizationCredentials | None = (
        Depends(bearer)
    )
):
    if credentials is None:
        raise HTTPException(
            status_code=401,
            detail="Please sign in.",
            headers={"WWW-Authenticate": "Bearer"}
        )

    if credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=401,
            detail="Bearer token required."
        )

    token_hash = hashlib.sha256(
        credentials.credentials.encode()
    ).hexdigest()

    with closing(get_connection()) as conn:
        row = conn.execute("""
            SELECT
                u.id, u.full_name, u.username,
                u.email, u.role, u.is_active,
                s.id AS session_id, s.expires_at
            FROM auth_sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = ?
              AND s.revoked_at IS NULL
        """, (token_hash,)).fetchone()

    if row is None:
        raise HTTPException(
            status_code=401,
            detail="Invalid session. Sign in again."
        )

    if not row["is_active"]:
        raise HTTPException(
            status_code=403,
            detail="Account disabled."
        )

    expiry = datetime.fromisoformat(row["expires_at"])

    if expiry.tzinfo is None:
        expiry = expiry.replace(tzinfo=timezone.utc)

    if expiry <= datetime.now(timezone.utc):
        raise HTTPException(
            status_code=401,
            detail="Session expired. Sign in again."
        )

    return dict(row)


def require_citizen(user=Depends(require_user)):
    if user["role"] != CITIZEN:
        raise HTTPException(
            status_code=403,
            detail="Citizen access required."
        )
    return user


def require_staff(user=Depends(require_user)):
    if user["role"] not in STAFF_ROLES:
        raise HTTPException(
            status_code=403,
            detail="Authorized department or administrator access required."
        )
    return user


def require_damage_detection_access(
    user=Depends(require_staff)
):
    return user


def require_admin(user=Depends(require_user)):
    if user["role"] != ADMIN:
        raise HTTPException(
            status_code=403,
            detail="Administrator access required."
        )
    return user


@router.post("/register", status_code=201)
def register(payload: RegisterInput):
    user = create_user(
        payload.full_name,
        payload.username,
        payload.email,
        payload.password,
        CITIZEN
    )

    return {
        "success": True,
        "message": "Citizen account created.",
        "user": user
    }


@router.post("/login")
def login(payload: LoginInput):
    username = payload.username.strip().lower()

    with closing(get_connection()) as conn:
        row = conn.execute("""
            SELECT *
            FROM users
            WHERE username = ?
        """, (username,)).fetchone()

    if row is None or not verify_password(
        payload.password, row["password_hash"]
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid username or password."
        )

    if not row["is_active"]:
        raise HTTPException(
            status_code=403,
            detail="Account disabled."
        )

    return {
        "success": True,
        "user": {
            "id": row["id"],
            "full_name": row["full_name"],
            "username": row["username"],
            "email": row["email"],
            "role": row["role"]
        },
        **create_session(row["id"])
    }


@router.get("/me")
def profile(user=Depends(require_user)):
    return {
        "success": True,
        "user": {
            key: user[key]
            for key in (
                "id", "full_name", "username", "email", "role"
            )
        }
    }


@router.post("/logout")
def logout(user=Depends(require_user)):
    with closing(get_connection()) as conn:
        with conn:
            conn.execute("""
                UPDATE auth_sessions
                SET revoked_at = ?
                WHERE id = ?
            """, (utc_now(), user["session_id"]))

    return {"success": True, "message": "Logged out."}


@router.get("/my-reports")
def my_reports(user=Depends(require_citizen)):
    with closing(get_connection()) as conn:
        rows = conn.execute("""
            SELECT
                tracking_id, description,
                location_label, status,
                created_at, updated_at
            FROM reports
            WHERE user_id = ?
            ORDER BY id DESC
            LIMIT 200
        """, (user["id"],)).fetchall()

    return {
        "success": True,
        "reports": [dict(row) for row in rows]
    }


# ============================================================
# ADMIN ACCOUNT MANAGEMENT
# ============================================================

@router.get("/staff")
def list_staff(admin=Depends(require_admin)):
    with closing(get_connection()) as conn:
        rows = conn.execute("""
            SELECT
                id, full_name, username, email,
                role, is_active, created_at
            FROM users
            WHERE role IN (
                'admin', 'road_damage_safety_department'
            )
            ORDER BY id DESC
        """).fetchall()

    return {
        "success": True,
        "users": [dict(row) for row in rows]
    }


@router.post("/staff", status_code=201)
def add_staff(
    payload: StaffCreateInput,
    admin=Depends(require_admin)
):
    if payload.role not in STAFF_ROLES:
        raise HTTPException(
            status_code=422,
            detail="Choose admin or department role."
        )

    user = create_user(
        payload.full_name,
        payload.username,
        payload.email,
        payload.password,
        payload.role
    )

    return {"success": True, "user": user}


@router.patch("/staff/{user_id}/active")
def change_staff_status(
    user_id: int,
    payload: AccountStatusInput,
    admin=Depends(require_admin)
):
    if user_id == admin["id"] and not payload.is_active:
        raise HTTPException(
            status_code=400,
            detail="You cannot disable your own account."
        )

    with closing(get_connection()) as conn:
        with conn:
            conn.execute("BEGIN IMMEDIATE")

            target = conn.execute("""
                SELECT role, is_active
                FROM users
                WHERE id = ?
            """, (user_id,)).fetchone()

            if target is None or target["role"] not in STAFF_ROLES:
                raise HTTPException(
                    status_code=404,
                    detail="Staff account not found."
                )

            if target["role"] == ADMIN and not payload.is_active:
                active_admins = conn.execute("""
                    SELECT COUNT(*)
                    FROM users
                    WHERE role = 'admin' AND is_active = 1
                """).fetchone()[0]

                if active_admins <= 1 and target["is_active"]:
                    raise HTTPException(
                        status_code=400,
                        detail="Cannot disable the last active administrator."
                    )

            conn.execute("""
                UPDATE users
                SET is_active = ?
                WHERE id = ?
            """, (int(payload.is_active), user_id))

            if not payload.is_active:
                conn.execute("""
                    UPDATE auth_sessions
                    SET revoked_at = ?
                    WHERE user_id = ? AND revoked_at IS NULL
                """, (utc_now(), user_id))

    return {
        "success": True,
        "user_id": user_id,
        "is_active": payload.is_active
    }


# ============================================================
# CREATE STAFF FROM TERMINAL
# ============================================================

def secure_password(prompt):
    if sys.platform != "win32":
        return getpass.getpass(prompt)

    import msvcrt

    print(prompt, end="", flush=True)
    characters = []

    while True:
        character = msvcrt.getwch()

        if character in ("\r", "\n"):
            print()
            break

        if character == "\x03":
            raise KeyboardInterrupt

        if character == "\b":
            if characters:
                characters.pop()
                print("\b \b", end="", flush=True)
            continue

        if character in ("\x00", "\xe0"):
            msvcrt.getwch()
            continue

        if character.isprintable() and len(characters) < 128:
            characters.append(character)
            print("*", end="", flush=True)

    return "".join(characters)


def create_staff_cli(role):
    initialize_auth_database()

    print("Create", role, "account")
    full_name = input("Full name: ").strip()
    username = input("Username: ").strip()
    password = secure_password("Password: ")
    confirm = secure_password("Confirm password: ")

    if password != confirm:
        print("Passwords do not match.")
        return 1

    try:
        user = create_user(
            full_name, username, None, password, role
        )
        print("Account created:", user["username"], user["role"])
        return 0
    except HTTPException as error:
        print("Error:", error.detail)
        return 1


if __name__ == "__main__":
    if len(sys.argv) == 2:
        if sys.argv[1] == "create-admin":
            sys.exit(create_staff_cli(ADMIN))
        if sys.argv[1] == "create-department":
            sys.exit(create_staff_cli(DEPARTMENT))

    print("Use one of:")
    print("python -m app.auth create-admin")
    print("python -m app.auth create-department")
