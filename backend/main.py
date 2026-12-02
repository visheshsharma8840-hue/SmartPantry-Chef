import os
import re
import json
import time
import asyncio
import threading
from collections import defaultdict, deque
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone
from contextlib import asynccontextmanager
from zoneinfo import ZoneInfo

from dotenv import load_dotenv
from fastapi import FastAPI, Depends, HTTPException, Header, Request, Response, status
from fastapi.responses import JSONResponse, FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, EmailStr, field_validator
from sqlalchemy.orm import Session
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger

# Load backend/.env before importing modules relying on env vars
load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))

from database import engine, Base, get_db, SessionLocal, init_and_migrate_db, get_storage_diagnostics
import models
from auth import (
    validate_startup_config,
    get_allowed_origins,
    normalize_email,
    hash_password,
    verify_password,
    hash_token,
    issue_token_pair,
    decode_jwt_token,
    revoke_all_user_refresh_tokens,
    invalidate_all_user_sessions,
    clear_refresh_cookie,
    REFRESH_COOKIE_NAME,
    ACCESS_TOKEN_EXPIRE_MINUTES,
    is_production,
    get_current_user,
)
from otp_service import issue_and_send_otp, verify_otp_code, _parse_iso
from engine import (
    calculate_biometrics,
    evaluate_pantry_sufficiency,
    solve_minimum_gap,
    upgrade_budget_variety,
    generate_7day_meal_plan,
    generate_workout_plan,
    calculate_dish_cost,
    get_dish_recipe_urls,
    filter_pantry_by_diet,
    is_dish_compliant_with_diet,
    FOODS_LIST,
    FOOD_MAP,
    DISHES_LIST,
    DISH_MAP,
    EXERCISES_LIST,
)
from ml_bodycomp import predict_body_composition
from price_sync import (
    sync_daily_prices,
    get_effective_prices,
    get_price_status_report,
    sync_if_stale,
    get_config,
)

# Startup config & idempotent multi-user database initialization
validate_startup_config()
init_and_migrate_db()


# --- SLIDING-WINDOW IP RATE LIMITER ---

class SlidingWindowRateLimiter:
    def __init__(self):
        self._buckets: Dict[str, deque] = defaultdict(deque)
        self._lock = threading.Lock()

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()

    def check(self, key: str, max_requests: int, window_seconds: int) -> Optional[int]:
        """Returns None if allowed, or retry_after seconds if rate limit exceeded."""
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            q = self._buckets[key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= max_requests:
                retry_after = max(1, int(window_seconds - (now - q[0])) + 1)
                return retry_after
            q.append(now)
            return None


rate_limiter = SlidingWindowRateLimiter()


def reset_rate_limiter() -> None:
    """Clean reset helper for isolated unit/integration tests."""
    rate_limiter.reset()


def _get_client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def rate_limit_dep(scope: str, max_requests: int, window_seconds: int):
    def _checker(request: Request):
        ip = _get_client_ip(request)
        retry_after = rate_limiter.check(f"{scope}:{ip}", max_requests, window_seconds)
        if retry_after is not None:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Please slow down and try again later.",
                headers={"Retry-After": str(retry_after)},
            )
    return _checker


# AsyncIOScheduler for daily 14:30 IST AGMARKNET sync
scheduler = AsyncIOScheduler()


async def scheduled_daily_sync():
    db = SessionLocal()
    try:
        await sync_daily_prices(db)
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    validate_startup_config()
    init_and_migrate_db()

    trigger = CronTrigger(hour=14, minute=30, timezone=ZoneInfo("Asia/Kolkata"))
    scheduler.add_job(scheduled_daily_sync, trigger, id="daily_agmarknet_sync", replace_existing=True)
    scheduler.start()

    # Non-blocking background stale-cache check on server startup
    asyncio.create_task(sync_if_stale())

    yield

    if scheduler.running:
        scheduler.shutdown()


app = FastAPI(
    title="NutriForge API",
    description="Hardened Multi-User Deterministic Pantry, Budget-Gap & Physique Planner",
    version="2.0.0",
    lifespan=lifespan,
)

# Strict CORS Setup
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Sync-Secret"],
)


# Security Headers Middleware
@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response: Response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "0"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    if not request.url.path.startswith("/api/photos"):
        response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    if is_production():
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    if request.url.path.startswith("/api/auth"):
        response.headers["Cache-Control"] = "no-store"
        response.headers["Pragma"] = "no-cache"
    return response


# --- PYDANTIC SCHEMAS ---

def _validate_password_strength(pw: str) -> str:
    if len(pw) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    if len(pw.encode("utf-8")) > 72:
        raise ValueError("Password must not exceed 72 bytes.")
    if not re.search(r"[A-Za-z]", pw) or not re.search(r"[0-9]", pw):
        raise ValueError("Password must contain at least one letter and one number.")
    return pw


class RegisterSchema(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    email: EmailStr
    password: str

    @field_validator("name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Name must be at least 2 characters.")
        return cleaned

    @field_validator("password")
    @classmethod
    def check_password(cls, v: str) -> str:
        return _validate_password_strength(v)


class VerifyEmailSchema(BaseModel):
    email: EmailStr
    otp: str = Field(..., min_length=6, max_length=6, pattern=r"^\d{6}$")
    remember_me: bool = True


class ResendOtpSchema(BaseModel):
    email: EmailStr
    purpose: str = Field("verify_email", pattern="^(verify_email|reset_password)$")


class LoginSchema(BaseModel):
    email: EmailStr
    password: str
    remember_me: bool = True


class RefreshTokenSchema(BaseModel):
    refresh_token: Optional[str] = None


class LogoutSchema(BaseModel):
    refresh_token: Optional[str] = None


class ForgotPasswordSchema(BaseModel):
    email: EmailStr


class ResetPasswordSchema(BaseModel):
    email: EmailStr
    otp: str = Field(..., min_length=6, max_length=6, pattern=r"^\d{6}$")
    new_password: str

    @field_validator("new_password")
    @classmethod
    def check_new_password(cls, v: str) -> str:
        return _validate_password_strength(v)


class ProfileSchema(BaseModel):
    age: int = Field(24, ge=14, le=90)
    sex: str = Field("male", pattern="^(male|female)$")
    height_cm: float = Field(175.0, ge=100.0, le=250.0)
    weight_kg: float = Field(72.0, ge=30.0, le=300.0)
    activity_level: str = Field("moderate", pattern="^(sedentary|light|moderate|active)$")
    goal: str = Field("lean_bulk", pattern="^(cut|lean_bulk|recomp)$")
    target_weight_kg: float = Field(76.0, ge=30.0, le=300.0)
    diet_type: str = Field("veg", pattern="^(veg|eggetarian|non_veg)$")
    body_comp_mode: str = Field("quick", pattern="^(quick|smart_ml|scan)$")
    body_fat_pct: Optional[float] = None
    skeletal_muscle_pct: Optional[float] = None
    workout_environment: str = Field("without_gym", pattern="^(with_gym|without_gym)$")
    experience_level: str = Field("beginner", pattern="^(beginner|intermediate)$")
    days_per_week: int = Field(4, ge=3, le=6)
    extra_budget_inr: float = Field(0.0, ge=0.0)


class BodyCompPredictSchema(BaseModel):
    age: int = 25
    sex: str = "male"
    height_cm: float = 175.0
    weight_kg: float = 75.0
    waist_cm: float = 82.0
    hip_cm: Optional[float] = None
    arm_cm: Optional[float] = None
    neck_cm: Optional[float] = None


class PantryItemInput(BaseModel):
    food_id: str
    quantity: float
    unit: Optional[str] = None


class PantryBatchInput(BaseModel):
    items: List[PantryItemInput]


class PlanGenerateRequest(BaseModel):
    profile: ProfileSchema
    pantry: Dict[str, float]  # { food_id: quantity }
    extra_budget_inr: float = 0.0


class BudgetUpgradeRequest(BaseModel):
    profile: ProfileSchema
    pantry: Dict[str, float]
    extra_budget_inr: float = 0.0


class DishSwapRequest(BaseModel):
    day_index: int
    slot: str
    new_dish_id: str
    serving_multiplier: float = 1.0
    day_meals: List[Dict[str, Any]]
    target_calories: int
    target_protein: float


class WeightLogInput(BaseModel):
    weight_kg: float = Field(..., gt=20.0, le=400.0, description="Exact body weight in kg")
    notes: Optional[str] = None
    date: Optional[str] = None


class PriceOverrideInput(BaseModel):
    custom_price: float = Field(..., gt=0.0, description="Custom local retail price in INR")


class WorkoutProgressInput(BaseModel):
    exercise_key: str = Field(..., min_length=1, max_length=128)
    completed: bool = True


# --- HEALTH & PUBLIC STATIC CATALOG ENDPOINTS ---

@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": "nutriforge",
        "version": "2.0.0",
        **get_storage_diagnostics(),
    }


@app.get("/api/foods")
def get_foods(category: Optional[str] = None):
    """Returns the ground-truth foods database."""
    if category:
        return [f for f in FOODS_LIST if f["category"] == category]
    return FOODS_LIST


@app.get("/api/dishes")
def get_dishes(slot: Optional[str] = None, diet_type: Optional[str] = None):
    """Returns the ground-truth dishes database with complete video and web recipe URLs."""
    results = DISHES_LIST
    if slot:
        results = [d for d in results if d["slot"] == slot]
    if diet_type:
        results = [d for d in results if is_dish_compliant_with_diet(d, diet_type)]
    return [
        {
            **d,
            "video_recipe_url": d.get("video_recipe_url") or get_dish_recipe_urls(d)[0],
            "web_recipe_url": d.get("web_recipe_url") or get_dish_recipe_urls(d)[1],
        }
        for d in results
    ]


@app.get("/api/exercises")
def get_exercises(environment: Optional[str] = None):
    """Returns gym or home exercises with working YouTube tutorial URLs."""
    if environment:
        return [ex for ex in EXERCISES_LIST if ex["environment"] == environment]
    return EXERCISES_LIST


PHOTOS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "photos")
ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif"}


@app.get("/api/photos")
def list_background_photos():
    """Lists categorized background photos stored in backend/photos."""
    food_photos = []
    gym_photos = []
    if os.path.isdir(PHOTOS_DIR):
        for fname in sorted(os.listdir(PHOTOS_DIR)):
            ext = os.path.splitext(fname)[1].lower()
            if ext not in ALLOWED_IMAGE_EXTS:
                continue
            item = {"filename": fname, "url": f"/api/photos/{fname}"}
            if fname.lower().startswith("gym"):
                gym_photos.append(item)
            else:
                food_photos.append(item)
    return {"food": food_photos, "gym": gym_photos}


@app.get("/api/photos/{filename}")
def get_background_photo(filename: str):
    """Safely serves an image file from backend/photos without directory traversal."""
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Invalid filename")
    ext = os.path.splitext(filename)[1].lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise HTTPException(status_code=404, detail="Unsupported image format")
    target_path = os.path.realpath(os.path.join(PHOTOS_DIR, filename))
    photos_root = os.path.realpath(PHOTOS_DIR)
    if not target_path.startswith(photos_root + os.sep) or not os.path.isfile(target_path):
        raise HTTPException(status_code=404, detail="Photo not found")
    return FileResponse(target_path)


# --- AUTHENTICATION & BREVO OTP ENDPOINTS ---

@app.post(
    "/api/auth/register",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit_dep("register", max_requests=5, window_seconds=60))],
)
async def register_user(req: RegisterSchema, db: Session = Depends(get_db)):
    norm_email = normalize_email(req.email)
    existing = db.query(models.User).filter(models.User.email == norm_email).first()
    if existing:
        # If account was never verified yet and password matches, resume OTP verification smoothly
        if existing.is_verified == 0 and verify_password(req.password, existing.password_hash):
            existing.name = req.name
            db.commit()
            try:
                await issue_and_send_otp(
                    db, norm_email, purpose="verify_email", recipient_name=existing.name
                )
            except HTTPException as exc:
                if exc.status_code != status.HTTP_429_TOO_MANY_REQUESTS:
                    raise
            return {
                "message": "Verification code sent to your email",
                "email": norm_email,
                "requires_verification": True,
            }
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Please sign in with your password.",
        )

    pw_hash = hash_password(req.password)
    new_user = models.User(
        name=req.name,
        email=norm_email,
        password_hash=pw_hash,
        is_verified=0,
        token_version=1,
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    await issue_and_send_otp(db, norm_email, purpose="verify_email", recipient_name=new_user.name)

    return {
        "message": "Verification code sent to your email",
        "email": norm_email,
        "requires_verification": True,
    }


@app.post(
    "/api/auth/verify-email",
    dependencies=[Depends(rate_limit_dep("verify_email", max_requests=5, window_seconds=600))],
)
def verify_email(req: VerifyEmailSchema, response: Response, db: Session = Depends(get_db)):
    norm_email = normalize_email(req.email)
    verify_otp_code(db, norm_email, purpose="verify_email", otp=req.otp)

    user = db.query(models.User).filter(models.User.email == norm_email).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid verification request.")

    user.is_verified = 1
    db.commit()
    db.refresh(user)

    return issue_token_pair(user, db, remember_me=req.remember_me, response=response)


@app.post(
    "/api/auth/resend-otp",
    dependencies=[Depends(rate_limit_dep("resend_otp", max_requests=5, window_seconds=600))],
)
async def resend_otp(req: ResendOtpSchema, db: Session = Depends(get_db)):
    norm_email = normalize_email(req.email)
    user = db.query(models.User).filter(models.User.email == norm_email).first()

    if user:
        if req.purpose == "verify_email" and user.is_verified == 0:
            await issue_and_send_otp(db, norm_email, purpose="verify_email", recipient_name=user.name)
        elif req.purpose == "reset_password":
            await issue_and_send_otp(db, norm_email, purpose="reset_password", recipient_name=user.name)

    return {
        "message": "If an eligible account exists for this email, a verification code has been sent."
    }


# Pre-computed dummy bcrypt hash so timing is uniform for nonexistent users
_DUMMY_HASH = hash_password("DummyCompareKey99")


@app.post(
    "/api/auth/login",
    dependencies=[Depends(rate_limit_dep("login", max_requests=10, window_seconds=60))],
)
async def login_user(req: LoginSchema, response: Response, db: Session = Depends(get_db)):
    norm_email = normalize_email(req.email)
    user = db.query(models.User).filter(models.User.email == norm_email).first()

    if not user:
        verify_password(req.password, _DUMMY_HASH)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    if not verify_password(req.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    if user.is_verified != 1:
        # Automatically dispatch a fresh one-time verification OTP if not rate-limited
        otp_sent = False
        try:
            await issue_and_send_otp(db, norm_email, purpose="verify_email", recipient_name=user.name)
            otp_sent = True
        except HTTPException as exc:
            if exc.status_code != status.HTTP_429_TOO_MANY_REQUESTS:
                raise
        return JSONResponse(
            status_code=status.HTTP_403_FORBIDDEN,
            content={
                "detail": "Email not verified yet. Enter your 6-digit verification code to activate password sign-in.",
                "code": "EMAIL_NOT_VERIFIED",
                "otp_sent": otp_sent,
            },
        )

    return issue_token_pair(user, db, remember_me=req.remember_me, response=response)


@app.post(
    "/api/auth/refresh",
    dependencies=[Depends(rate_limit_dep("refresh", max_requests=20, window_seconds=60))],
)
def refresh_session(
    request: Request,
    response: Response,
    req: Optional[RefreshTokenSchema] = None,
    db: Session = Depends(get_db),
):
    raw_rt = (req.refresh_token if req and req.refresh_token else None) or request.cookies.get(REFRESH_COOKIE_NAME)
    if not raw_rt:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token required")

    payload = decode_jwt_token(raw_rt, expected_type="refresh")
    user_id = str(payload["sub"])
    jti = payload.get("jti")
    if not jti:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

    token_row = (
        db.query(models.RefreshToken)
        .filter(
            models.RefreshToken.id == jti,
            models.RefreshToken.user_id == user_id,
            models.RefreshToken.token_hash == hash_token(raw_rt),
        )
        .first()
    )

    if not token_row:
        clear_refresh_cookie(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

    user = db.query(models.User).filter(models.User.id == user_id).first()
    if token_row.revoked == 1:
        # Refresh token reuse detection: revoke active sessions for safety
        if user:
            invalidate_all_user_sessions(user, db)
        clear_refresh_cookie(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token has been revoked")

    now = datetime.now(timezone.utc)
    if _parse_iso(token_row.expires_at) <= now:
        token_row.revoked = 1
        db.commit()
        clear_refresh_cookie(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token expired")

    if not user or user.is_verified != 1:
        clear_refresh_cookie(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account unavailable")

    token_tv = payload.get("tv")
    current_tv = int(getattr(user, "token_version", 1) or 1)
    if token_tv is not None and int(token_tv) != current_tv:
        clear_refresh_cookie(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session invalidated")

    remember_flag = bool(getattr(token_row, "remember_me", 1))
    # Rotate refresh token: revoke old token immediately
    token_row.revoked = 1
    db.commit()

    return issue_token_pair(user, db, remember_me=remember_flag, response=response)


@app.post("/api/auth/logout")
def logout_user(
    request: Request,
    response: Response,
    req: Optional[LogoutSchema] = None,
    db: Session = Depends(get_db),
):
    raw_rt = (req.refresh_token if req and req.refresh_token else None) or request.cookies.get(REFRESH_COOKIE_NAME)
    if raw_rt:
        t_hash = hash_token(raw_rt)
        db.query(models.RefreshToken).filter(
            models.RefreshToken.token_hash == t_hash
        ).update({"revoked": 1})
        db.commit()
    clear_refresh_cookie(response)
    return {"status": "logged_out"}


@app.post("/api/auth/logout-all")
def logout_all_sessions(
    response: Response,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Revokes every refresh token and invalidates all active access JWTs across all devices."""
    invalidate_all_user_sessions(current_user, db)
    clear_refresh_cookie(response)
    return {"status": "all_sessions_revoked"}


@app.get("/api/auth/sessions")
def get_active_sessions(
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Returns active session count and JWT security metadata for the authenticated user."""
    now = datetime.now(timezone.utc)
    rows = (
        db.query(models.RefreshToken)
        .filter(
            models.RefreshToken.user_id == current_user.id,
            models.RefreshToken.revoked == 0,
        )
        .all()
    )
    active_count = sum(1 for r in rows if _parse_iso(r.expires_at) > now)
    return {
        "active_sessions": active_count,
        "token_version": int(getattr(current_user, "token_version", 1) or 1),
        "access_ttl_minutes": ACCESS_TOKEN_EXPIRE_MINUTES,
        "email_verified": bool(current_user.is_verified),
    }


@app.post(
    "/api/auth/forgot-password",
    dependencies=[Depends(rate_limit_dep("forgot_password", max_requests=5, window_seconds=600))],
)
async def forgot_password(req: ForgotPasswordSchema, db: Session = Depends(get_db)):
    norm_email = normalize_email(req.email)
    user = db.query(models.User).filter(models.User.email == norm_email).first()

    if user:
        await issue_and_send_otp(db, norm_email, purpose="reset_password", recipient_name=user.name)

    return {
        "message": "If an account with that email exists, a password reset verification code has been sent."
    }


@app.post("/api/auth/reset-password")
def reset_password(req: ResetPasswordSchema, response: Response, db: Session = Depends(get_db)):
    norm_email = normalize_email(req.email)
    verify_otp_code(db, norm_email, purpose="reset_password", otp=req.otp)

    user = db.query(models.User).filter(models.User.email == norm_email).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unable to reset password.")

    user.password_hash = hash_password(req.new_password)
    user.is_verified = 1
    db.commit()

    # Revoke ALL active refresh tokens AND invalidate ALL access JWTs across every device
    invalidate_all_user_sessions(user, db)
    clear_refresh_cookie(response)

    return {"message": "Password reset successfully. All prior sessions have been signed out."}


@app.get("/api/auth/me")
def get_auth_me(
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    has_profile = (
        db.query(models.UserProfile)
        .filter(models.UserProfile.user_id == current_user.id)
        .first()
        is not None
    )
    return {
        "id": current_user.id,
        "name": current_user.name,
        "email": current_user.email,
        "is_verified": bool(current_user.is_verified),
        "created_at": current_user.created_at,
        "has_profile": has_profile,
    }


# --- PROTECTED BODY COMPOSITION ML ENDPOINT ---

@app.post("/api/predict/body-comp")
def predict_body_comp(
    data: BodyCompPredictSchema,
    current_user: models.User = Depends(get_current_user),
):
    """
    Predicts body fat %, LBM, and SMM using trained scikit-learn regression model
    or calibrated anthropometric formula fallback with confidence bounds.
    """
    return predict_body_composition(
        age=data.age,
        sex=data.sex,
        height_cm=data.height_cm,
        weight_kg=data.weight_kg,
        waist_cm=data.waist_cm,
        hip_cm=data.hip_cm,
        arm_cm=data.arm_cm,
        neck_cm=data.neck_cm,
    )


# --- PROTECTED PER-USER PROFILE & PANTRY ENDPOINTS ---

@app.post("/api/profile")
def save_profile(
    data: ProfileSchema,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Creates or updates ONLY the authenticated user's profile in SQLite."""
    profile = (
        db.query(models.UserProfile)
        .filter(models.UserProfile.user_id == current_user.id)
        .first()
    )
    if not profile:
        profile = models.UserProfile(user_id=current_user.id, **data.model_dump())
        db.add(profile)
    else:
        for k, v in data.model_dump().items():
            setattr(profile, k, v)
    db.commit()
    db.refresh(profile)
    return {
        "age": profile.age,
        "sex": profile.sex,
        "height_cm": profile.height_cm,
        "weight_kg": profile.weight_kg,
        "activity_level": profile.activity_level,
        "goal": profile.goal,
        "target_weight_kg": profile.target_weight_kg,
        "diet_type": profile.diet_type,
        "body_comp_mode": profile.body_comp_mode,
        "body_fat_pct": profile.body_fat_pct,
        "skeletal_muscle_pct": profile.skeletal_muscle_pct,
        "workout_environment": profile.workout_environment,
        "experience_level": profile.experience_level,
        "days_per_week": profile.days_per_week,
        "extra_budget_inr": profile.extra_budget_inr,
    }


@app.get("/api/profile")
def get_profile(
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retrieves the authenticated user's profile, or returns default starter state."""
    profile = (
        db.query(models.UserProfile)
        .filter(models.UserProfile.user_id == current_user.id)
        .first()
    )
    if not profile:
        return ProfileSchema().model_dump()
    return {
        "age": profile.age,
        "sex": profile.sex,
        "height_cm": profile.height_cm,
        "weight_kg": profile.weight_kg,
        "activity_level": profile.activity_level,
        "goal": profile.goal,
        "target_weight_kg": profile.target_weight_kg,
        "diet_type": profile.diet_type,
        "body_comp_mode": profile.body_comp_mode,
        "body_fat_pct": profile.body_fat_pct,
        "skeletal_muscle_pct": profile.skeletal_muscle_pct,
        "workout_environment": profile.workout_environment,
        "experience_level": profile.experience_level,
        "days_per_week": profile.days_per_week,
        "extra_budget_inr": profile.extra_budget_inr,
    }


@app.get("/api/pantry")
def get_pantry(
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retrieves stored pantry items strictly scoped to the authenticated user."""
    items = (
        db.query(models.PantryItem)
        .filter(models.PantryItem.user_id == current_user.id)
        .all()
    )
    pantry_dict = {item.food_id: item.quantity for item in items}
    return {
        "pantry": pantry_dict,
        "items": [{"food_id": i.food_id, "quantity": i.quantity, "unit": i.unit} for i in items],
    }


@app.post("/api/pantry")
def save_pantry(
    data: PantryBatchInput,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Replaces ONLY the authenticated user's stored pantry inventory."""
    db.query(models.PantryItem).filter(
        models.PantryItem.user_id == current_user.id
    ).delete(synchronize_session=False)

    deduped: Dict[str, PantryItemInput] = {}
    for item in data.items:
        if item.quantity > 0:
            deduped[item.food_id] = item

    new_items = []
    for food_id, item in deduped.items():
        f = FOOD_MAP.get(food_id)
        unit = item.unit or (f["unit"] if f else "g")
        new_item = models.PantryItem(
            user_id=current_user.id,
            food_id=food_id,
            quantity=item.quantity,
            unit=unit,
        )
        db.add(new_item)
        new_items.append(new_item)
    db.commit()
    pantry_dict = {i.food_id: i.quantity for i in new_items}
    return {"pantry": pantry_dict, "count": len(new_items)}


@app.post("/api/pantry/preset-student")
def load_student_preset(
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Loads student kitchen preset strictly into the authenticated user's pantry."""
    student_items = [
        {"food_id": "rice_white", "quantity": 1000.0, "unit": "g"},
        {"food_id": "wheat_atta", "quantity": 1000.0, "unit": "g"},
        {"food_id": "moong_dal", "quantity": 500.0, "unit": "g"},
        {"food_id": "onion", "quantity": 500.0, "unit": "g"},
        {"food_id": "tomato", "quantity": 500.0, "unit": "g"},
        {"food_id": "potato", "quantity": 500.0, "unit": "g"},
        {"food_id": "milk", "quantity": 1000.0, "unit": "ml"},
        {"food_id": "curd", "quantity": 400.0, "unit": "g"},
        {"food_id": "mustard_oil", "quantity": 250.0, "unit": "ml"},
        {"food_id": "spices_basic", "quantity": 100.0, "unit": "g"},
    ]
    db.query(models.PantryItem).filter(
        models.PantryItem.user_id == current_user.id
    ).delete(synchronize_session=False)

    for item in student_items:
        db.add(
            models.PantryItem(
                user_id=current_user.id,
                food_id=item["food_id"],
                quantity=item["quantity"],
                unit=item["unit"],
            )
        )
    db.commit()
    return {"status": "success", "pantry": {i["food_id"]: i["quantity"] for i in student_items}}


# --- PROTECTED PLAN GENERATOR & OPTIMIZER ENDPOINTS ---

def _save_user_plan(db: Session, user_id: str, plan_payload: Dict[str, Any]) -> None:
    now_iso = datetime.now(timezone.utc).isoformat()
    row = db.query(models.SavedPlan).filter(models.SavedPlan.user_id == user_id).first()
    serialized = json.dumps(plan_payload)
    if not row:
        db.add(models.SavedPlan(user_id=user_id, plan_json=serialized, updated_at=now_iso))
    else:
        row.plan_json = serialized
        row.updated_at = now_iso
    db.commit()


@app.get("/api/plan/current")
def get_current_saved_plan(
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.query(models.SavedPlan).filter(models.SavedPlan.user_id == current_user.id).first()
    if not row:
        return {"plan": None}
    return {"plan": json.loads(row.plan_json)}


@app.post("/api/plan/generate")
def generate_full_plan(
    req: PlanGenerateRequest,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Main Plan Generator scoped strictly to authenticated user's custom overrides."""
    p = req.profile
    effective_prices = get_effective_prices(db, user_id=current_user.id)

    biometrics = calculate_biometrics(
        age=p.age,
        sex=p.sex,
        height_cm=p.height_cm,
        weight_kg=p.weight_kg,
        activity_level=p.activity_level,
        goal=p.goal,
        target_weight_kg=p.target_weight_kg,
        body_fat_pct=p.body_fat_pct,
        skeletal_muscle_pct=p.skeletal_muscle_pct,
    )

    clean_pantry = filter_pantry_by_diet(req.pantry, p.diet_type)
    audit = evaluate_pantry_sufficiency(
        pantry=clean_pantry,
        daily_calories=biometrics["target_calories"],
        daily_protein=biometrics["protein_target_g"],
        diet_type=p.diet_type,
    )

    min_gap_result = {"min_gap_cost_inr": 0.0, "gap_cart": {}, "itemized_shopping_list": []}
    if not audit["is_sufficient"]:
        min_gap_result = solve_minimum_gap(
            pantry=clean_pantry,
            shortfalls=audit["shortfalls"],
            diet_type=p.diet_type,
            effective_prices=effective_prices,
        )

    extra_upgrade = upgrade_budget_variety(
        current_pantry_ids=set(clean_pantry.keys()),
        min_gap_cart=min_gap_result["gap_cart"],
        extra_budget_inr=req.extra_budget_inr,
        diet_type=p.diet_type,
        effective_prices=effective_prices,
    )

    available_food_ids = (
        set(clean_pantry.keys())
        .union(min_gap_result["gap_cart"].keys())
        .union(extra_upgrade["extra_cart"].keys())
    )

    meal_plan = generate_7day_meal_plan(
        available_food_ids=available_food_ids,
        diet_type=p.diet_type,
        target_calories=biometrics["target_calories"],
        target_protein=biometrics["protein_target_g"],
        effective_prices=effective_prices,
    )

    workout_plan = generate_workout_plan(
        environment=p.workout_environment,
        experience_level=p.experience_level,
        days_per_week=p.days_per_week,
        goal=p.goal,
    )

    result = {
        "biometrics": biometrics,
        "sufficiency": audit,
        "minimum_gap": min_gap_result,
        "extra_budget": extra_upgrade,
        "meal_plan": meal_plan,
        "workout_plan": workout_plan,
    }
    _save_user_plan(db, current_user.id, result)
    return result


@app.post("/api/plan/upgrade-budget")
def upgrade_budget_plan(
    req: BudgetUpgradeRequest,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Dynamically recalculates extra cart & refreshed meal plan for current user."""
    p = req.profile
    effective_prices = get_effective_prices(db, user_id=current_user.id)

    biometrics = calculate_biometrics(
        age=p.age,
        sex=p.sex,
        height_cm=p.height_cm,
        weight_kg=p.weight_kg,
        activity_level=p.activity_level,
        goal=p.goal,
        target_weight_kg=p.target_weight_kg,
        body_fat_pct=p.body_fat_pct,
        skeletal_muscle_pct=p.skeletal_muscle_pct,
    )

    clean_pantry = filter_pantry_by_diet(req.pantry, p.diet_type)
    audit = evaluate_pantry_sufficiency(
        pantry=clean_pantry,
        daily_calories=biometrics["target_calories"],
        daily_protein=biometrics["protein_target_g"],
        diet_type=p.diet_type,
    )

    min_gap_result = {"min_gap_cost_inr": 0.0, "gap_cart": {}, "itemized_shopping_list": []}
    if not audit["is_sufficient"]:
        min_gap_result = solve_minimum_gap(
            pantry=clean_pantry,
            shortfalls=audit["shortfalls"],
            diet_type=p.diet_type,
            effective_prices=effective_prices,
        )

    extra_upgrade = upgrade_budget_variety(
        current_pantry_ids=set(clean_pantry.keys()),
        min_gap_cart=min_gap_result["gap_cart"],
        extra_budget_inr=req.extra_budget_inr,
        diet_type=p.diet_type,
        effective_prices=effective_prices,
    )

    available_food_ids = (
        set(clean_pantry.keys())
        .union(min_gap_result["gap_cart"].keys())
        .union(extra_upgrade["extra_cart"].keys())
    )

    meal_plan = generate_7day_meal_plan(
        available_food_ids=available_food_ids,
        diet_type=p.diet_type,
        target_calories=biometrics["target_calories"],
        target_protein=biometrics["protein_target_g"],
        effective_prices=effective_prices,
    )

    return {
        "extra_budget": extra_upgrade,
        "meal_plan": meal_plan,
    }


@app.get("/api/plan/alternatives")
@app.get("/api/plan/swaps")
def get_plan_alternatives(
    slot: Optional[str] = None,
    diet_type: Optional[str] = None,
    current_user: models.User = Depends(get_current_user),
):
    """Returns swappable cookable alternatives with complete video and web recipe URLs."""
    results = DISHES_LIST
    if slot:
        results = [d for d in results if d["slot"] == slot]
    if diet_type:
        results = [d for d in results if is_dish_compliant_with_diet(d, diet_type)]
    return [
        {
            **d,
            "video_recipe_url": d.get("video_recipe_url") or get_dish_recipe_urls(d)[0],
            "web_recipe_url": d.get("web_recipe_url") or get_dish_recipe_urls(d)[1],
        }
        for d in results
    ]


@app.post("/api/plan/swap-dish")
def swap_dish_slot(
    req: DishSwapRequest,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Swaps a single meal slot using authenticated user's effective prices."""
    if req.new_dish_id not in DISH_MAP:
        raise HTTPException(status_code=404, detail="Dish not found")

    new_d = DISH_MAP[req.new_dish_id]
    mult = req.serving_multiplier
    effective_prices = get_effective_prices(db, user_id=current_user.id)
    dish_cost = calculate_dish_cost(new_d, effective_prices)
    new_v_url, new_w_url = get_dish_recipe_urls(new_d)

    updated_meals = []
    for m in req.day_meals:
        raw_swaps = m.get("swap_options", [])
        enriched_swaps = []
        for opt in raw_swaps:
            if isinstance(opt, dict):
                ov, ow = get_dish_recipe_urls(opt)
                enriched_swaps.append({
                    **opt,
                    "video_recipe_url": opt.get("video_recipe_url") or ov,
                    "web_recipe_url": opt.get("web_recipe_url") or ow,
                })
            elif isinstance(opt, str) and opt in DISH_MAP:
                ov, ow = get_dish_recipe_urls(DISH_MAP[opt])
                enriched_swaps.append({
                    "id": opt,
                    "name": DISH_MAP[opt]["name"],
                    "slot": DISH_MAP[opt]["slot"],
                    "calories": DISH_MAP[opt]["calories"],
                    "protein_g": DISH_MAP[opt]["protein_g"],
                    "prep_time_mins": DISH_MAP[opt]["prep_time_mins"],
                    "video_recipe_url": ov,
                    "web_recipe_url": ow,
                })
            else:
                enriched_swaps.append(opt)

        if m["slot"] == req.slot:
            p = round(new_d["protein_g"] * mult, 1)
            c = round(new_d["carbs_g"] * mult, 1)
            f = round(new_d["fats_g"] * mult, 1)
            fib = round(new_d["fiber_g"] * mult, 1)
            cals = round((p * 4.0) + (c * 4.0) + (f * 9.0))
            updated_meals.append({
                "meal_id": f"{new_d['id']}_{req.day_index}_{req.slot}",
                "dish_id": new_d["id"],
                "name": new_d["name"],
                "slot": req.slot,
                "prep_time_mins": new_d["prep_time_mins"],
                "protein_g": p,
                "carbs_g": c,
                "fats_g": f,
                "fiber_g": fib,
                "calories": cals,
                "cost_inr": round(dish_cost * mult, 2),
                "serving_multiplier": mult,
                "ingredients": new_d["ingredients"],
                "recipe_steps": new_d["recipe_steps"],
                "swap_options": enriched_swaps,
                "video_recipe_url": new_v_url,
                "web_recipe_url": new_w_url,
            })
        else:
            mv, mw = get_dish_recipe_urls(m)
            updated_meals.append({
                **m,
                "swap_options": enriched_swaps,
                "video_recipe_url": m.get("video_recipe_url") or mv,
                "web_recipe_url": m.get("web_recipe_url") or mw,
            })

    day_p = round(sum(m["protein_g"] for m in updated_meals), 1)
    day_c = round(sum(m["carbs_g"] for m in updated_meals), 1)
    day_f = round(sum(m["fats_g"] for m in updated_meals), 1)
    day_fib = round(sum(m["fiber_g"] for m in updated_meals), 1)
    day_cals = round((day_p * 4.0) + (day_c * 4.0) + (day_f * 9.0))

    return {
        "day_index": req.day_index,
        "meals": updated_meals,
        "summary": {
            "calories": day_cals,
            "protein_g": day_p,
            "carbs_g": day_c,
            "fats_g": day_f,
            "fiber_g": day_fib,
            "target_calories": req.target_calories,
            "target_protein_g": req.target_protein,
        },
    }


# --- PROTECTED WORKOUT PROGRESS ENDPOINTS ---

@app.get("/api/workouts/progress")
def get_workout_progress(
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(models.WorkoutProgress)
        .filter(models.WorkoutProgress.user_id == current_user.id)
        .all()
    )
    return {"completed": {r.exercise_key: bool(r.completed) for r in rows if r.completed}}


@app.post("/api/workouts/progress")
def set_workout_progress(
    data: WorkoutProgressInput,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now_iso = datetime.now(timezone.utc).isoformat()
    row = (
        db.query(models.WorkoutProgress)
        .filter(
            models.WorkoutProgress.user_id == current_user.id,
            models.WorkoutProgress.exercise_key == data.exercise_key,
        )
        .first()
    )
    if not row:
        row = models.WorkoutProgress(
            user_id=current_user.id,
            exercise_key=data.exercise_key,
            completed=1 if data.completed else 0,
            updated_at=now_iso,
        )
        db.add(row)
    else:
        row.completed = 1 if data.completed else 0
        row.updated_at = now_iso
    db.commit()
    return {"exercise_key": data.exercise_key, "completed": bool(row.completed)}


# --- PROTECTED WEIGHT LOGS & STALL ADJUSTER ENDPOINTS (ZERO IDOR) ---

@app.post("/api/weight-log")
@app.post("/api/checkin")
def add_weight_log(
    log_in: WeightLogInput,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Logs weekly weight check-in strictly for authenticated current_user.id."""
    clean_weight = round(float(log_in.weight_kg), 1)
    logged_date = log_in.date or datetime.now(timezone.utc).strftime("%Y-%m-%d")

    new_log = models.WeightLog(
        user_id=current_user.id,
        weight_kg=clean_weight,
        logged_date=logged_date,
        notes=log_in.notes,
    )
    db.add(new_log)
    db.commit()
    db.refresh(new_log)

    recent_logs = (
        db.query(models.WeightLog)
        .filter(models.WeightLog.user_id == current_user.id)
        .order_by(models.WeightLog.id.desc())
        .limit(3)
        .all()
    )
    profile = (
        db.query(models.UserProfile)
        .filter(models.UserProfile.user_id == current_user.id)
        .first()
    )
    goal = profile.goal if profile else "cut"

    adjustment_recommendation = None
    if len(recent_logs) >= 2:
        w1 = recent_logs[0].weight_kg
        w2 = recent_logs[1].weight_kg
        diff = abs(w1 - w2)

        if goal == "cut":
            if w1 >= (w2 - 0.1) or diff < 0.15:
                adjustment_recommendation = {
                    "stalled": True,
                    "calorie_adjustment": -150,
                    "message": "Weight has plateaued over your last 2 check-ins. Recommended: decrease daily intake by 150 kcal to resume safe fat loss.",
                }
        elif goal == "lean_bulk":
            if w1 <= (w2 + 0.1) or diff < 0.15:
                adjustment_recommendation = {
                    "stalled": True,
                    "calorie_adjustment": 150,
                    "message": "Weight has plateaued over your last 2 check-ins. Recommended: increase daily intake by 150 kcal to stimulate lean muscle growth.",
                }

    return {
        "logged": {
            "id": new_log.id,
            "weight_kg": clean_weight,
            "logged_at": new_log.logged_date,
            "date": new_log.logged_date,
            "notes": new_log.notes,
        },
        "adjustment": adjustment_recommendation,
    }


@app.get("/api/weight-logs")
@app.get("/api/checkin")
def get_weight_logs(
    sort: str = "asc",
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Returns chronological weight log history filtered strictly by authenticated user."""
    query = db.query(models.WeightLog).filter(models.WeightLog.user_id == current_user.id)
    if sort.lower() == "desc":
        logs = query.order_by(models.WeightLog.id.desc()).all()
    else:
        logs = query.order_by(models.WeightLog.id.asc()).all()

    return [
        {
            "id": l.id,
            "weight_kg": round(float(l.weight_kg), 1),
            "logged_at": l.logged_date,
            "date": l.logged_date,
            "notes": l.notes,
        }
        for l in logs
    ]


@app.delete("/api/checkin/{checkin_id}")
@app.delete("/api/weight-log/{checkin_id}")
def delete_weight_log(
    checkin_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Deletes a check-in log entry ONLY if owned by current_user; returns 404 otherwise."""
    log = (
        db.query(models.WeightLog)
        .filter(
            models.WeightLog.id == checkin_id,
            models.WeightLog.user_id == current_user.id,
        )
        .first()
    )
    if not log:
        raise HTTPException(status_code=404, detail="Check-in log not found")

    db.delete(log)
    db.commit()
    return {"status": "deleted", "id": checkin_id}


# --- LIVE MARKET PRICE & PROTECTED USER OVERRIDE ENDPOINTS ---

@app.get("/api/prices/status")
def get_prices_status(
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Returns live market price status & user-scoped effective prices."""
    return get_price_status_report(db, user_id=current_user.id)


@app.post("/api/prices/sync")
async def trigger_manual_sync(
    x_sync_secret: Optional[str] = Header(None, alias="X-Sync-Secret"),
    db: Session = Depends(get_db),
):
    """
    Triggers on-demand AGMARKNET daily price sync.
    Secured by SYNC_SECRET environment variable.
    """
    cfg = get_config()
    expected_secret = cfg.get("sync_secret")
    if expected_secret:
        if not x_sync_secret or x_sync_secret != expected_secret:
            raise HTTPException(status_code=401, detail="Invalid or missing X-Sync-Secret header")

    return await sync_daily_prices(db)


@app.put("/api/prices/override/{food_id}")
def set_price_override(
    food_id: str,
    data: PriceOverrideInput,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Sets a local retail price override strictly scoped to authenticated current_user.id."""
    if food_id not in FOOD_MAP:
        raise HTTPException(status_code=404, detail=f"Food item '{food_id}' not found in food catalog")

    override = (
        db.query(models.UserPriceOverride)
        .filter(
            models.UserPriceOverride.user_id == current_user.id,
            models.UserPriceOverride.food_id == food_id,
        )
        .first()
    )

    now_iso = datetime.now(timezone.utc).isoformat()

    if not override:
        override = models.UserPriceOverride(
            user_id=current_user.id,
            food_id=food_id,
            custom_price=round(data.custom_price, 2),
            updated_at=now_iso,
        )
        db.add(override)
    else:
        override.custom_price = round(data.custom_price, 2)
        override.updated_at = now_iso

    db.commit()

    effective = get_effective_prices(db, user_id=current_user.id)
    return {
        "status": "success",
        "food_id": food_id,
        "custom_price": override.custom_price,
        "effective_price": effective[food_id],
    }


@app.delete("/api/prices/override/{food_id}")
def delete_price_override(
    food_id: str,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Removes authenticated user's local price override for food_id."""
    if food_id not in FOOD_MAP:
        raise HTTPException(status_code=404, detail=f"Food item '{food_id}' not found in food catalog")

    override = (
        db.query(models.UserPriceOverride)
        .filter(
            models.UserPriceOverride.user_id == current_user.id,
            models.UserPriceOverride.food_id == food_id,
        )
        .first()
    )

    if override:
        db.delete(override)
        db.commit()

    effective = get_effective_prices(db, user_id=current_user.id)
    return {
        "status": "reset",
        "food_id": food_id,
        "effective_price": effective[food_id],
    }
