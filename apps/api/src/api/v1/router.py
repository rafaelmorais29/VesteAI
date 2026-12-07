from fastapi import APIRouter
from src.api.v1 import auth, users, garments, shelves, outfits, weather, ai, jobs
from src.services import fashion_ai, recovery_email

api_router = APIRouter()

@api_router.get("/capabilities")
async def capabilities():
    return {"photo_analysis": fashion_ai.configured(), "password_recovery": recovery_email.configured()}

api_router.include_router(auth.router, prefix="/auth", tags=["Authentication"])
api_router.include_router(users.router, prefix="/users", tags=["Users"])
api_router.include_router(garments.router, prefix="/garments", tags=["Garments"])
api_router.include_router(shelves.router, prefix="/shelves", tags=["Shelves"])
api_router.include_router(outfits.router, prefix="/outfits", tags=["Outfits"])
api_router.include_router(weather.router, prefix="/weather", tags=["Weather"])
api_router.include_router(ai.router, prefix="/ai", tags=["AI"])
api_router.include_router(jobs.router, prefix="/jobs", tags=["Jobs"])
