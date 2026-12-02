import os
import sys
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import httpx
import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

# Ensure backend directory is in path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from database import Base, get_db
import models
from main import app, reset_rate_limiter
from auth import ALGORITHM, get_jwt_secret
from otp_service import hash_otp

test_engine = create_engine(
    "sqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)


@pytest.fixture(autouse=True)
def isolated_auth_db():
    reset_rate_limiter()
    Base.metadata.create_all(bind=test_engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with patch.dict(os.environ, {"EMAIL_MODE": "console"}):
        yield
    Base.metadata.drop_all(bind=test_engine)
    app.dependency_overrides.pop(get_db, None)


client = TestClient(app)


def _register_and_capture_otp(name: str, email: str, password: str) -> tuple[dict, str]:
    captured = {}

    def capture_console(rec_email, purpose, otp):
        captured["otp"] = otp

    with patch("otp_service._send_via_console", side_effect=capture_console):
        r = client.post(
            "/api/auth/register",
            json={"name": name, "email": email, "password": password},
        )
    return r, captured.get("otp")


def _create_verified_user(name: str, email: str, password: str) -> dict:
    r_reg, otp = _register_and_capture_otp(name, email, password)
    assert r_reg.status_code == 201
    assert otp and len(otp) == 6
    r_ver = client.post("/api/auth/verify-email", json={"email": email, "otp": otp})
    assert r_ver.status_code == 200
    return r_ver.json()


# ==============================================================================
# TEST 1: Signup, Unverified Block & OTP Integrity
# ==============================================================================

def test_1_signup_unverified_block_and_otp_integrity():
    r_reg, raw_otp = _register_and_capture_otp("User A", "UserA@Example.com", "StrongPass1")
    assert r_reg.status_code in (200, 201)
    body = r_reg.json()

    assert body["requires_verification"] is True
    assert body["email"] == "usera@example.com"
    assert "access_token" not in body
    assert "refresh_token" not in body
    assert raw_otp not in r_reg.text, "Raw OTP must NEVER appear in HTTP response!"

    # Verify DB password_hash is salted bcrypt and otp_hash is HMAC-hashed
    db = TestingSessionLocal()
    try:
        user_row = db.query(models.User).filter(models.User.email == "usera@example.com").first()
        assert user_row is not None
        assert user_row.is_verified == 0
        assert user_row.password_hash != "StrongPass1"
        assert user_row.password_hash.startswith("$2")

        otp_row = db.query(models.EmailOTP).filter(models.EmailOTP.email == "usera@example.com").first()
        assert otp_row is not None
        assert otp_row.otp_hash != raw_otp
        assert len(otp_row.otp_hash) == 64
        assert otp_row.otp_hash == hash_otp("usera@example.com", "verify_email", raw_otp)
    finally:
        db.close()

    # Attempt login before verifying -> must return 403 EMAIL_NOT_VERIFIED
    r_login = client.post("/api/auth/login", json={"email": "usera@example.com", "password": "StrongPass1"})
    assert r_login.status_code == 403
    assert r_login.json()["code"] == "EMAIL_NOT_VERIFIED"

    # Verify email
    r_ver = client.post("/api/auth/verify-email", json={"email": "usera@example.com", "otp": raw_otp})
    assert r_ver.status_code == 200
    assert "access_token" in r_ver.json()

    # Re-registering verified email with uppercase variant -> 409 Conflict
    r_dup = client.post(
        "/api/auth/register",
        json={"name": "Dup", "email": "USERA@example.com", "password": "StrongPass1"},
    )
    assert r_dup.status_code == 409


# ==============================================================================
# TEST 2: Brevo REST API Integration & Resilience (Mocked httpx)
# ==============================================================================

def test_2_brevo_rest_api_integration_and_resilience():
    captured_calls = []

    async def mock_post_ok(url, headers=None, json=None):
        captured_calls.append({"url": url, "headers": headers, "json": json})
        return httpx.Response(201, json={"messageId": "<mock-msg-id>"})

    mock_client_ok = AsyncMock()
    mock_client_ok.__aenter__.return_value = mock_client_ok
    mock_client_ok.__aexit__.return_value = None
    mock_client_ok.post.side_effect = mock_post_ok

    secret_api_key = "xkeysib-super-secret-brevo-key-999"

    with patch.dict(
        os.environ,
        {
            "EMAIL_MODE": "brevo",
            "BREVO_API_KEY": secret_api_key,
            "BREVO_SENDER_EMAIL": "security@nutriforge.app",
            "BREVO_SENDER_NAME": "NutriForge Security",
        },
    ), patch("otp_service.httpx.AsyncClient", return_value=mock_client_ok):
        r = client.post(
            "/api/auth/register",
            json={"name": "Brevo User", "email": "brevo@example.com", "password": "Password99"},
        )
        assert r.status_code == 201
        assert len(captured_calls) == 1
        call = captured_calls[0]
        assert call["url"] == "https://api.brevo.com/v3/smtp/email"
        assert call["headers"]["api-key"] == secret_api_key
        assert call["headers"]["content-type"] == "application/json"
        assert call["headers"]["accept"] == "application/json"
        payload = call["json"]
        assert payload["sender"] == {"name": "NutriForge Security", "email": "security@nutriforge.app"}
        assert payload["to"] == [{"email": "brevo@example.com"}]
        assert "subject" in payload and len(payload["subject"]) > 0
        assert "htmlContent" in payload and len(payload["htmlContent"]) > 20
        assert "textContent" in payload and len(payload["textContent"]) > 20

    # Mock Brevo returning HTTP 401 and HTTP 500 -> clean 503, zero key leakage
    for fail_status in (401, 500):
        async def mock_post_fail(url, headers=None, json=None, _st=fail_status):
            return httpx.Response(_st, json={"message": f"Upstream error {_st}"})

        mock_client_fail = AsyncMock()
        mock_client_fail.__aenter__.return_value = mock_client_fail
        mock_client_fail.__aexit__.return_value = None
        mock_client_fail.post.side_effect = mock_post_fail

        email_i = f"fail{fail_status}@example.com"
        with patch.dict(
            os.environ,
            {
                "EMAIL_MODE": "brevo",
                "BREVO_API_KEY": secret_api_key,
                "BREVO_SENDER_EMAIL": "security@nutriforge.app",
            },
        ), patch("otp_service.httpx.AsyncClient", return_value=mock_client_fail):
            r_fail = client.post(
                "/api/auth/register",
                json={"name": "Fail User", "email": email_i, "password": "Password99"},
            )
            assert r_fail.status_code == 503
            assert secret_api_key not in r_fail.text


# ==============================================================================
# TEST 3: OTP Security: Lockout, Expiry, Single-Use & Cooldown
# ==============================================================================

def test_3_otp_lockout_expiry_single_use_and_cooldown():
    # A. Lockout after 5 failed attempts
    r_reg, correct_otp = _register_and_capture_otp("Lock User", "lock@example.com", "Pass1234")
    assert r_reg.status_code == 201

    wrong_otp = "000000" if correct_otp != "000000" else "999999"
    for _ in range(5):
        r_bad = client.post(
            "/api/auth/verify-email",
            json={"email": "lock@example.com", "otp": wrong_otp},
            headers={"X-Forwarded-For": "10.0.0.1"},
        )
        assert r_bad.status_code == 400

    # Verify DB marks OTP used=1 on 5th failed attempt
    db_chk = TestingSessionLocal()
    try:
        locked_row = db_chk.query(models.EmailOTP).filter(models.EmailOTP.email == "lock@example.com").first()
        assert locked_row.attempts == 5
        assert locked_row.used == 1
    finally:
        db_chk.close()

    # 6th attempt (even from a new IP bypassing IP rate limit) using ACTUALLY CORRECT OTP STILL fails
    r_locked = client.post(
        "/api/auth/verify-email",
        json={"email": "lock@example.com", "otp": correct_otp},
        headers={"X-Forwarded-For": "10.0.0.2"},
    )
    assert r_locked.status_code == 400

    # B. Cooldown within 60 seconds -> 429
    r_cooldown = client.post(
        "/api/auth/resend-otp",
        json={"email": "lock@example.com", "purpose": "verify_email"},
    )
    assert r_cooldown.status_code == 429
    assert "Retry-After" in r_cooldown.headers

    # C. After cooldown expires -> new OTP issued & previous unused OTP superseded
    reset_rate_limiter()
    db = TestingSessionLocal()
    try:
        r_ex, otp_first = _register_and_capture_otp("Super User", "super@example.com", "Pass1234")
        assert r_ex.status_code == 201

        otp_row = (
            db.query(models.EmailOTP)
            .filter(models.EmailOTP.email == "super@example.com")
            .order_by(models.EmailOTP.created_at.desc())
            .first()
        )
        otp_row.created_at = (datetime.now(timezone.utc) - timedelta(seconds=65)).isoformat()
        db.commit()
    finally:
        db.close()

    captured_second = {}
    with patch("otp_service._send_via_console", side_effect=lambda e, p, o: captured_second.update({"otp": o})):
        r_resend = client.post(
            "/api/auth/resend-otp",
            json={"email": "super@example.com", "purpose": "verify_email"},
        )
    assert r_resend.status_code == 200
    otp_second = captured_second["otp"]

    # First OTP must fail because it was superseded
    r_old = client.post("/api/auth/verify-email", json={"email": "super@example.com", "otp": otp_first})
    assert r_old.status_code == 400

    # Second OTP works, and reusing it fails (single-use)
    r_ok = client.post("/api/auth/verify-email", json={"email": "super@example.com", "otp": otp_second})
    assert r_ok.status_code == 200
    assert "access_token" in r_ok.json()

    r_reuse = client.post("/api/auth/verify-email", json={"email": "super@example.com", "otp": otp_second})
    assert r_reuse.status_code == 400

    # D. Expired OTP rejection
    r_exp_reg, otp_exp = _register_and_capture_otp("Exp User", "expired@example.com", "Pass1234")
    assert r_exp_reg.status_code == 201
    db = TestingSessionLocal()
    try:
        row = db.query(models.EmailOTP).filter(models.EmailOTP.email == "expired@example.com").first()
        row.expires_at = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
        db.commit()
    finally:
        db.close()

    r_exp_try = client.post("/api/auth/verify-email", json={"email": "expired@example.com", "otp": otp_exp})
    assert r_exp_try.status_code == 400


# ==============================================================================
# TEST 4: Forgot & Reset Password + Full Session Revocation
# ==============================================================================

def test_4_forgot_reset_password_and_full_session_revocation():
    tokens = _create_verified_user("Reset User", "resetuser@example.com", "OldPass123")
    r1 = tokens["refresh_token"]

    reset_otp_box = {}
    with patch("otp_service._send_via_console", side_effect=lambda e, p, o: reset_otp_box.update({"otp": o})):
        r_forgot = client.post("/api/auth/forgot-password", json={"email": "resetuser@example.com"})
    assert r_forgot.status_code == 200
    reset_otp = reset_otp_box["otp"]

    # Non-existent email also returns generic 200 (anti-enumeration)
    r_nonexistent = client.post("/api/auth/forgot-password", json={"email": "nobody123@example.com"})
    assert r_nonexistent.status_code == 200

    # Complete reset-password
    r_reset = client.post(
        "/api/auth/reset-password",
        json={"email": "resetuser@example.com", "otp": reset_otp, "new_password": "NewStrongPass99"},
    )
    assert r_reset.status_code == 200

    # Old password fails (401)
    r_old_pw = client.post("/api/auth/login", json={"email": "resetuser@example.com", "password": "OldPass123"})
    assert r_old_pw.status_code == 401

    # New password succeeds (200)
    r_new_pw = client.post("/api/auth/login", json={"email": "resetuser@example.com", "password": "NewStrongPass99"})
    assert r_new_pw.status_code == 200

    # Prior refresh token R1 MUST be revoked (401)
    r_ref = client.post("/api/auth/refresh", json={"refresh_token": r1})
    assert r_ref.status_code == 401


# ==============================================================================
# TEST 5: JWT Enforcement & Invalid Token Rejection
# ==============================================================================

def test_5_jwt_enforcement_and_invalid_token_rejection():
    tokens = _create_verified_user("JWT User", "jwtuser@example.com", "Pass1234")
    user_id = tokens["user"]["id"]
    refresh_token = tokens["refresh_token"]

    # Build expired JWT
    expired_payload = {
        "sub": user_id,
        "type": "access",
        "iat": int((datetime.now(timezone.utc) - timedelta(hours=2)).timestamp()),
        "exp": int((datetime.now(timezone.utc) - timedelta(hours=1)).timestamp()),
        "jti": "expired-jti",
    }
    expired_jwt = jwt.encode(expired_payload, get_jwt_secret(), algorithm=ALGORITHM)
    tampered_jwt = tokens["access_token"][:-5] + "AAAAA"

    protected_calls = [
        ("GET", "/api/auth/me", None),
        ("GET", "/api/pantry", None),
        ("GET", "/api/checkin", None),
        ("PUT", "/api/prices/override/onion", {"custom_price": 5.0}),
        ("POST", "/api/plan/generate", {"profile": {}, "pantry": {}}),
    ]

    bad_header_sets = [
        {},
        {"Authorization": f"Bearer {tampered_jwt}"},
        {"Authorization": f"Bearer {expired_jwt}"},
        {"Authorization": f"Bearer {refresh_token}"},  # Refresh token rejected on Bearer routes
    ]

    for hdr in bad_header_sets:
        for method, url, payload in protected_calls:
            if method == "GET":
                r = client.get(url, headers=hdr)
            elif method == "PUT":
                r = client.put(url, json=payload, headers=hdr)
            else:
                r = client.post(url, json=payload, headers=hdr)
            assert r.status_code == 401, f"Expected 401 for {method} {url} with headers={hdr}, got {r.status_code}"

    # Anti-enumeration on login: wrong password vs nonexistent email must match identically
    r_wrong_pw = client.post("/api/auth/login", json={"email": "jwtuser@example.com", "password": "WrongPassword99"})
    r_no_user = client.post("/api/auth/login", json={"email": "doesnotexist999@example.com", "password": "WrongPassword99"})
    assert r_wrong_pw.status_code == 401
    assert r_no_user.status_code == 401
    assert r_wrong_pw.json()["detail"] == r_no_user.json()["detail"] == "Invalid email or password"


# ==============================================================================
# TEST 6: Strict Cross-Account Isolation & IDOR Attacks (CRITICAL)
# ==============================================================================

def test_6_strict_cross_account_isolation_and_idor_prevention():
    auth_a = _create_verified_user("User Alpha", "alpha@example.com", "AlphaPass1")
    auth_b = _create_verified_user("User Beta", "beta@example.com", "BetaPass1")

    user_a_id = auth_a["user"]["id"]
    hdr_a = {"Authorization": f"Bearer {auth_a['access_token']}"}
    hdr_b = {"Authorization": f"Bearer {auth_b['access_token']}"}

    # As User A: save profile, save pantry, set custom Egg price (9.50), log weight 74.3 kg
    r_prof = client.post(
        "/api/profile",
        json={
            "age": 29,
            "sex": "male",
            "height_cm": 182.0,
            "weight_kg": 74.3,
            "activity_level": "active",
            "goal": "cut",
            "target_weight_kg": 70.0,
            "diet_type": "eggetarian",
            "body_comp_mode": "quick",
            "workout_environment": "with_gym",
            "experience_level": "intermediate",
            "days_per_week": 5,
            "extra_budget_inr": 300.0,
        },
        headers=hdr_a,
    )
    assert r_prof.status_code == 200

    r_pan = client.post(
        "/api/pantry",
        json={"items": [{"food_id": "eggs", "quantity": 24, "unit": "piece"}]},
        headers=hdr_a,
    )
    assert r_pan.status_code == 200

    r_price = client.put("/api/prices/override/eggs", json={"custom_price": 9.50}, headers=hdr_a)
    assert r_price.status_code == 200
    assert r_price.json()["custom_price"] == 9.50

    r_chk = client.post(
        "/api/checkin",
        json={"weight_kg": 74.3, "notes": "User A private log"},
        headers=hdr_a,
    )
    assert r_chk.status_code == 200
    user_a_checkin_id = r_chk.json()["logged"]["id"]

    # As User B: attempt to view profile, pantry, price status, weight check-ins -> ZERO User A data
    r_b_prof = client.get("/api/profile", headers=hdr_b)
    assert r_b_prof.status_code == 200
    assert r_b_prof.json()["weight_kg"] != 74.3
    assert r_b_prof.json()["age"] != 29

    r_b_pan = client.get("/api/pantry", headers=hdr_b)
    assert r_b_pan.status_code == 200
    assert r_b_pan.json()["pantry"] == {}

    r_b_price = client.get("/api/prices/status", headers=hdr_b)
    assert r_b_price.status_code == 200
    assert r_b_price.json()["overrides_count"] == 0
    assert r_b_price.json()["effective_prices"]["eggs"]["source"] != "custom"
    assert r_b_price.json()["effective_prices"]["eggs"]["price"] != 9.50

    r_b_chk = client.get("/api/checkin", headers=hdr_b)
    assert r_b_chk.status_code == 200
    assert r_b_chk.json() == []

    # IDOR Attack 1: User B tries to DELETE User A's checkin ID -> must return 404
    r_idor_del = client.delete(f"/api/checkin/{user_a_checkin_id}", headers=hdr_b)
    assert r_idor_del.status_code == 404

    # Verify User A's check-in 74.3 kg is completely intact
    r_a_verify = client.get("/api/checkin", headers=hdr_a)
    assert len(r_a_verify.json()) == 1
    assert r_a_verify.json()[0]["weight_kg"] == 74.3

    # IDOR Attack 2: User B injects user_id=UserA.id in query params & JSON body -> backend ignores completely
    r_inj_query = client.get(f"/api/checkin?user_id={user_a_id}", headers=hdr_b)
    assert r_inj_query.status_code == 200
    assert r_inj_query.json() == []

    r_inj_price = client.get(f"/api/prices/status?user_id={user_a_id}", headers=hdr_b)
    assert r_inj_price.status_code == 200
    assert r_inj_price.json()["effective_prices"]["eggs"]["source"] != "custom"

    r_inj_post = client.post(
        "/api/checkin",
        json={"weight_kg": 61.5, "notes": "User B spoof try", "user_id": user_a_id},
        headers=hdr_b,
    )
    assert r_inj_post.status_code == 200
    # Verify User A still only has 1 check-in (74.3)
    assert len(client.get("/api/checkin", headers=hdr_a).json()) == 1


# ==============================================================================
# TEST 7: Refresh Token Rotation, Logout Revocation & Rate Limiting
# ==============================================================================

def test_7_refresh_rotation_logout_revocation_and_rate_limiting():
    auth = _create_verified_user("Rotate User", "rotate@example.com", "RotatePass1")
    rt_1 = auth["refresh_token"]

    # 1. Refresh rotates token pair
    r_ref = client.post("/api/auth/refresh", json={"refresh_token": rt_1})
    assert r_ref.status_code == 200
    rt_2 = r_ref.json()["refresh_token"]
    assert rt_2 != rt_1

    # Reusing rotated rt_1 must fail with 401
    r_reuse = client.post("/api/auth/refresh", json={"refresh_token": rt_1})
    assert r_reuse.status_code == 401

    # 2. Logout revokes rt_2
    r_out = client.post("/api/auth/logout", json={"refresh_token": rt_2})
    assert r_out.status_code == 200
    r_after_logout = client.post("/api/auth/refresh", json={"refresh_token": rt_2})
    assert r_after_logout.status_code == 401

    # 3. Rate limiting on /api/auth/login (max 10 req / 1 min)
    reset_rate_limiter()
    for _ in range(10):
        r_try = client.post("/api/auth/login", json={"email": "rotate@example.com", "password": "WrongPassword9"})
        assert r_try.status_code == 401

    r_limited = client.post("/api/auth/login", json={"email": "rotate@example.com", "password": "WrongPassword9"})
    assert r_limited.status_code == 429
    assert "Retry-After" in r_limited.headers


# ==============================================================================
# TEST 8: Password-Only Subsequent Logins (No Repeated OTP), Token Version,
#         Logout-All, Cookie Refresh & Security Headers
# ==============================================================================

def test_8_no_repeated_otp_jwt_token_version_cookie_and_headers():
    # 1. Sign up & verify OTP ONCE
    tokens = _create_verified_user("NoOtp User", "nootp@example.com", "SecurePass12")
    access_1 = tokens["access_token"]
    rt_1 = tokens["refresh_token"]

    # 2. Subsequent logins require ONLY password + issue fresh JWT tokens (NO OTP!)
    with patch("otp_service._send_via_console", side_effect=AssertionError("OTP must NOT be sent on verified login")):
        r_login = client.post(
            "/api/auth/login",
            json={"email": "nootp@example.com", "password": "SecurePass12", "remember_me": True},
        )
    assert r_login.status_code == 200
    login_data = r_login.json()
    assert "access_token" in login_data
    assert "refresh_token" in login_data
    assert login_data["remember_me"] is True
    assert "nf_refresh_token" in r_login.cookies
    assert r_login.headers.get("X-Content-Type-Options") == "nosniff"
    assert r_login.headers.get("X-Frame-Options") == "DENY"
    assert r_login.headers.get("Cache-Control") == "no-store"

    # 3. Active sessions endpoint works with access JWT
    hdr_1 = {"Authorization": f"Bearer {access_1}"}
    r_sess = client.get("/api/auth/sessions", headers=hdr_1)
    assert r_sess.status_code == 200
    assert r_sess.json()["active_sessions"] >= 2
    assert r_sess.json()["email_verified"] is True

    # 4. Logout-All bumps token_version -> immediately invalidates BOTH refresh tokens AND existing access JWT!
    r_out_all = client.post("/api/auth/logout-all", headers=hdr_1)
    assert r_out_all.status_code == 200

    # Prior access_1 must now be rejected immediately with 401
    r_stale_access = client.get("/api/auth/me", headers=hdr_1)
    assert r_stale_access.status_code == 401

    # Prior refresh tokens must also be rejected
    r_stale_rt = client.post("/api/auth/refresh", json={"refresh_token": rt_1})
    assert r_stale_rt.status_code == 401

    # 5. Refresh token reuse detection revokes active session chain
    reset_rate_limiter()
    r_new_login = client.post(
        "/api/auth/login",
        json={"email": "nootp@example.com", "password": "SecurePass12"},
    )
    assert r_new_login.status_code == 200
    fresh_rt = r_new_login.json()["refresh_token"]
    r_rot = client.post("/api/auth/refresh", json={"refresh_token": fresh_rt})
    assert r_rot.status_code == 200
    active_rt_2 = r_rot.json()["refresh_token"]
    active_access_2 = r_rot.json()["access_token"]

    # Replay rotated fresh_rt -> 401 AND kills active_rt_2 + active_access_2!
    r_replay = client.post("/api/auth/refresh", json={"refresh_token": fresh_rt})
    assert r_replay.status_code == 401
    assert client.post("/api/auth/refresh", json={"refresh_token": active_rt_2}).status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {active_access_2}"}).status_code == 401
