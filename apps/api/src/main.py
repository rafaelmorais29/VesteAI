from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
import structlog

from src.core.config import settings
from src.db.session import init_db, close_db, engine
from src.api.v1.router import api_router


structlog.configure(
    processors=[
        structlog.processors.add_log_level,
        structlog.processors.TimeStamper(fmt="iso"),
        structlog.processors.JSONRenderer()
    ]
)
logger = structlog.get_logger()


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting VesteAI API", version=settings.APP_VERSION, environment=settings.ENVIRONMENT)
    await init_db()
    yield
    logger.info("Shutting down VesteAI API")
    await close_db()


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="VesteAI - Guarda-Roupa Inteligente com Provador Virtual 3D",
    docs_url="/docs" if settings.DEBUG else None,
    redoc_url="/redoc" if settings.DEBUG else None,
    openapi_url="/openapi.json" if settings.DEBUG else None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    details = [
        {"loc": error["loc"], "type": error["type"], "msg": error["msg"]}
        for error in exc.errors()
    ]
    logger.warning("Validation error", path=request.url.path, fields=[error["loc"] for error in details])
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Dados de entrada inválidos",
                "details": details,
            }
        },
    )


@app.exception_handler(SQLAlchemyError)
async def sqlalchemy_exception_handler(request: Request, exc: SQLAlchemyError):
    logger.error("Database error", path=request.url.path, error=type(exc).__name__)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "error": {
                "code": "DATABASE_ERROR",
                "message": "Erro interno do servidor",
            }
        },
    )


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    """Mesmo envelope dos demais erros da API (`{"error": {"code", "message"}}`)."""
    detail = exc.detail
    message = detail if isinstance(detail, str) else "Requisição inválida"
    content: dict = {"error": {"code": f"HTTP_{exc.status_code}", "message": message}}
    if not isinstance(detail, str):
        content["error"]["details"] = detail
    return JSONResponse(
        status_code=exc.status_code,
        content=content,
        headers=getattr(exc, "headers", None),
    )


@app.exception_handler(Exception)
async def general_exception_handler(request: Request, exc: Exception):
    logger.error("Unhandled exception", path=request.url.path, error=str(exc), exc_info=True)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "error": {
                "code": "INTERNAL_ERROR",
                "message": "Erro interno do servidor",
            }
        },
    )


@app.get("/health")
async def health_check():
    async with engine.connect() as connection:
        await connection.execute(text("SELECT 1"))
    return {
        "status": "healthy",
        "version": settings.APP_VERSION,
        "environment": settings.ENVIRONMENT,
    }


@app.get("/")
async def root():
    return {
        "name": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "description": "VesteAI - Guarda-Roupa Inteligente com Provador Virtual 3D",
        "docs": "/docs" if settings.DEBUG else "disabled",
    }


app.include_router(api_router, prefix=settings.API_V1_PREFIX)

# Fotos das peças: armazenadas em disco e servidas pelo próprio FastAPI.
# Em produção com Supabase Storage configurado, esta rota pode ser desligada.
_upload_dir = Path(settings.UPLOAD_DIR)
_upload_dir.mkdir(parents=True, exist_ok=True)


class PublicMedia(StaticFiles):
    def lookup_path(self, path: str):
        full_path, stat_result = super().lookup_path(path)
        if stat_result:
            parts = [part.casefold() for part in Path(full_path).parts]
            if ".originals" in parts or (len(parts) >= 3 and parts[-3] == "avatars" and parts[-1].startswith("face_")):
                return "", None
        return full_path, stat_result


app.mount(settings.MEDIA_URL, PublicMedia(directory=str(_upload_dir)), name="media")
