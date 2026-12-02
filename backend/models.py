import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Column,
    Integer,
    String,
    Float,
    DateTime,
    Text,
    ForeignKey,
    PrimaryKeyConstraint,
    UniqueConstraint,
)
from database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ==============================================================================
# AUTHENTICATION & SECURITY TABLES
# ==============================================================================

class User(Base):
    __tablename__ = "users"

    id = Column(String, primary_key=True, default=_uuid)
    name = Column(String, nullable=False)
    email = Column(String, unique=True, nullable=False, index=True)
    password_hash = Column(String, nullable=False)
    is_verified = Column(Integer, nullable=False, default=0)
    token_version = Column(Integer, nullable=False, default=1)
    created_at = Column(String, nullable=False, default=_now_iso)


class EmailOTP(Base):
    __tablename__ = "email_otps"

    id = Column(String, primary_key=True, default=_uuid)
    email = Column(String, nullable=False, index=True)
    purpose = Column(String, nullable=False)  # 'verify_email' | 'reset_password'
    otp_hash = Column(String, nullable=False)
    attempts = Column(Integer, nullable=False, default=0)
    used = Column(Integer, nullable=False, default=0)
    expires_at = Column(String, nullable=False)
    created_at = Column(String, nullable=False, default=_now_iso)


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    id = Column(String, primary_key=True, default=_uuid)  # jti
    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String, nullable=False, index=True)
    remember_me = Column(Integer, nullable=False, default=1)
    expires_at = Column(String, nullable=False)
    revoked = Column(Integer, nullable=False, default=0)
    created_at = Column(String, nullable=False, default=_now_iso)


# ==============================================================================
# STRICTLY PRIVATE PER-USER TABLES (ALL SCOPED BY user_id)
# ==============================================================================

class UserProfile(Base):
    __tablename__ = "user_profiles"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True, index=True)
    age = Column(Integer, default=24)
    sex = Column(String, default="male")  # "male", "female"
    height_cm = Column(Float, default=175.0)
    weight_kg = Column(Float, default=72.0)
    activity_level = Column(String, default="moderate")  # "sedentary", "light", "moderate", "active"
    goal = Column(String, default="lean_bulk")  # "cut", "lean_bulk", "recomp"
    target_weight_kg = Column(Float, default=76.0)
    diet_type = Column(String, default="veg")  # "veg", "eggetarian", "non_veg"
    body_comp_mode = Column(String, default="quick")  # "quick", "smart_ml", "scan"
    body_fat_pct = Column(Float, nullable=True)
    skeletal_muscle_pct = Column(Float, nullable=True)
    workout_environment = Column(String, default="without_gym")  # "with_gym", "without_gym"
    experience_level = Column(String, default="beginner")  # "beginner", "intermediate"
    days_per_week = Column(Integer, default=4)
    extra_budget_inr = Column(Float, default=0.0)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class PantryItem(Base):
    __tablename__ = "pantry_items"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    food_id = Column(String, nullable=False)
    quantity = Column(Float, nullable=False)
    unit = Column(String, default="g")
    updated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("user_id", "food_id", name="uq_pantry_user_food"),
    )


class WeightLog(Base):
    __tablename__ = "weight_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    logged_date = Column(String, default=lambda: datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    weight_kg = Column(Float, nullable=False)
    notes = Column(String, nullable=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))


class UserPriceOverride(Base):
    __tablename__ = "user_price_overrides"

    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    food_id = Column(String, nullable=False)
    custom_price = Column(Float, nullable=False)
    updated_at = Column(String, nullable=False, default=_now_iso)

    __table_args__ = (
        PrimaryKeyConstraint("user_id", "food_id"),
    )


class SavedPlan(Base):
    __tablename__ = "saved_plans"

    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    plan_json = Column(Text, nullable=False)
    updated_at = Column(String, nullable=False, default=_now_iso)


class WorkoutProgress(Base):
    __tablename__ = "workout_progress"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(String, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    exercise_key = Column(String, nullable=False)
    completed = Column(Integer, nullable=False, default=1)
    updated_at = Column(String, nullable=False, default=_now_iso)

    __table_args__ = (
        UniqueConstraint("user_id", "exercise_key", name="uq_workout_user_exercise"),
    )


# ==============================================================================
# SHARED / PUBLIC MARKET TABLES
# ==============================================================================

class LivePrice(Base):
    __tablename__ = "live_prices"

    food_id = Column(String, primary_key=True, index=True)
    price_per_unit = Column(Float, nullable=False)
    raw_modal_quintal = Column(Float, nullable=True)
    source = Column(String, default="agmarknet_daily")
    state = Column(String, nullable=True)
    updated_at = Column(String, nullable=False)  # ISO-8601 UTC string


class PriceSyncLog(Base):
    __tablename__ = "price_sync_logs"

    id = Column(Integer, primary_key=True, autoincrement=True)
    status = Column(String, nullable=False)  # "ok" | "partial" | "skipped" | "failed"
    state = Column(String, nullable=True)
    updated_count = Column(Integer, default=0)
    skipped_items_json = Column(Text, default="[]")
    error_message = Column(Text, nullable=True)
    synced_at = Column(String, nullable=False)  # ISO-8601 UTC string
