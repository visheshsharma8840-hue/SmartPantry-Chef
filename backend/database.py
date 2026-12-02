import os
import shutil
import logging
from datetime import datetime, timezone
from sqlalchemy import create_engine, event, inspect
from sqlalchemy.orm import declarative_base, sessionmaker

logger = logging.getLogger("nutriforge.db")

DB_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(DB_DIR, "nutriforge.db")
SQLALCHEMY_DATABASE_URL = f"sqlite:///{DB_PATH}"

engine = create_engine(
    SQLALCHEMY_DATABASE_URL, connect_args={"check_same_thread": False}
)

@event.listens_for(engine, "connect")
def _set_sqlite_pragma(dbapi_connection, connection_record):
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def init_and_migrate_db():
    """
    Idempotent startup migration:
    If an older pre-auth SQLite DB exists without multi-user ownership tables/columns
    (e.g. missing `users`, `email_otps`, `refresh_tokens`, or `user_profiles.user_id`),
    archives the legacy dev DB cleanly and initializes the hardened multi-user schema.
    """
    global engine
    if os.path.exists(DB_PATH):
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
