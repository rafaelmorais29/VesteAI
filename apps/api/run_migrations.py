#!/usr/bin/env python
"""Run migrations directly with Python"""
import asyncio
import sys
from pathlib import Path

# Add src to path
BASE_DIR = Path(__file__).resolve().parent
SRC_DIR = BASE_DIR / "src"
sys.path.insert(0, str(SRC_DIR))

# Load environment
from dotenv import load_dotenv
load_dotenv(BASE_DIR.parent / ".env.local")

from sqlalchemy.ext.asyncio import create_async_engine
from src.db.session import Base
from src.models import *  # noqa
from src.core.config import settings

# Convert database URL for async drivers
database_url = settings.DATABASE_URL
if database_url.startswith("postgresql+asyncpg://"):
    database_url = database_url.replace("postgresql+asyncpg://", "postgresql+psycopg://", 1)
elif database_url.startswith("postgresql://"):
    database_url = database_url.replace("postgresql://", "postgresql+psycopg://", 1)
elif database_url.startswith("sqlite://"):
    database_url = database_url.replace("sqlite://", "sqlite+aiosqlite://", 1)

engine = create_async_engine(
    database_url,
    echo=settings.DEBUG,
    connect_args={"check_same_thread": False} if "sqlite" in database_url else {},
)

async def run_migrations():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await engine.dispose()
    print("Migrations completed successfully!")

if __name__ == "__main__":
    asyncio.run(run_migrations())