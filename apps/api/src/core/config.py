from pydantic_settings import BaseSettings
from pydantic import Field, model_validator
from typing import Literal, Optional
from functools import lru_cache
from pathlib import Path

# Raiz de apps/api — usada para resolver o diretório de uploads.
API_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    # Application
    APP_NAME: str = "VesteAI"
    APP_VERSION: str = "0.1.0"
    DEBUG: bool = False
    ENVIRONMENT: str = "development"
    
    # API
    API_V1_PREFIX: str = "/api/v1"
    HOST: str = "0.0.0.0"
    PORT: int = 8000
    
    # Security
    SECRET_KEY: str = Field(..., description="Secret key for JWT tokens")
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440

    PUBLIC_APP_URL: str = "http://localhost:3000"
    REQUIRE_VERIFIED_EMAIL: Optional[bool] = None
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = ""
    SMTP_SECURITY: Literal["starttls", "ssl", "none"] = "starttls"
    
    @property
    def email_verification_required(self) -> bool:
        return self.ENVIRONMENT == "production" or (
            self.REQUIRE_VERIFIED_EMAIL if self.REQUIRE_VERIFIED_EMAIL is not None
            else bool(self.SMTP_HOST and self.SMTP_FROM)
        )

    # Supabase
    SUPABASE_URL: Optional[str] = None
    SUPABASE_ANON_KEY: Optional[str] = None
    SUPABASE_SERVICE_ROLE_KEY: Optional[str] = None
    SUPABASE_JWT_SECRET: Optional[str] = None
    
    # Database
    DATABASE_URL: str = Field(..., description="PostgreSQL connection URL")
    
    # Redis / Celery
    REDIS_URL: str = "redis://localhost:6379/0"
    CELERY_BROKER_URL: str = "redis://localhost:6379/0"
    CELERY_RESULT_BACKEND: str = "redis://localhost:6379/1"
    
    # AI Providers
    OPENAI_API_KEY: Optional[str] = None
    OPENAI_MODEL: str = "gpt-4o"
    OPENAI_EMBEDDING_MODEL: str = "text-embedding-3-small"
    
    ANTHROPIC_API_KEY: Optional[str] = None
    ANTHROPIC_MODEL: str = "claude-3-5-sonnet-20241022"
    
    GOOGLE_AI_API_KEY: Optional[str] = None
    GOOGLE_AI_MODEL: str = "gemini-1.5-pro"
    
    DEFAULT_AI_PROVIDER: str = "openai"
    
    # 3D Reconstruction
    GARMENT_3D_PROVIDER: str = "mock"
    TRIPO3D_API_KEY: Optional[str] = None
    MESHCAPADE_API_KEY: Optional[str] = None
    MESHCAPADE_CLIENT_ID: Optional[str] = None
    
    # Virtual Try-On
    VIRTUAL_TRYON_PROVIDER: str = "mock"
    GOOGLE_VIRTUAL_TRYON_API_KEY: Optional[str] = None
    
    # Weather
    WEATHER_PROVIDER: str = "open-meteo"
    OPEN_METEO_BASE_URL: str = "https://api.open-meteo.com/v1"
    OPEN_METEO_API_KEY: Optional[str] = None
    OPEN_METEO_GEOCODE_BASE_URL: Optional[str] = None
    WEATHER_CACHE_TTL_SECONDS: int = 3600
    
    # File Upload
    MAX_FILE_SIZE_MB: int = 50
    MAX_IMAGE_DIMENSION: int = 4096
    ALLOWED_IMAGE_TYPES: str = "image/jpeg,image/png,image/webp,image/heic"
    ALLOWED_3D_TYPES: str = "model/gltf-binary,model/gltf+json"

    # Armazenamento local de imagens (sem Supabase configurado)
    UPLOAD_DIR: str = str(API_ROOT / "uploads")
    MEDIA_URL: str = "/media"
    
    # Storage
    STORAGE_BUCKET: str = "garments"
    STORAGE_ASSETS_BUCKET: str = "garment-assets"
    
    # Logging
    LOG_LEVEL: str = "info"
    SENTRY_DSN: Optional[str] = None
    
    # Development Flags
    ENABLE_MOCK_3D: bool = True
    ENABLE_MOCK_AI: bool = True
    ENABLE_MOCK_WEATHER: bool = False
    SKIP_AUTH_IN_DEV: bool = False
    
    # CORS
    CORS_ORIGINS: list[str] = ["http://localhost:3000", "http://localhost:3001"]

    @model_validator(mode="after")
    def validate_production_secret(self):
        if self.ENVIRONMENT == "production" and (
            len(self.SECRET_KEY) < 32 or self.SECRET_KEY == "replace-with-a-generated-secret"
        ):
            raise ValueError("Defina um SECRET_KEY próprio com pelo menos 32 caracteres.")
        return self
    
    class Config:
        env_file = [".env", ".env.local"]
        env_file_encoding = "utf-8"
        case_sensitive = True
        extra = "allow"


@lru_cache()
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
