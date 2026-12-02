import os
import shutil
import logging
from datetime import datetime, timezone
from dotenv import load_dotenv
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker

logger = logging.getLogger("nutriforge.db")

DB_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(DB_DIR, ".env"))
DB_PATH = os.path.join(DB_DIR, "nutriforge.db")


def _resolve_database_url() -> str:
    env_url = os.getenv("DATABASE_URL", "").strip()
    if env_url:
        # Normalize legacy schemes to SQLAlchemy + psycopg v3 dialect cleanly
        if env_url.startswith("postgres://"):
            env_url = "postgresql+psycopg://" + env_url[len("postgres://"):]
        elif env_url.startswith("postgresql://"):
            env_url = "postgresql+psycopg://" + env_url[len("postgresql://"):]
        return env_url
    return f"sqlite:///{DB_PATH}"


SQLALCHEMY_DATABASE_URL = _resolve_database_url()
IS_SQLITE = SQLALCHEMY_DATABASE_URL.startswith("sqlite")

engine_kwargs = {"pool_pre_ping": True}
if IS_SQLITE:
    engine_kwargs["connect_args"] = {"check_same_thread": False}
else:
    # Recycle pooled Postgres SSL connections before cloud idle timeouts
    engine_kwargs["pool_recycle"] = 300

engine = create_engine(SQLALCHEMY_DATABASE_URL, **engine_kwargs)

if IS_SQLITE:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_storage_diagnostics() -> dict:
    is_render = bool(os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID"))
    return {
        "database": "sqlite" if IS_SQLITE else "postgresql",
        "persistent_storage": not IS_SQLITE,
        "ephemeral_warning": bool(IS_SQLITE and is_render),
    }


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _add_missing_columns_safely() -> None:
    """Non-destructive additive schema upgrades so verified user accounts never get wiped."""
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())

    with engine.begin() as conn:
        if "users" in existing_tables:
            user_cols = {c["name"] for c in inspector.get_columns("users")}
            if "token_version" not in user_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1"))
        if "refresh_tokens" in existing_tables:
            rt_cols = {c["name"] for c in inspector.get_columns("refresh_tokens")}
            if "remember_me" not in rt_cols:
                conn.execute(text("ALTER TABLE refresh_tokens ADD COLUMN remember_me INTEGER NOT NULL DEFAULT 1"))


def init_and_migrate_db():
    """
    Idempotent startup migration:
    - For legacy pre-auth SQLite DBs missing multi-user ownership tables/columns,
      archives once cleanly.
    - For current multi-user DBs (SQLite or PostgreSQL), runs additive ALTER TABLE
      upgrades without disturbing existing verified accounts or JWT sessions.
    """
    global engine
    if IS_SQLITE and os.path.exists(DB_PATH):
        inspector = inspect(engine)
        existing_tables = set(inspector.get_table_names())
        needs_archive = False

        if existing_tables:
            required_tables = {"users", "email_otps", "refresh_tokens"}
            if not required_tables.issubset(existing_tables):
                needs_archive = True
            elif "user_profiles" in existing_tables:
                cols = {c["name"] for c in inspector.get_columns("user_profiles")}
                if "user_id" not in cols:
                    needs_archive = True
            elif "pantry_items" in existing_tables:
                cols = {c["name"]: str(c["type"]).upper() for c in inspector.get_columns("pantry_items")}
                if "user_id" not in cols or "INT" in cols.get("user_id", ""):
                    needs_archive = True

        if needs_archive:
            engine.dispose()
            ts = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
            backup_path = f"{DB_PATH}.pre_auth_{ts}.bak"
            shutil.move(DB_PATH, backup_path)
            logger.warning(
                "Pre-auth SQLite database archived to %s; initializing isolated multi-user schema.",
                backup_path
            )

    Base.metadata.create_all(bind=engine)
    _add_missing_columns_safely()
