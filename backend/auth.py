import os
import uuid
import hashlib
import secrets
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional, Dict, Any

import bcrypt
import jwt
from dotenv import load_dotenv
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from database import get_db
import models

logger = logging.getLogger("nutriforge.auth")

# Load backend/.env at startup
ENV_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
load_dotenv(ENV_PATH)

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 30
REFRESH_TOKEN_EXPIRE_DAYS = 7

_EPHEMERAL_DEV_SECRET: Optional[str] = None
security_scheme = HTTPBearer(auto_error=False)


def get_app_env() -> str:
    return os.getenv("APP_ENV", "development").strip().lower()


def get_jwt_secret() -> str:
    global _EPHEMERAL_DEV_SECRET
    env_secret = os.getenv("JWT_SECRET_KEY", "").strip()
    if env_secret:
        return env_secret

    if get_app_env() == "production":
        raise RuntimeError(
            "FATAL: JWT_SECRET_KEY is missing in APP_ENV=production."
        )

    if _EPHEMERAL_DEV_SECRET is None:
        _EPHEMERAL_DEV_SECRET = secrets.token_urlsafe(48)
        logger.warning(
            "JWT_SECRET_KEY is not set in development; generated ephemeral secret for this process."
        )
    return _EPHEMERAL_DEV_SECRET


def validate_startup_config() -> None:
    """Fail-fast validation on production startup."""
    app_env = get_app_env()
    secret = os.getenv("JWT_SECRET_KEY", "").strip()
    email_mode = os.getenv("EMAIL_MODE", "console").strip().lower()

    if app_env == "production":
        if not secret or len(secret) < 32:
            raise RuntimeError(
                "FATAL: In APP_ENV=production, JWT_SECRET_KEY must be set and at least 32 characters long."
            )
        if email_mode == "brevo":
            brevo_key = os.getenv("BREVO_API_KEY", "").strip()
            brevo_sender = os.getenv("BREVO_SENDER_EMAIL", "").strip()
            if not brevo_key or not brevo_sender:
                raise RuntimeError(
                    "FATAL: In APP_ENV=production with EMAIL_MODE=brevo, BREVO_API_KEY and BREVO_SENDER_EMAIL are required."
                )
    else:
        # Ensure ephemeral warning runs once on dev startup if unset
        get_jwt_secret()


def get_allowed_origins() -> list[str]:
    raw = os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,https://smart-pantry-chef-tau.vercel.app"
    )
    origins = [o.strip() for o in raw.split(",") if o.strip() and o.strip() != "*"]
    if not origins:
        return [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "https://smart-pantry-chef-tau.vercel.app",
        ]
    return origins


def normalize_email(email: str) -> str:
    return email.strip().lower()


def hash_password(password: str) -> str:
    pw_bytes = password.encode("utf-8")
    if len(pw_bytes) > 72:
        raise ValueError("Password must not exceed 72 UTF-8 bytes.")
    return bcrypt.hashpw(pw_bytes, bcrypt.gensalt()).decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        pw_bytes = plain_password.encode("utf-8")
        if len(pw_bytes) > 72:
            return False
        return bcrypt.checkpw(pw_bytes, password_hash.encode("utf-8"))
    except Exception:
        return False


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_access_token(user_id: str) -> str:
    now = datetime.now(timezone.utc)
    exp = now + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {
        "sub": str(user_id),
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
        "jti": str(uuid.uuid4()),
    }
    return jwt.encode(payload, get_jwt_secret(), algorithm=ALGORITHM)


def create_refresh_token(user_id: str, db: Session) -> str:
    now = datetime.now(timezone.utc)
    exp = now + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS)
    jti = str(uuid.uuid4())
    payload = {
        "sub": str(user_id),
        "type": "refresh",
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
        "jti": jti,
    }
    token = jwt.encode(payload, get_jwt_secret(), algorithm=ALGORITHM)

    db_token = models.RefreshToken(
        id=jti,
        user_id=str(user_id),
        token_hash=hash_token(token),
        expires_at=exp.isoformat(),
        revoked=0,
        created_at=now.isoformat(),
    )
    db.add(db_token)
    db.commit()
    return token


def issue_token_pair(user: models.User, db: Session) -> Dict[str, Any]:
    access_token = create_access_token(user.id)
    refresh_token = create_refresh_token(user.id, db)
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "is_verified": bool(user.is_verified),
        },
    }


def decode_jwt_token(token: str, expected_type: str) -> Dict[str, Any]:
    try:
        payload = jwt.decode(token, get_jwt_secret(), algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if payload.get("type") != expected_type or not payload.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token type or claims",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return payload


def revoke_all_user_refresh_tokens(user_id: str, db: Session) -> None:
    db.query(models.RefreshToken).filter(
        models.RefreshToken.user_id == user_id,
        models.RefreshToken.revoked == 0,
    ).update({"revoked": 1})
    db.commit()


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme),
    db: Session = Depends(get_db),
) -> models.User:
    if not credentials or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = decode_jwt_token(credentials.credentials, expected_type="access")
    user_id = str(payload["sub"])

    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user or user.is_verified != 1:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found or email not verified",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user
