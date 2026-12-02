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
from fastapi import Depends, HTTPException, Response, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from database import get_db
import models

logger = logging.getLogger("nutriforge.auth")

# Load backend/.env at startup
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ENV_PATH = os.path.join(BASE_DIR, ".env")
DEV_SECRET_PATH = os.path.join(BASE_DIR, ".dev_jwt_secret")
load_dotenv(ENV_PATH)

ALGORITHM = "HS256"
JWT_ISSUER = "nutriforge-api"
JWT_AUDIENCE = "nutriforge-client"
ACCESS_TOKEN_EXPIRE_MINUTES = 30
REFRESH_TOKEN_REMEMBER_DAYS = 30
REFRESH_TOKEN_SHORT_HOURS = 24
REFRESH_COOKIE_NAME = "nf_refresh_token"

_EPHEMERAL_DEV_SECRET: Optional[str] = None
security_scheme = HTTPBearer(auto_error=False)


def get_app_env() -> str:
    return os.getenv("APP_ENV", "development").strip().lower()


def is_production() -> bool:
    return get_app_env() == "production"


def get_jwt_secret() -> str:
    global _EPHEMERAL_DEV_SECRET
    env_secret = os.getenv("JWT_SECRET_KEY", "").strip()
    if env_secret:
        return env_secret

    if is_production():
        raise RuntimeError(
            "FATAL: JWT_SECRET_KEY is missing in APP_ENV=production."
        )

    if _EPHEMERAL_DEV_SECRET is None:
        if os.path.isfile(DEV_SECRET_PATH):
            try:
                with open(DEV_SECRET_PATH, "r", encoding="utf-8") as fh:
                    saved = fh.read().strip()
                if len(saved) >= 32:
                    _EPHEMERAL_DEV_SECRET = saved
            except OSError:
                pass
        if _EPHEMERAL_DEV_SECRET is None:
            _EPHEMERAL_DEV_SECRET = secrets.token_urlsafe(48)
            try:
                with open(DEV_SECRET_PATH, "w", encoding="utf-8") as fh:
                    fh.write(_EPHEMERAL_DEV_SECRET)
            except OSError:
                pass
            logger.warning(
                "JWT_SECRET_KEY is not set in development; persisted local dev secret in backend/.dev_jwt_secret so restarts keep JWT sessions intact."
            )
    return _EPHEMERAL_DEV_SECRET


def validate_startup_config() -> None:
    """Fail-fast validation on production startup."""
    secret = os.getenv("JWT_SECRET_KEY", "").strip()
    email_mode = os.getenv("EMAIL_MODE", "console").strip().lower()

    if is_production():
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


def create_access_token(user_id: str, token_version: int = 1) -> str:
    now = datetime.now(timezone.utc)
    exp = now + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {
        "sub": str(user_id),
        "type": "access",
        "tv": int(token_version),
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
        "jti": str(uuid.uuid4()),
    }
    return jwt.encode(payload, get_jwt_secret(), algorithm=ALGORITHM)


def create_refresh_token(
    user_id: str,
    db: Session,
    remember_me: bool = True,
    token_version: int = 1,
) -> tuple[str, int]:
    now = datetime.now(timezone.utc)
    ttl = (
        timedelta(days=REFRESH_TOKEN_REMEMBER_DAYS)
        if remember_me
        else timedelta(hours=REFRESH_TOKEN_SHORT_HOURS)
    )
    exp = now + ttl
    jti = str(uuid.uuid4())
    payload = {
        "sub": str(user_id),
        "type": "refresh",
        "tv": int(token_version),
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
        "jti": jti,
    }
    token = jwt.encode(payload, get_jwt_secret(), algorithm=ALGORITHM)

    db_token = models.RefreshToken(
        id=jti,
        user_id=str(user_id),
        token_hash=hash_token(token),
        remember_me=1 if remember_me else 0,
        expires_at=exp.isoformat(),
        revoked=0,
        created_at=now.isoformat(),
    )
    db.add(db_token)
    db.commit()
    return token, int(ttl.total_seconds())


def set_refresh_cookie(response: Response, refresh_token: str, max_age_seconds: int, remember_me: bool = True) -> None:
    prod = is_production()
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=prod,
        samesite="none" if prod else "lax",
        max_age=max_age_seconds if remember_me else None,
        path="/api/auth",
    )


def clear_refresh_cookie(response: Response) -> None:
    prod = is_production()
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        httponly=True,
        secure=prod,
        samesite="none" if prod else "lax",
        path="/api/auth",
    )


def issue_token_pair(
    user: models.User,
    db: Session,
    remember_me: bool = True,
    response: Optional[Response] = None,
) -> Dict[str, Any]:
    tv = int(getattr(user, "token_version", 1) or 1)
    access_token = create_access_token(user.id, token_version=tv)
    refresh_token, ttl_seconds = create_refresh_token(
        user.id, db, remember_me=remember_me, token_version=tv
    )
    if response is not None:
        set_refresh_cookie(response, refresh_token, ttl_seconds, remember_me=remember_me)
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "expires_in": ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        "remember_me": bool(remember_me),
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "is_verified": bool(user.is_verified),
        },
    }


def decode_jwt_token(token: str, expected_type: str) -> Dict[str, Any]:
    try:
        payload = jwt.decode(
            token,
            get_jwt_secret(),
            algorithms=[ALGORITHM],
            issuer=JWT_ISSUER,
            audience=JWT_AUDIENCE,
            leeway=10,
            options={"require": ["sub", "exp", "iat", "jti", "type"]},
        )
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


def invalidate_all_user_sessions(user: models.User, db: Session) -> None:
    """Revokes all refresh tokens AND increments token_version so every active access JWT dies instantly."""
    user.token_version = int(getattr(user, "token_version", 1) or 1) + 1
    db.query(models.RefreshToken).filter(
        models.RefreshToken.user_id == user.id,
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

    token_tv = payload.get("tv")
    current_tv = int(getattr(user, "token_version", 1) or 1)
    if token_tv is not None and int(token_tv) != current_tv:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has been invalidated. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user
