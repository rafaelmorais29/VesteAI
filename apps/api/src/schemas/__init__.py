from datetime import datetime
from typing import Optional, List, Dict, Any, Literal
from pydantic import BaseModel, Field, EmailStr, HttpUrl, FieldSerializationInfo, field_serializer, field_validator
from src.core.config import settings
from uuid import UUID


class BaseSchema(BaseModel):
    class Config:
        from_attributes = True
        populate_by_name = True
        json_schema_extra = {
            "example": {}
        }


# Common
class PaginationParams(BaseModel):
    page: int = Field(1, ge=1)
    limit: int = Field(20, ge=1, le=100)


class PaginatedResponse(BaseSchema):
    data: List[Any]
    meta: Dict[str, Any]


class ErrorResponse(BaseSchema):
    error: Dict[str, Any]


class SuccessResponse(BaseSchema):
    data: Any
    meta: Optional[Dict[str, Any]] = None


# Auth
class Token(BaseSchema):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


class TokenData(BaseSchema):
    sub: str
    email: str
    exp: int
    iat: int
    type: str = "access"


class LoginRequest(BaseSchema):
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)


class VerificationPending(BaseSchema):
    verification_required: Literal[True] = True


class ConfirmEmailRequest(BaseSchema):
    token: str = Field(..., min_length=1, max_length=4096)
    password: str = Field(..., min_length=8, max_length=128)


class RegisterRequest(BaseSchema):
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)
    full_name: str = Field(..., min_length=1, max_length=100)
    accept_terms: bool = True


class ResetPasswordRequest(BaseSchema):
    email: EmailStr


class ConfirmPasswordResetRequest(BaseSchema):
    token: str = Field(..., min_length=20, max_length=4096)
    new_password: str = Field(..., min_length=8, max_length=128)


class UpdatePasswordRequest(BaseSchema):
    current_password: str = Field(..., min_length=8, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str = Field(..., min_length=8, max_length=128)
    
    @field_validator("confirm_password")
    @classmethod
    def passwords_match(cls, v, info):
        if "new_password" in info.data and v != info.data["new_password"]:
            raise ValueError("Passwords do not match")
        return v


# User
class UserResponse(BaseSchema):
    id: UUID
    email: EmailStr
    full_name: Optional[str]
    avatar_url: Optional[str]
    role: str
    email_verified: bool
    created_at: datetime
    updated_at: datetime
    last_sign_in_at: Optional[datetime]


class ProfileResponse(BaseSchema):
    id: UUID
    user_id: UUID
    display_name: str
    bio: Optional[str]
    birth_date: Optional[datetime]
    gender: Optional[str]
    height_cm: Optional[int]
    weight_kg: Optional[float]
    default_city: Optional[str]
    default_country: str
    latitude: Optional[float]
    longitude: Optional[float]
    location_source: Optional[Literal["gps", "manual"]]
    geolocation_enabled: bool
    learn_from_feedback: bool = True
    weather_alerts: bool = True
    timezone: str
    locale: str
    currency: str
    units: str
    marketing_opt_in: bool
    created_at: datetime
    updated_at: datetime


class ProfileCreate(BaseSchema):
    display_name: str = Field(..., min_length=1, max_length=50)
    bio: Optional[str] = Field(None, max_length=500)
    birth_date: Optional[datetime] = None
    gender: Optional[str] = None
    height_cm: Optional[int] = Field(None, ge=50, le=300)
    weight_kg: Optional[float] = Field(None, gt=0, le=500)
    default_city: Optional[str] = Field(None, max_length=100)
    default_country: str = "Brasil"
    latitude: Optional[float] = Field(None, ge=-90, le=90)
    longitude: Optional[float] = Field(None, ge=-180, le=180)
    location_source: Optional[Literal["gps", "manual"]] = None
    geolocation_enabled: bool = False
    timezone: str = "America/Sao_Paulo"
    locale: str = "pt-BR"
    currency: str = "BRL"
    units: Literal["metric", "imperial"] = "metric"
    marketing_opt_in: bool = False


class ProfileUpdate(BaseSchema):
    display_name: Optional[str] = Field(None, min_length=1, max_length=50)
    bio: Optional[str] = Field(None, max_length=500)
    birth_date: Optional[datetime] = None
    gender: Optional[str] = None
    height_cm: Optional[int] = Field(None, ge=50, le=300)
    weight_kg: Optional[float] = Field(None, gt=0, le=500)
    default_city: Optional[str] = Field(None, max_length=100)
    default_country: Optional[str] = Field(None, max_length=100)
    latitude: Optional[float] = Field(None, ge=-90, le=90)
    longitude: Optional[float] = Field(None, ge=-180, le=180)
    location_source: Optional[Literal["gps", "manual"]] = None
    geolocation_enabled: Optional[bool] = None
    learn_from_feedback: Optional[bool] = None
    weather_alerts: Optional[bool] = None
    timezone: Optional[str] = None
    locale: Optional[str] = None
    currency: Optional[str] = None
    units: Optional[Literal["metric", "imperial"]] = None
    marketing_opt_in: Optional[bool] = None


class AvatarAppearance(BaseSchema):
    hair: Literal["none", "short", "swept", "tied", "photo"] = "short"
    hair_color: str = Field("#29201B", pattern="^#[0-9A-Fa-f]{6}$")
    eye_color: str = Field("#503727", pattern="^#[0-9A-Fa-f]{6}$")


class AvatarProfileResponse(BaseSchema):
    id: UUID
    user_id: UUID
    name: str
    is_default: bool
    base_model_id: str
    body_shape: Literal["neutral", "masculine", "feminine"] = "neutral"
    body_type: str
    height_cm: int
    weight_kg: float
    shoulders_cm: Optional[float]
    chest_cm: Optional[float]
    waist_cm: Optional[float]
    hips_cm: Optional[float]
    arm_length_cm: Optional[float]
    leg_length_cm: Optional[float]
    bicep_cm: Optional[float]
    thigh_cm: Optional[float]
    calf_cm: Optional[float]
    leg_proportion: Optional[float]
    neck_cm: Optional[float]
    skin_tone: str
    appearance: Optional[AvatarAppearance] = None
    face_photo_url: Optional[str] = None
    face_texture_url: Optional[str] = None
    face_metrics: Optional[dict] = None
    created_at: datetime
    updated_at: datetime

    @field_serializer("face_photo_url", "face_texture_url")
    def private_face_url(self, value: Optional[str], info: FieldSerializationInfo) -> Optional[str]:
        if not value:
            return None
        kind = "original" if info.field_name == "face_photo_url" else "texture"
        url = f"{settings.API_V1_PREFIX}/users/me/avatars/{self.id}/face-assets/{kind}"
        revision = (self.face_metrics or {}).get("material_revision") if kind == "texture" else None
        return f"{url}?v={revision}" if revision else url


class AvatarProfileCreate(BaseSchema):
    name: str = Field("Avatar Principal", min_length=1, max_length=50)
    is_default: bool = True
    base_model_id: str = "default"
    body_shape: Literal["neutral", "masculine", "feminine"] = "neutral"
    body_type: Literal["slim", "average", "athletic", "curvy", "plus"] = "average"
    height_cm: int = Field(..., ge=100, le=250)
    weight_kg: float = Field(..., gt=20, le=200)
    shoulders_cm: Optional[float] = Field(None, gt=0, le=100)
    chest_cm: Optional[float] = Field(None, gt=0, le=200)
    waist_cm: Optional[float] = Field(None, gt=0, le=200)
    hips_cm: Optional[float] = Field(None, gt=0, le=200)
    arm_length_cm: Optional[float] = Field(None, gt=0, le=100)
    leg_length_cm: Optional[float] = Field(None, gt=0, le=120)
    bicep_cm: Optional[float] = Field(None, gt=0, le=60)
    thigh_cm: Optional[float] = Field(None, gt=0, le=100)
    calf_cm: Optional[float] = Field(None, gt=0, le=80)
    # % da altura ocupada pela perna (entrepernas → chão): tronco × pernas.
    leg_proportion: Optional[float] = Field(None, ge=40, le=65)
    neck_cm: Optional[float] = Field(None, gt=0, le=60)
    skin_tone: str = Field("#E8C5A0", pattern="^#[0-9A-Fa-f]{6}$")
    appearance: Optional[AvatarAppearance] = None


class AvatarProfileUpdate(BaseSchema):
    name: Optional[str] = Field(None, min_length=1, max_length=50)
    is_default: Optional[bool] = None
    base_model_id: Optional[str] = Field(None, max_length=100)
    body_shape: Literal["neutral", "masculine", "feminine"] = "neutral"
    body_type: Optional[Literal["slim", "average", "athletic", "curvy", "plus"]] = None
    height_cm: Optional[int] = Field(None, ge=100, le=250)
    weight_kg: Optional[float] = Field(None, gt=20, le=200)
    shoulders_cm: Optional[float] = Field(None, gt=0, le=100)
    chest_cm: Optional[float] = Field(None, gt=0, le=200)
    waist_cm: Optional[float] = Field(None, gt=0, le=200)
    hips_cm: Optional[float] = Field(None, gt=0, le=200)
    arm_length_cm: Optional[float] = Field(None, gt=0, le=100)
    leg_length_cm: Optional[float] = Field(None, gt=0, le=120)
    bicep_cm: Optional[float] = Field(None, gt=0, le=60)
    thigh_cm: Optional[float] = Field(None, gt=0, le=100)
    calf_cm: Optional[float] = Field(None, gt=0, le=80)
    # % da altura ocupada pela perna (entrepernas → chão): tronco × pernas.
    leg_proportion: Optional[float] = Field(None, ge=40, le=65)
    neck_cm: Optional[float] = Field(None, gt=0, le=60)
    skin_tone: Optional[str] = Field(None, pattern="^#[0-9A-Fa-f]{6}$")
    appearance: Optional[AvatarAppearance] = None


class StylePreferencesResponse(BaseSchema):
    id: UUID
    user_id: UUID
    preferred_styles: List[str]
    avoided_styles: List[str]
    favorite_colors: List[str]
    avoided_colors: List[str]
    comfort_priority: int
    formality_preference: int
    preferred_occasions: List[str]
    avoided_occasions: List[str]
    fit_preference: str
    layering_preference: str
    accessory_level: str
    shoe_preference: str
    created_at: datetime
    updated_at: datetime


class StylePreferencesCreate(BaseSchema):
    preferred_styles: List[str] = []
    avoided_styles: List[str] = []
    favorite_colors: List[str] = []
    avoided_colors: List[str] = []
    comfort_priority: int = Field(7, ge=1, le=10)
    formality_preference: int = Field(5, ge=1, le=10)
    preferred_occasions: List[str] = []
    avoided_occasions: List[str] = []
    fit_preference: Literal["slim", "regular", "loose", "oversized"] = "regular"
    layering_preference: Literal["minimal", "moderate", "heavy"] = "moderate"
    accessory_level: Literal["none", "minimal", "moderate", "statement"] = "moderate"
    shoe_preference: Literal["sneakers", "boots", "formal", "sandals", "mixed"] = "mixed"


class StylePreferencesUpdate(BaseSchema):
    preferred_styles: Optional[List[str]] = None
    avoided_styles: Optional[List[str]] = None
    favorite_colors: Optional[List[str]] = None
    avoided_colors: Optional[List[str]] = None
    comfort_priority: Optional[int] = Field(None, ge=1, le=10)
    formality_preference: Optional[int] = Field(None, ge=1, le=10)
    preferred_occasions: Optional[List[str]] = None
    avoided_occasions: Optional[List[str]] = None
    fit_preference: Optional[Literal["slim", "regular", "loose", "oversized"]] = None
    layering_preference: Optional[Literal["minimal", "moderate", "heavy"]] = None
    accessory_level: Optional[Literal["none", "minimal", "moderate", "statement"]] = None
    shoe_preference: Optional[Literal["sneakers", "boots", "formal", "sandals", "mixed"]] = None


# Garments
class GarmentImageResponse(BaseSchema):
    id: UUID
    garment_id: UUID
    url: str
    thumbnail_url: Optional[str]
    angle: str
    is_primary: bool
    width: Optional[int]
    height: Optional[int]
    file_size: Optional[int]
    mime_type: Optional[str]
    background_removed: bool
    processed_url: Optional[str]
    created_at: datetime


class GarmentAssetResponse(BaseSchema):
    id: UUID
    garment_id: UUID
    # Caminho relativo ao servidor de mídia (`/media/...`); o frontend resolve.
    url: str
    format: str
    version: int
    provider: str
    quality: str
    status: str
    file_size: Optional[int]
    triangles: Optional[int]
    textures: List[str]
    morph_targets: List[str]
    error_message: Optional[str]
    processing_started_at: Optional[datetime]
    processing_completed_at: Optional[datetime]
    created_at: datetime
    updated_at: datetime


class GarmentPhotoFit(BaseSchema):
    length_to_width: float = Field(..., ge=.65, le=2.4)
    waist_to_chest: float = Field(..., ge=.65, le=1.35)
    hem_to_chest: float = Field(..., ge=.65, le=1.45)
    sleeve_end: float = Field(..., ge=0, le=1)
    neckline: Literal["crew", "round", "v"]
    neck_depth: float = Field(..., ge=0, le=.29)
    left_sleeve_bands: Optional[str] = Field(None, pattern="^[0-9a-f]{384}$")
    right_sleeve_bands: Optional[str] = Field(None, pattern="^[0-9a-f]{384}$")
    left_sleeve_color: Optional[str] = Field(None, pattern="^#[0-9A-Fa-f]{6}$")
    right_sleeve_color: Optional[str] = Field(None, pattern="^#[0-9A-Fa-f]{6}$")


class GarmentMeasurements(BaseSchema):
    shoulder_width_cm: Optional[float] = Field(None, gt=0, le=100)
    chest_width_cm: Optional[float] = Field(None, gt=0, le=200)
    waist_width_cm: Optional[float] = Field(None, gt=0, le=200)
    hip_width_cm: Optional[float] = Field(None, gt=0, le=200)
    sleeve_length_cm: Optional[float] = Field(None, gt=0, le=100)
    sleeve_style: Optional[Literal["sleeveless", "short", "elbow", "long"]] = None
    photo_sleeve_style: Optional[Literal["short", "elbow", "long"]] = None
    photo_fit: Optional[GarmentPhotoFit] = None
    garment_length_cm: Optional[float] = Field(None, gt=0, le=150)
    neck_circumference_cm: Optional[float] = Field(None, gt=0, le=60)
    waistband_cm: Optional[float] = Field(None, gt=0, le=150)
    hip_circumference_cm: Optional[float] = Field(None, gt=0, le=200)
    thigh_circumference_cm: Optional[float] = Field(None, gt=0, le=100)
    knee_circumference_cm: Optional[float] = Field(None, gt=0, le=80)
    ankle_circumference_cm: Optional[float] = Field(None, gt=0, le=60)
    inseam_cm: Optional[float] = Field(None, gt=0, le=120)
    outseam_cm: Optional[float] = Field(None, gt=0, le=130)
    rise_cm: Optional[float] = Field(None, gt=0, le=50)
    bust_cm: Optional[float] = Field(None, gt=0, le=200)
    underbust_cm: Optional[float] = Field(None, gt=0, le=150)
    foot_length_cm: Optional[float] = Field(None, gt=0, le=40)
    foot_width_cm: Optional[float] = Field(None, gt=0, le=15)
    heel_height_cm: Optional[float] = Field(None, ge=0, le=20)
    platform_height_cm: Optional[float] = Field(None, ge=0, le=10)
    label_size: Optional[str] = Field(None, max_length=20)
    brand_size: Optional[str] = Field(None, max_length=50)
    country_of_origin: Optional[str] = Field(None, max_length=50)


class GarmentResponse(BaseSchema):
    id: UUID
    user_id: UUID
    name: str
    category: str
    subcategory: Optional[str]
    custom_category: Optional[str] = None
    cut: Optional[str] = None
    brand: Optional[str]
    primary_color: Optional[str]
    secondary_colors: List[str]
    pattern: Optional[str]
    material: Optional[str]
    material_composition: Dict[str, int]
    label_size: Optional[str]
    measurements: Optional[GarmentMeasurements]
    season: Optional[str]
    style: Optional[str]
    occasions: List[str]
    formality: int
    condition: str
    purchase_date: Optional[datetime]
    purchase_price: Optional[float]
    currency: str
    tags: List[str]
    notes: Optional[str]
    is_favorite: bool
    is_archived: bool
    wear_count: int
    last_worn_at: Optional[datetime]
    asset_status: str
    images: List[GarmentImageResponse] = []
    asset: Optional[GarmentAssetResponse] = None
    created_at: datetime
    updated_at: datetime


class GarmentCreate(BaseSchema):
    name: str = Field(..., min_length=1, max_length=100)
    category: Literal["tops", "bottoms", "dresses", "outerwear", "footwear", "accessories", "eyewear", "headwear", "bags", "jewelry", "other"]
    subcategory: Optional[str] = Field(None, max_length=50)
    custom_category: Optional[str] = Field(None, max_length=50)
    cut: Optional[str] = Field(None, max_length=50)
    brand: Optional[str] = Field(None, max_length=100)
    primary_color: Optional[str] = Field(None, max_length=50)
    secondary_colors: List[str] = []
    pattern: Optional[str] = Field(None, max_length=100)
    material: Optional[str] = Field(None, max_length=100)
    material_composition: Dict[str, int] = {}
    label_size: Optional[str] = Field(None, max_length=20)
    measurements: Optional[GarmentMeasurements] = None
    season: Optional[Literal["spring", "summer", "autumn", "winter", "all_season"]] = None
    style: Optional[str] = Field(None, max_length=30)
    occasions: List[str] = []
    formality: int = Field(5, ge=1, le=10)
    condition: Literal["new", "excellent", "good", "fair", "worn", "damaged"] = "good"
    purchase_date: Optional[datetime] = None
    purchase_price: Optional[float] = Field(None, ge=0)
    currency: str = "BRL"
    tags: List[str] = []
    notes: Optional[str] = Field(None, max_length=1000)


class GarmentUpdate(BaseSchema):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    category: Optional[Literal["tops", "bottoms", "dresses", "outerwear", "footwear", "accessories", "eyewear", "headwear", "bags", "jewelry", "other"]] = None
    subcategory: Optional[str] = Field(None, max_length=50)
    custom_category: Optional[str] = Field(None, max_length=50)
    cut: Optional[str] = Field(None, max_length=50)
    brand: Optional[str] = Field(None, max_length=100)
    primary_color: Optional[str] = Field(None, max_length=50)
    secondary_colors: Optional[List[str]] = None
    pattern: Optional[str] = Field(None, max_length=100)
    material: Optional[str] = Field(None, max_length=100)
    material_composition: Optional[Dict[str, int]] = None
    label_size: Optional[str] = Field(None, max_length=20)
    measurements: Optional[GarmentMeasurements] = None
    season: Optional[Literal["spring", "summer", "autumn", "winter", "all_season"]] = None
    style: Optional[str] = Field(None, max_length=30)
    occasions: Optional[List[str]] = None
    formality: Optional[int] = Field(None, ge=1, le=10)
    condition: Optional[Literal["new", "excellent", "good", "fair", "worn", "damaged"]] = None
    purchase_date: Optional[datetime] = None
    purchase_price: Optional[float] = Field(None, ge=0)
    currency: Optional[str] = None
    tags: Optional[List[str]] = None
    notes: Optional[str] = Field(None, max_length=1000)
    is_favorite: Optional[bool] = None
    is_archived: Optional[bool] = None


class GarmentFilters(BaseSchema):
    category: Optional[str] = None
    subcategory: Optional[str] = None
    custom_category: Optional[str] = None
    brand: Optional[str] = None
    primary_color: Optional[str] = None
    pattern: Optional[str] = None
    material: Optional[str] = None
    season: Optional[str] = None
    style: Optional[str] = None
    occasion: Optional[str] = None
    condition: Optional[str] = None
    label_size: Optional[str] = None
    is_favorite: Optional[bool] = None
    is_archived: Optional[bool] = None
    has_asset: Optional[bool] = None
    tags: Optional[List[str]] = None
    search: Optional[str] = None
    sort_by: Literal["createdAt", "name", "category", "wearCount", "lastWornAt"] = "createdAt"
    sort_order: Literal["asc", "desc"] = "desc"
    page: int = Field(1, ge=1)
    limit: int = Field(20, ge=1, le=100)


# Shelves
class ShelfResponse(BaseSchema):
    id: UUID
    user_id: UUID
    name: str
    description: Optional[str]
    icon: Optional[str]
    cover_image_url: Optional[HttpUrl]
    color: str
    is_system: bool
    sort_order: int
    garment_count: int
    created_at: datetime
    updated_at: datetime


class ShelfCreate(BaseSchema):
    name: str = Field(..., min_length=1, max_length=50)
    description: Optional[str] = Field(None, max_length=500)
    icon: Optional[str] = Field(None, max_length=50)
    cover_image_url: Optional[HttpUrl] = None
    color: str = Field("#6b21a8", pattern="^#[0-9A-Fa-f]{6}$")


class ShelfUpdate(BaseSchema):
    name: Optional[str] = Field(None, min_length=1, max_length=50)
    description: Optional[str] = Field(None, max_length=500)
    icon: Optional[str] = Field(None, max_length=50)
    cover_image_url: Optional[HttpUrl] = None
    color: Optional[str] = Field(None, pattern="^#[0-9A-Fa-f]{6}$")
    sort_order: Optional[int] = None


class ShelfItemResponse(BaseSchema):
    id: UUID
    shelf_id: UUID
    garment_id: UUID
    sort_order: int
    added_at: datetime


class AddToShelfRequest(BaseSchema):
    garment_ids: List[UUID] = Field(..., min_length=1)


class ReorderShelfItemsRequest(BaseSchema):
    items: List[Dict[str, Any]] = Field(..., min_length=1)


# Outfits
class OutfitItemResponse(BaseSchema):
    id: UUID
    outfit_id: UUID
    garment_id: UUID
    layer: str
    sort_order: int
    position: Optional[Dict[str, Any]]
    is_visible: bool
    created_at: datetime


class OutfitItemCreate(BaseSchema):
    garment_id: UUID
    layer: Literal["base", "top", "bottom", "dress", "outerwear", "footwear", "accessory_body", "accessory_head", "eyewear", "bag"]
    sort_order: int = 0
    position: Optional[Dict[str, Any]] = None
    is_visible: bool = True


class OutfitItemUpdate(BaseSchema):
    id: UUID
    layer: Optional[str] = None
    sort_order: Optional[int] = None
    position: Optional[Dict[str, Any]] = None
    is_visible: Optional[bool] = None


class OutfitResponse(BaseSchema):
    id: UUID
    user_id: UUID
    avatar_id: Optional[UUID]
    name: str
    description: Optional[str]
    occasion: Optional[str]
    tags: List[str]
    preview_image_url: Optional[HttpUrl]
    thumbnail_url: Optional[HttpUrl]
    is_favorite: bool
    is_archived: bool
    wear_count: int
    last_worn_at: Optional[datetime]
    rating: Optional[int]
    notes: Optional[str]
    items: List[OutfitItemResponse] = []
    created_at: datetime
    updated_at: datetime


class OutfitCreate(BaseSchema):
    name: str = Field(..., min_length=1, max_length=100)
    description: Optional[str] = Field(None, max_length=500)
    avatar_id: Optional[UUID] = None
    occasion: Optional[str] = Field(None, max_length=100)
    tags: List[str] = []
    notes: Optional[str] = Field(None, max_length=1000)
    is_favorite: bool = False
    items: List[OutfitItemCreate] = []


class OutfitUpdate(BaseSchema):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    description: Optional[str] = Field(None, max_length=500)
    avatar_id: Optional[UUID] = None
    occasion: Optional[str] = Field(None, max_length=100)
    tags: Optional[List[str]] = None
    notes: Optional[str] = Field(None, max_length=1000)
    is_favorite: Optional[bool] = None
    is_archived: Optional[bool] = None
    rating: Optional[int] = Field(None, ge=1, le=5)


class OutfitFilters(BaseSchema):
    occasion: Optional[str] = None
    is_favorite: Optional[bool] = None
    is_archived: Optional[bool] = None
    tags: Optional[List[str]] = None
    search: Optional[str] = None
    sort_by: Literal["createdAt", "name", "wearCount", "lastWornAt", "rating"] = "createdAt"
    sort_order: Literal["asc", "desc"] = "desc"
    page: int = Field(1, ge=1)
    limit: int = Field(20, ge=1, le=100)


# Weather
class WeatherDataResponse(BaseSchema):
    location: Dict[str, Any]
    current: Dict[str, Any]
    hourly: List[Dict[str, Any]]
    daily: List[Dict[str, Any]]
    fetched_at: datetime
    source: str
    expires_at: datetime
    stale: bool = False


class WeatherRequest(BaseSchema):
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)
    city: Optional[str] = Field(None, max_length=100)
    country: Optional[str] = Field(None, max_length=100)
    use_cache: bool = True


class WeatherResponse(BaseSchema):
    data: WeatherDataResponse
    from_cache: bool


# Geocoding (Tarefa 3)
class GeocodeResult(BaseSchema):
    name: str
    admin1: Optional[str] = None
    country: Optional[str] = None
    country_code: Optional[str] = None
    latitude: float
    longitude: float


class GeocodeResponse(BaseSchema):
    query: str
    results: List[GeocodeResult]


class ReverseGeocodeResponse(BaseSchema):
    city: Optional[str]
    country: Optional[str] = None
    source: Literal["nominatim", "fallback", "none"]


# AI
class EventDescriptionRequest(BaseSchema):
    description: str = Field(..., min_length=5, max_length=2000)
    context: Optional[Dict[str, Any]] = None


class ParsedEventResponse(BaseSchema):
    event_type: Optional[str]
    date_time: Optional[datetime]
    location: Optional[Dict[str, Any]]
    dress_code: Optional[str]
    formality: Optional[int]
    weather: Optional[Dict[str, Any]]
    requirements: Dict[str, Any]
    assumptions: List[str]
    confidence: float


class OutfitRecommendationItemResponse(BaseSchema):
    garment_id: UUID
    layer: str
    reasoning: str
    confidence: float
    alternatives: List[UUID]
    garment_name: Optional[str] = None
    photo_url: Optional[str] = None


class OutfitRecommendationResponse(BaseSchema):
    id: UUID
    rating: Optional[int] = None
    name: str
    description: str
    items: List[OutfitRecommendationItemResponse]
    score: float
    occasion_match: float
    weather_match: float
    style_match: float
    color_harmony: float
    comfort_score: float
    missing_categories: List[str]
    warnings: List[str]
    reasoning: str


class RecommendationRequest(BaseSchema):
    event: EventDescriptionRequest
    max_recommendations: int = Field(5, ge=1, le=10)
    include_alternatives: bool = True
    previous_history_id: Optional[UUID] = None
    previous_recommendation_id: Optional[UUID] = None
    preferred_garment_id: Optional[UUID] = None
    regenerate: bool = False
    use_weather: bool = True
    starts_at: Optional[datetime] = None
    duration_hours: Optional[int] = Field(None, ge=1, le=24)


class RecommendationResponse(BaseSchema):
    recommendations: List[OutfitRecommendationResponse]
    parsed_event: ParsedEventResponse
    generated_at: datetime
    provider: str
    model: str
    history_id: Optional[UUID] = None
    shopping_suggestions: List[str] = []


class DailyLookResponse(BaseSchema):
    """Look automático do dia (painel): principal + alternativas do acervo."""

    look: OutfitRecommendationResponse
    alternates: List[OutfitRecommendationResponse]
    parsed_event: ParsedEventResponse
    weather: Optional[Dict[str, Any]] = None
    weather_from_cache: bool = False
    location: Dict[str, Any]
    notes: List[str] = []
    exhausted: bool = False
    generated_at: datetime


class RecommendationFeedbackRequest(BaseSchema):
    recommendation_id: UUID
    history_id: Optional[UUID] = None
    action: Literal["applied", "saved", "dismissed", "modified", "rated"]
    rating: Optional[int] = Field(None, ge=1, le=5)
    modifications: List[Dict[str, Any]] = []
    notes: Optional[str] = Field(None, max_length=1000)


class GarmentAnalysisRequest(BaseSchema):
    images: List[HttpUrl] = Field(..., min_length=1, max_length=5)
    user_hints: Optional[Dict[str, Any]] = None


class GarmentAnalysisResponse(BaseSchema):
    category: Optional[str]
    subcategory: Optional[str]
    primary_color: Optional[str]
    secondary_colors: List[str]
    pattern: Optional[str]
    material: Optional[str]
    cut: Optional[str] = None
    style: List[str]
    formality: Optional[int]
    season: List[str]
    occasions: List[str]
    condition: Optional[str]
    confidence: Optional[float]
    needs_review: bool
    review_reasons: List[str]


class GenerationJobResponse(BaseSchema):
    id: UUID
    user_id: UUID
    type: str
    status: str
    progress: int
    input_data: Dict[str, Any]
    output_data: Optional[Dict[str, Any]]
    error: Optional[str]
    attempts: int
    max_attempts: int
    provider: Optional[str]
    started_at: Optional[datetime]
    completed_at: Optional[datetime]
    created_at: datetime
    updated_at: datetime


class JobStatusResponse(BaseSchema):
    job: GenerationJobResponse
    estimated_time_remaining: Optional[int]
