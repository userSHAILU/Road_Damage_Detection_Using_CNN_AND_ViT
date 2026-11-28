
import io
import warnings

from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    HTTPException,
    Query,
    UploadFile
)
from fastapi.middleware.cors import CORSMiddleware

from PIL import (
    Image,
    ImageOps,
    UnidentifiedImageError
)

from app.inference import model_service

from app.reporting import (
    create_report,
    get_public_report,
    initialize_database,
    list_public_complaints
)

from app.auth import (
    initialize_auth_database,
    require_damage_detection_access,
    require_user,
    router as auth_router
)

from app.comments import router as comments_router
from app.admin import router as admin_router


MAX_FILE_SIZE = 10 * 1024 * 1024
ALLOWED_IMAGES = {
    "image/jpeg",
    "image/png",
    "image/webp"
}

Image.MAX_IMAGE_PIXELS = 20_000_000


@asynccontextmanager
async def lifespan(app: FastAPI):
    initialize_database()
    initialize_auth_database()

    model_service.load()

    print("ROAD VISION AI backend ready.")
    print("Citizen reporting enabled.")
    print("Department AI detection enabled.")
    print("Administrator management enabled.")
    print("Severity assessment enabled.")

    yield

    print("ROAD VISION AI stopped.")


app = FastAPI(
    title="ROAD VISION AI",
    version="6.0.0",
    description=(
        "Road Damage Detection, Citizen Complaints, "
        "Severity Assessment and Maintenance Tracking"
    ),
    lifespan=lifespan
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"]
)


def read_image(file: UploadFile):
    if file.content_type not in ALLOWED_IMAGES:
        raise HTTPException(
            status_code=415,
            detail="Only JPG, PNG and WEBP images are accepted."
        )

    try:
        data = file.file.read(MAX_FILE_SIZE + 1)
    finally:
        file.file.close()

    if not data:
        raise HTTPException(
            status_code=400,
            detail="Image is empty."
        )

    if len(data) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=413,
            detail="Maximum image size is 10 MB."
        )

    return data


def normalize_jpeg(content):
    try:
        with warnings.catch_warnings():
            warnings.simplefilter(
                "error",
                Image.DecompressionBombWarning
            )

            with Image.open(io.BytesIO(content)) as image:
                image = ImageOps.exif_transpose(image)
                image = image.convert("RGB")
                image.load()

                output = io.BytesIO()

                image.save(
                    output,
                    format="JPEG",
                    quality=90
                )

                return output.getvalue()

    except (
        UnidentifiedImageError,
        OSError,
        ValueError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning
    ) as exc:
        raise HTTPException(
            status_code=400,
            detail="Invalid road image."
        ) from exc


@app.get("/", tags=["System"])
def home():
    return {
        "success": True,
        "application": "ROAD VISION AI",
        "version": "6.0.0",
        "features": [
            "Citizen Registration and Login",
            "Citizen Image and GPS Reporting",
            "Public Complaints",
            "Public Report Tracking",
            "Public Comments",
            "Department AI Detection",
            "Road Damage Severity Assessment",
            "Maintenance Status Management",
            "Administrator User Management"
        ]
    }


@app.get("/health", tags=["System"])
def health():
    return {
        "success": True,
        "status": "healthy",
        "model_loaded": model_service.model is not None,
        "timestamp_utc": datetime.now(
            timezone.utc
        ).isoformat()
    }


@app.get("/model-info", tags=["AI Detection"])
def model_info(
    staff=Depends(require_damage_detection_access)
):
    return {
        "success": True,
        "model_name": "DACT-Net",
        "model_loaded": model_service.model is not None,
        "best_epoch": model_service.best_epoch,
        "classes": model_service.classes
    }


# ============================================================
# AUTHORIZED AI DAMAGE DETECTION
# ============================================================

@app.post("/predict", tags=["AI Detection"])
def predict_damage(
    file: UploadFile = File(...),
    staff=Depends(require_damage_detection_access)
):
    image_bytes = normalize_jpeg(read_image(file))

    try:
        prediction = model_service.predict(image_bytes)

    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc)
        ) from exc

    return {
        "success": True,
        "filename": file.filename,
        "prediction": prediction
    }


# ============================================================
# CITIZEN / STAFF REPORT SUBMISSION
# NO AI DETECTION DURING SUBMISSION
# ============================================================

@app.post(
    "/api/reports",
    status_code=201,
    tags=["Road Reporting"]
)
def submit_report(
    file: UploadFile = File(...),
    description: str = Form(""),
    location_label: str = Form(""),
    location_consent: bool = Form(False),
    latitude: float | None = Form(None),
    longitude: float | None = Form(None),
    gps_accuracy: float | None = Form(None),
    capture_time_utc: str | None = Form(None),
    emergency_reported: bool = Form(False),
    user=Depends(require_user)
):
    description = description.strip()
    location_label = location_label.strip()

    if len(description) > 1000:
        raise HTTPException(
            status_code=422,
            detail="Description exceeds 1000 characters."
        )

    if len(location_label) > 120:
        raise HTTPException(
            status_code=422,
            detail="Location name exceeds 120 characters."
        )

    supplied_gps = any(
        value is not None
        for value in (latitude, longitude, gps_accuracy)
    )

    if not location_consent and supplied_gps:
        raise HTTPException(
            status_code=422,
            detail="GPS information requires explicit consent."
        )

    if location_consent:
        if latitude is None or longitude is None:
            raise HTTPException(
                status_code=422,
                detail="Latitude and longitude are required."
            )

        if not -90 <= latitude <= 90:
            raise HTTPException(
                status_code=422,
                detail="Invalid latitude."
            )

        if not -180 <= longitude <= 180:
            raise HTTPException(
                status_code=422,
                detail="Invalid longitude."
            )

        if gps_accuracy is not None and gps_accuracy < 0:
            raise HTTPException(
                status_code=422,
                detail="Invalid GPS accuracy."
            )

    if capture_time_utc:
        try:
            parsed = datetime.fromisoformat(
                capture_time_utc.replace("Z", "+00:00")
            )

            if parsed.tzinfo is None:
                raise ValueError("Timezone missing.")

            capture_time_utc = parsed.astimezone(
                timezone.utc
            ).isoformat()

        except ValueError as exc:
            raise HTTPException(
                status_code=422,
                detail="Invalid capture timestamp."
            ) from exc

    original_filename = file.filename
    image_bytes = normalize_jpeg(read_image(file))

    # No DACT-Net prediction here.
    # Department/admin staff perform detection later.
    report = create_report(
        image_bytes=image_bytes,
        original_filename=original_filename,
        description=description,
        location_label=location_label or None,
        latitude=latitude,
        longitude=longitude,
        gps_accuracy=gps_accuracy,
        location_consent=location_consent,
        capture_time_utc=capture_time_utc,
        emergency_reported=emergency_reported,
        user_id=user["id"]
    )

    return {
        "success": True,
        "message": (
            "Report submitted successfully. "
            "The department will review it."
        ),
        "report": report
    }


# ============================================================
# PUBLIC COMPLAINTS
# ============================================================

@app.get("/api/complaints", tags=["Public Complaints"])
def public_complaints(
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    status: str | None = Query(default=None)
):
    if status is not None and status not in {
        "Submitted",
        "Under Review",
        "Assigned",
        "In Progress",
        "Resolved",
        "Rejected"
    }:
        raise HTTPException(
            status_code=422,
            detail="Invalid status filter."
        )

    return list_public_complaints(
        limit=limit,
        offset=offset,
        status=status
    )


# ============================================================
# PUBLIC TRACKING
# ============================================================

@app.get(
    "/api/reports/{tracking_id}",
    tags=["Public Tracking"]
)
def track_report(tracking_id: str):
    report = get_public_report(tracking_id)

    if report is None:
        raise HTTPException(
            status_code=404,
            detail="Tracking ID not found."
        )

    return {
        "success": True,
        "report": report
    }


# ============================================================
# REGISTER APPLICATION ROUTERS
# ============================================================

app.include_router(auth_router)
app.include_router(comments_router)
app.include_router(admin_router)
