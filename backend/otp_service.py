import os
import hmac
import hashlib
import secrets
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

import models
from auth import get_jwt_secret, normalize_email

logger = logging.getLogger("nutriforge.otp")

OTP_EXPIRE_MINUTES = 10
OTP_MAX_ATTEMPTS = 5
OTP_RESEND_COOLDOWN_SECONDS = 60
BREVO_EMAIL_ENDPOINT = "https://api.brevo.com/v3/smtp/email"


def generate_otp_code() -> str:
    """Cryptographically secure 6-digit OTP generator."""
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_otp(email: str, purpose: str, otp: str) -> str:
    """Keyed HMAC-SHA256 hash using JWT_SECRET_KEY so plaintext OTPs never touch SQLite."""
    secret = get_jwt_secret().encode("utf-8")
    msg = f"{normalize_email(email)}:{purpose}:{otp.strip()}".encode("utf-8")
    return hmac.new(secret, msg, hashlib.sha256).hexdigest()


def _parse_iso(ts: str) -> datetime:
    dt = datetime.fromisoformat(ts)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _build_email_content(otp: str, purpose: str, recipient_name: str = "") -> tuple[str, str, str]:
    greeting = f"Hi {recipient_name}," if recipient_name else "Hello,"
    if purpose == "reset_password":
        subject = "Reset your NutriForge password — Verification Code"
        action_title = "Password Reset Request"
        action_desc = "Use the 6-digit security code below to reset your NutriForge account password."
    else:
        subject = "Verify your NutriForge account — 6-Digit Code"
        action_title = "Verify Your Email Address"
        action_desc = "Welcome to NutriForge. Enter the 6-digit verification code below to activate your account."

    html_content = f"""
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #0B0F0E; color: #F3F7F5; padding: 32px 20px;">
      <div style="max-width: 480px; margin: 0 auto; background-color: #111715; border: 1px solid #1E2925; border-radius: 16px; padding: 32px;">
        <div style="font-size: 20px; font-weight: 800; color: #34D399; margin-bottom: 8px;">⚡ NutriForge</div>
        <h2 style="font-size: 18px; font-weight: 700; color: #F3F7F5; margin: 0 0 12px 0;">{action_title}</h2>
        <p style="font-size: 14px; color: #A3B5AD; line-height: 1.6; margin: 0 0 24px 0;">{greeting}<br/>{action_desc}</p>
        <div style="background-color: #0B0F0E; border: 1px solid #10B981; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 24px;">
          <span style="font-family: monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #F3F7F5;">{otp}</span>
        </div>
        <p style="font-size: 12px; color: #8A9E96; margin: 0;">
          This code expires in <strong>10 minutes</strong> and can only be used once. If you did not request this code, you can safely ignore this email.
        </p>
      </div>
    </div>
    """

    text_content = (
        f"NutriForge — {action_title}\n\n"
        f"{greeting}\n"
        f"{action_desc}\n\n"
        f"Your 6-digit verification code: {otp}\n\n"
        f"This code expires in 10 minutes and can only be used once."
    )
    return subject, html_content, text_content


async def _send_via_brevo(email: str, subject: str, html_content: str, text_content: str) -> None:
    api_key = os.getenv("BREVO_API_KEY", "").strip()
    sender_email = os.getenv("BREVO_SENDER_EMAIL", "").strip()
    sender_name = os.getenv("BREVO_SENDER_NAME", "NutriForge Security").strip()

    if not api_key or not sender_email:
        logger.error("Brevo delivery failed: BREVO_API_KEY or BREVO_SENDER_EMAIL is not configured.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email delivery service is not configured. Please contact support."
        )

    headers = {
        "api-key": api_key,
        "content-type": "application/json",
        "accept": "application/json",
    }
    payload = {
        "sender": {"name": sender_name, "email": sender_email},
        "to": [{"email": email}],
        "subject": subject,
        "htmlContent": html_content,
        "textContent": text_content,
    }

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(BREVO_EMAIL_ENDPOINT, headers=headers, json=payload)

        if resp.status_code >= 400:
            # Never log BREVO_API_KEY or raw OTP
            logger.error(
                "Brevo REST API returned HTTP %s while dispatching OTP email.",
                resp.status_code
            )
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Failed to deliver verification email. Please try again shortly."
            )
    except HTTPException:
        raise
    except (httpx.TimeoutException, httpx.RequestError) as exc:
        logger.error("Network/timeout error communicating with Brevo API: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email delivery service temporarily unreachable. Please try again."
        )


def _send_via_console(email: str, purpose: str, otp: str) -> None:
    print(
        f"\n================ NUTRIFORGE DEV OTP ================\n"
        f" Recipient : {email}\n"
        f" Purpose   : {purpose}\n"
        f" OTP Code  : {otp}\n"
        f" Expires   : {OTP_EXPIRE_MINUTES} minutes\n"
        f"====================================================\n",
        flush=True
    )


async def issue_and_send_otp(
    db: Session,
    email: str,
    purpose: str,
    recipient_name: str = ""
) -> None:
    """
    Issues a hardened 6-digit OTP:
    1. Enforces 60s resend cooldown per (email, purpose).
    2. Supersedes (marks used=1) all prior unused OTPs for (email, purpose).
    3. Stores only HMAC-SHA256 hash in SQLite (10 min expiry).
    4. Dispatches via EMAIL_MODE ('console' or 'brevo').
    """
    norm_email = normalize_email(email)
    now = datetime.now(timezone.utc)

    # Check 60-second cooldown on latest OTP for (email, purpose)
    latest_otp = (
        db.query(models.EmailOTP)
        .filter(
            models.EmailOTP.email == norm_email,
            models.EmailOTP.purpose == purpose,
        )
        .order_by(models.EmailOTP.created_at.desc())
        .first()
    )

    if latest_otp:
        created_dt = _parse_iso(latest_otp.created_at)
        elapsed = (now - created_dt).total_seconds()
        if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
            retry_after = max(1, int(OTP_RESEND_COOLDOWN_SECONDS - elapsed))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {retry_after} seconds before requesting another verification code.",
                headers={"Retry-After": str(retry_after)},
            )

    # Supersede all existing unused OTPs for this (email, purpose)
    db.query(models.EmailOTP).filter(
        models.EmailOTP.email == norm_email,
        models.EmailOTP.purpose == purpose,
        models.EmailOTP.used == 0,
    ).update({"used": 1})

    otp_code = generate_otp_code()
    otp_hash = hash_otp(norm_email, purpose, otp_code)
    expires_at = (now + timedelta(minutes=OTP_EXPIRE_MINUTES)).isoformat()

    otp_row = models.EmailOTP(
        email=norm_email,
        purpose=purpose,
        otp_hash=otp_hash,
        attempts=0,
        used=0,
        expires_at=expires_at,
        created_at=now.isoformat(),
    )
    db.add(otp_row)
    db.flush()

    email_mode = os.getenv("EMAIL_MODE", "console").strip().lower()
    if email_mode == "brevo":
        subject, html_content, text_content = _build_email_content(otp_code, purpose, recipient_name)
        try:
            await _send_via_brevo(norm_email, subject, html_content, text_content)
        except HTTPException:
            db.rollback()
            raise
    else:
        _send_via_console(norm_email, purpose, otp_code)

    db.commit()


def verify_otp_code(db: Session, email: str, purpose: str, otp: str) -> None:
    """
    Constant-time HMAC verification with strict 10-min expiry and 5-attempt lockout.
    Raises HTTP 400 on failure. Marks OTP used=1 on verification or lockout.
    """
    norm_email = normalize_email(email)
    clean_otp = (otp or "").strip()

    otp_row = (
        db.query(models.EmailOTP)
        .filter(
            models.EmailOTP.email == norm_email,
            models.EmailOTP.purpose == purpose,
            models.EmailOTP.used == 0,
        )
        .order_by(models.EmailOTP.created_at.desc())
        .first()
    )

    if not otp_row:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired verification code."
        )

    now = datetime.now(timezone.utc)
    expires_dt = _parse_iso(otp_row.expires_at)

    if now > expires_dt:
        otp_row.used = 1
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification code has expired. Please request a new code."
        )

    if otp_row.attempts >= OTP_MAX_ATTEMPTS:
        otp_row.used = 1
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Maximum attempts exceeded. Please request a new verification code."
        )

    candidate_hash = hash_otp(norm_email, purpose, clean_otp)
    if not hmac.compare_digest(otp_row.otp_hash, candidate_hash):
        otp_row.attempts += 1
        if otp_row.attempts >= OTP_MAX_ATTEMPTS:
            otp_row.used = 1
        db.commit()
        if otp_row.used == 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Maximum verification attempts exceeded. Please request a new code."
            )
        remaining = OTP_MAX_ATTEMPTS - otp_row.attempts
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid verification code. {remaining} attempt(s) remaining."
        )

    # Valid code: mark single-use consumed
    otp_row.used = 1
    db.commit()
