from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool
from sqlalchemy import cast, func, inspect, select, text
from sqlalchemy.dialects.postgresql import JSONB

from src.core.config import settings


class Base(DeclarativeBase):
    pass


# Convert database URL for async drivers
database_url = settings.DATABASE_URL

if database_url.startswith("postgresql+asyncpg://"):
    # Convert to psycopg3 async driver
    database_url = database_url.replace("postgresql+asyncpg://", "postgresql+psycopg://", 1)
elif database_url.startswith("postgresql://"):
    # Add psycopg driver
    database_url = database_url.replace("postgresql://", "postgresql+psycopg://", 1)
elif database_url.startswith("sqlite://"):
    # Convert to aiosqlite async driver
    database_url = database_url.replace("sqlite://", "sqlite+aiosqlite://", 1)

engine = create_async_engine(
    database_url,
    echo=settings.DEBUG,
    poolclass=NullPool if settings.ENVIRONMENT == "test" else None,
    pool_pre_ping=True,
    connect_args={"check_same_thread": False} if "sqlite" in database_url else {},
)

async_session_maker = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def get_db() -> AsyncSession:
    async with async_session_maker() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


async def init_db() -> None:
    async with engine.begin() as conn:
        # SQLite local não roda Alembic (create_all não altera tabelas já
        # criadas). Colunas aditivas novas são aplicadas aqui de forma idem-
        # potente. Em PostgreSQL (create_all ignora tabelas existentes) a
        # migração Alembic 004 é a fonte da verdade.
        if conn.dialect.name == "sqlite":
            await conn.run_sync(Base.metadata.create_all)
            await _apply_additive_columns(conn)
        else:
            await conn.execute(text("SELECT 1"))


def list_contains(column, values: list[str], dialect: str):
    if dialect == "postgresql":
        return (cast(column, JSONB).contains(values),)
    members = func.json_each(column).table_valued("value")
    return tuple(select(1).select_from(members).where(members.c.value == value).exists() for value in values)


async def _apply_additive_columns(conn) -> None:
    """ALTER TABLE aditivo e seguro para tabelas já existentes."""
    additions = [
        ("avatar_profiles", "face_photo_url", "VARCHAR(500)"),
        ("avatar_profiles", "face_texture_url", "VARCHAR(500)"),
        ("avatar_profiles", "face_metrics", "JSON"),
        ("avatar_profiles", "appearance", "JSON"),
        ("avatar_profiles", "body_shape", "VARCHAR(12) NOT NULL DEFAULT 'neutral'"),
        ("avatar_profiles", "calf_cm", "FLOAT"),
        ("avatar_profiles", "leg_proportion", "FLOAT"),
        ("profiles", "location_source", "VARCHAR(10)"),
        ("profiles", "geolocation_enabled", "BOOLEAN NOT NULL DEFAULT FALSE"),
        ("profiles", "learn_from_feedback", "BOOLEAN NOT NULL DEFAULT TRUE"),
        ("profiles", "weather_alerts", "BOOLEAN NOT NULL DEFAULT TRUE"),
        ("users", "session_version", "INTEGER NOT NULL DEFAULT 0"),
        ("users", "recovery_requested_at", "DATETIME"),
        ("garments", "custom_category", "VARCHAR(50)"),
        ("garments", "cut", "VARCHAR(50)"),
    ]
    existing = await conn.run_sync(lambda connection: {
        table: {column["name"] for column in inspect(connection).get_columns(table)}
        for table in {item[0] for item in additions}
    })
    for table, column, coltype in additions:
        if column not in existing[table]:
            await conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {coltype}"))


async def close_db() -> None:
    await engine.dispose()
