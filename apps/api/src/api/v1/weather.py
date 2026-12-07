from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from datetime import datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import httpx

from src.db.session import get_db
from src.models import WeatherCache
from src.schemas import WeatherRequest, WeatherResponse, WeatherDataResponse, GeocodeResponse, GeocodeResult, ReverseGeocodeResponse
from src.core.security import get_current_user_id
from src.core.config import settings

router = APIRouter()


GEOCODE_BASE_URL = "https://geocoding-api.open-meteo.com/v1"
CUSTOMER_GEOCODE_BASE_URL = "https://customer-geocoding-api.open-meteo.com/v1"
NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"
PHOTON_REVERSE_URL = "https://photon.komoot.io/api/"

# User-Agent identifica o app (política de uso da Nominatim exige identificação).
HTTP_HEADERS = {"User-Agent": "VesteAI/1.0 (guarda-roupa local)"}

WEATHER_CODES = {
    0: ("clear", "Céu limpo"),
    1: ("mainly_clear", "Principalmente limpo"),
    2: ("partly_cloudy", "Parcialmente nublado"),
    3: ("overcast", "Encoberto"),
    45: ("fog", "Névoa"),
    48: ("depositing_rime_fog", "Névoa com geada"),
    51: ("light_drizzle", "Chuvisco leve"),
    53: ("moderate_drizzle", "Chuvisco moderado"),
    55: ("dense_drizzle", "Chuvisco denso"),
    56: ("light_drizzle", "Chuvisco congelante leve"),
    57: ("dense_drizzle", "Chuvisco congelante denso"),
    61: ("light_rain", "Chuva leve"),
    63: ("moderate_rain", "Chuva moderada"),
    65: ("heavy_rain", "Chuva forte"),
    66: ("light_rain", "Chuva congelante leve"),
    67: ("heavy_rain", "Chuva congelante forte"),
    71: ("light_snow", "Neve leve"),
    73: ("moderate_snow", "Neve moderada"),
    75: ("heavy_snow", "Neve forte"),
    77: ("light_snow", "Grãos de neve"),
    80: ("rain_showers", "Pancadas de chuva leves"),
    81: ("rain_showers", "Pancadas de chuva moderadas"),
    82: ("rain_showers", "Pancadas de chuva fortes"),
    85: ("snow_showers", "Pancadas de neve leves"),
    86: ("snow_showers", "Pancadas de neve fortes"),
    95: ("thunderstorm", "Tempestade"),
    96: ("thunderstorm_hail", "Tempestade com granizo leve"),
    99: ("thunderstorm_hail", "Tempestade com granizo forte"),
}


async def fetch_weather_data(latitude: float, longitude: float) -> dict:
    params = {
        "latitude": latitude,
        "longitude": longitude,
        "current": ["temperature_2m", "relative_humidity_2m", "apparent_temperature", "wind_speed_10m", 
                   "wind_direction_10m", "pressure_msl", "precipitation", "weather_code", "uv_index", "visibility", "cloud_cover"],
        "hourly": ["temperature_2m", "apparent_temperature", "weather_code", "precipitation_probability", 
                  "precipitation", "wind_speed_10m", "relative_humidity_2m", "uv_index"],
        "daily": ["temperature_2m_max", "temperature_2m_min", "apparent_temperature_max", "apparent_temperature_min",
                 "weather_code", "precipitation_probability_max", "precipitation_sum", "wind_speed_10m_max", 
                 "uv_index_max", "sunrise", "sunset"],
        "timezone": "auto",
        "forecast_days": 7,
    }
    
    if settings.OPEN_METEO_API_KEY:
        params["apikey"] = settings.OPEN_METEO_API_KEY
    for field in ("current", "hourly", "daily"):
        params[field] = ",".join(params[field])
    base_url = settings.OPEN_METEO_BASE_URL.rstrip("/")
    if settings.OPEN_METEO_API_KEY and base_url == "https://api.open-meteo.com/v1":
        base_url = "https://customer-api.open-meteo.com/v1"
    async with httpx.AsyncClient(timeout=httpx.Timeout(8.0, connect=4.0), headers=HTTP_HEADERS) as client:
        response = await client.get(f"{base_url}/forecast", params=params)
        response.raise_for_status()
        return response.json()


def parse_weather_data(raw_data: dict, latitude: float, longitude: float, city: str, country: str) -> dict:
    current = raw_data.get("current", {})
    hourly = raw_data.get("hourly", {})
    daily = raw_data.get("daily", {})
    
    if current.get("temperature_2m") is None:
        raise ValueError("Resposta meteorológica sem temperatura atual")
    condition, description = WEATHER_CODES.get(current.get("weather_code"), ("unknown", "Desconhecido"))
    current_hour = (current.get("time") or "")[:13]
    current_rain_chance = next(
        (chance for hour, chance in zip(hourly.get("time", []), hourly.get("precipitation_probability", []))
         if hour[:13] == current_hour),
        None,
    )
    def series_value(series: dict, key: str, index: int):
        values = series.get(key) or []
        return values[index] if index < len(values) else None

    visibility = current.get("visibility")
    
    return {
        "location": {
            "city": city,
            "country": country,
            "latitude": latitude,
            "longitude": longitude,
            "timezone": raw_data.get("timezone", "UTC"),
        },
        "current": {
            "temperature": current.get("temperature_2m"),
            "apparent_temperature": current.get("apparent_temperature"),
            "humidity": current.get("relative_humidity_2m"),
            "wind_speed": current.get("wind_speed_10m"),
            "wind_direction": current.get("wind_direction_10m"),
            "pressure": current.get("pressure_msl"),
            "condition": condition,
            "condition_description": description,
            "precipitation": current.get("precipitation"),
            "precipitation_probability": current_rain_chance,
            "uv_index": current.get("uv_index"),
            "visibility": visibility / 1000 if visibility is not None else None,
            "cloud_cover": current.get("cloud_cover"),
            "observed_at": current.get("time"),
        },
        "hourly": [
            {
                "time": hourly["time"][i],
                "temperature": series_value(hourly, "temperature_2m", i),
                "apparent_temperature": series_value(hourly, "apparent_temperature", i),
                "condition": WEATHER_CODES.get(series_value(hourly, "weather_code", i), ("clear", "Desconhecido"))[0],
                "precipitation_probability": series_value(hourly, "precipitation_probability", i),
                "precipitation": series_value(hourly, "precipitation", i),
                "wind_speed": series_value(hourly, "wind_speed_10m", i),
                "humidity": series_value(hourly, "relative_humidity_2m", i),
                "uv_index": series_value(hourly, "uv_index", i),
            }
            for i in range(len(hourly.get("time", [])))
        ],
        "daily": [
            {
                "date": daily["time"][i],
                "temperature_max": series_value(daily, "temperature_2m_max", i),
                "temperature_min": series_value(daily, "temperature_2m_min", i),
                "apparent_temperature_max": series_value(daily, "apparent_temperature_max", i),
                "apparent_temperature_min": series_value(daily, "apparent_temperature_min", i),
                "condition": WEATHER_CODES.get(series_value(daily, "weather_code", i), ("clear", "Desconhecido"))[0],
                "precipitation_probability": series_value(daily, "precipitation_probability_max", i),
                "precipitation_sum": series_value(daily, "precipitation_sum", i),
                "wind_speed_max": series_value(daily, "wind_speed_10m_max", i),
                "uv_index_max": series_value(daily, "uv_index_max", i),
                "sunrise": series_value(daily, "sunrise", i),
                "sunset": series_value(daily, "sunset", i),
            }
            for i in range(len(daily.get("time", [])))
        ],
        "fetched_at": datetime.utcnow().isoformat(),
        "source": "open-meteo",
        "expires_at": (datetime.utcnow() + timedelta(seconds=settings.WEATHER_CACHE_TTL_SECONDS)).isoformat(),
    }


@router.post("", response_model=WeatherResponse)
async def get_weather(
    request: WeatherRequest,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    try:
        data, from_cache = await get_weather_cached(
            db, request.latitude, request.longitude, request.city, request.country, request.use_cache
        )
    except (httpx.HTTPError, KeyError, ValueError):
        raise HTTPException(status_code=503, detail="Serviço de meteorologia indisponível")
    return WeatherResponse(data=WeatherDataResponse(**data), from_cache=from_cache)


@router.get("/current", response_model=WeatherResponse)
async def get_current_weather(
    latitude: float = Query(..., ge=-90, le=90),
    longitude: float = Query(..., ge=-180, le=180),
    city: Optional[str] = Query(None, max_length=100),
    country: Optional[str] = Query(None, max_length=100),
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    request = WeatherRequest(
        latitude=latitude,
        longitude=longitude,
        city=city,
        country=country,
        use_cache=True,
    )
    return await get_weather(request, current_user_id, db)


async def get_weather_cached(
    db: AsyncSession,
    latitude: float,
    longitude: float,
    city: Optional[str],
    country: Optional[str],
    use_cache: bool = True,
) -> tuple[dict, bool]:
    latitude, longitude = round(latitude, 4), round(longitude, 4)
    latest = (
        select(WeatherCache)
        .where(WeatherCache.latitude == latitude, WeatherCache.longitude == longitude)
        .order_by(WeatherCache.created_at.desc())
        .limit(1)
    )
    cached = await db.scalar(latest) if use_cache else None

    def cache_data(entry: WeatherCache) -> dict:
        data = entry.data
        return {**data, "location": {
            **data["location"], "city": city or entry.city, "country": country or entry.country,
        }}

    now = datetime.now(timezone.utc)

    def expiry(entry: WeatherCache) -> datetime:
        return entry.expires_at if entry.expires_at.tzinfo else entry.expires_at.replace(tzinfo=timezone.utc)

    if cached and expiry(cached) > now:
        return cache_data(cached), True

    try:
        raw = await fetch_weather_data(latitude, longitude)
        parsed = parse_weather_data(raw, latitude, longitude, city or "Localização", country or "Brasil")
    except (httpx.HTTPError, KeyError, ValueError):
        cached = cached or await db.scalar(latest)
        if cached and expiry(cached) > now - timedelta(hours=3):
            return {**cache_data(cached), "stale": True}, True
        raise
    entry = WeatherCache(
        latitude=latitude,
        longitude=longitude,
        city=city or "Localização",
        country=country or "Brasil",
        data=parsed,
        expires_at=datetime.fromisoformat(parsed["expires_at"]),
    )
    db.add(entry)
    await db.flush()
    return parsed, False


def forecast_for_event(weather: Optional[dict], starts_at: Optional[datetime], duration_hours: int = 4) -> Optional[dict]:
    if not weather:
        return None
    current = weather.get("current") or {}
    use_observation = starts_at is None
    observed_at = current.get("observed_at")
    if starts_at is None and not observed_at:
        return weather
    if starts_at is None:
        starts_at = datetime.fromisoformat(observed_at)
    if starts_at.tzinfo:
        try:
            starts_at = starts_at.astimezone(ZoneInfo(weather["location"]["timezone"])).replace(tzinfo=None)
        except (KeyError, ZoneInfoNotFoundError):
            return None
    start = starts_at.replace(minute=0, second=0, microsecond=0)
    end = starts_at + timedelta(hours=duration_hours)
    hours = [hour for hour in weather.get("hourly", []) if start <= datetime.fromisoformat(hour["time"]) < end]
    if not hours or datetime.fromisoformat(hours[0]["time"]) != start:
        return weather if observed_at and observed_at[:13] == start.isoformat()[:13] else None
    feels = [hour.get("apparent_temperature") if hour.get("apparent_temperature") is not None
             else hour.get("temperature") for hour in hours]
    temperatures = [value for value in feels if value is not None]
    rain = [hour["precipitation_probability"] for hour in hours if hour.get("precipitation_probability") is not None]
    condition = hours[0].get("condition")
    starting_conditions = current if use_observation else {
        "temperature": hours[0].get("temperature"),
        "apparent_temperature": feels[0],
        "condition": condition,
        "condition_description": next(
            (description for code, description in WEATHER_CODES.values() if code == condition), None
        ),
        "humidity": hours[0].get("humidity"),
        "wind_speed": hours[0].get("wind_speed"),
        "observed_at": None,
    }
    return {
        **weather,
        "current": {
            **starting_conditions,
            "min_apparent_temperature": min(temperatures, default=None),
            "max_apparent_temperature": max(temperatures, default=None),
            "precipitation": sum(hour.get("precipitation") or 0 for hour in hours),
            "precipitation_probability": max(rain, default=None),
        },
    }


# --- Geocodificação (Tarefa 3) -------------------------------------------

async def forward_geocode(query: str) -> list[dict]:
    """Nome de cidade -> coordenadas (geocoding da Open-Meteo)."""
    base_url = settings.OPEN_METEO_GEOCODE_BASE_URL or (
        CUSTOMER_GEOCODE_BASE_URL if settings.OPEN_METEO_API_KEY else GEOCODE_BASE_URL
    )
    params = {"name": query, "count": 6, "language": "pt", "format": "json"}
    if settings.OPEN_METEO_API_KEY:
        params["apikey"] = settings.OPEN_METEO_API_KEY
    async with httpx.AsyncClient(timeout=8.0, headers=HTTP_HEADERS) as client:
        response = await client.get(f"{base_url.rstrip('/')}/search", params=params)
        response.raise_for_status()
        payload = response.json()
    return [
        {
            "name": item["name"],
            "admin1": item.get("admin1"),
            "country": item.get("country"),
            "country_code": item.get("country_code"),
            "latitude": item["latitude"],
            "longitude": item["longitude"],
        }
        for item in payload.get("results") or []
        if item.get("name") and item.get("latitude") is not None and item.get("longitude") is not None
    ]


async def reverse_geocode_coords(latitude: float, longitude: float) -> dict:
    """Coordenadas -> cidade. Primária Nominatim (OSM); fallback Photon (OSM).

    Se as duas falharem devolve city=None: o cliente rotula de "Minha
    localização" — nunca inventamos o nome de um lugar.
    """
    async with httpx.AsyncClient(timeout=8.0, headers=HTTP_HEADERS, follow_redirects=True) as client:
        try:
            response = await client.get(
                NOMINATIM_REVERSE_URL,
                params={
                    "lat": latitude,
                    "lon": longitude,
                    "format": "jsonv2",
                    "zoom": 10,
                    "accept-language": "pt-BR",
                },
            )
            response.raise_for_status()
            address = (response.json() or {}).get("address") or {}
            city = (
                address.get("city")
                or address.get("town")
                or address.get("village")
                or address.get("municipality")
                or address.get("county")
            )
            if city:
                return {"city": city, "country": address.get("country"), "source": "nominatim"}
        except (httpx.HTTPError, ValueError):
            pass

        try:
            response = await client.get(PHOTON_REVERSE_URL, params={"lat": latitude, "lon": longitude})
            response.raise_for_status()
            features = (response.json() or {}).get("features") or []
            if features:
                properties = features[0].get("properties") or {}
                city = properties.get("city") or properties.get("name")
                if city:
                    return {
                        "city": city,
                        "country": properties.get("country"),
                        "source": "fallback",
                    }
        except (httpx.HTTPError, ValueError):
            pass

    return {"city": None, "country": None, "source": "none"}


@router.get("/geocode", response_model=GeocodeResponse)
async def geocode_city(
    q: str = Query(..., min_length=2, max_length=120, description="Nome da cidade"),
    current_user_id: str = Depends(get_current_user_id),
):
    """Forward geocoding: "Recife" -> coordenadas (para escolha manual)."""
    try:
        results = await forward_geocode(q.strip())
    except (httpx.HTTPError, ValueError, TypeError):
        raise HTTPException(status_code=503, detail="Busca de cidades indisponível no momento.")
    return GeocodeResponse(query=q, results=[GeocodeResult(**item) for item in results])


@router.get("/reverse-geocode", response_model=ReverseGeocodeResponse)
async def reverse_geocode(
    latitude: float = Query(..., ge=-90, le=90),
    longitude: float = Query(..., ge=-180, le=180),
    current_user_id: str = Depends(get_current_user_id),
):
    """Reverse geocoding: coordenadas do navegador -> nome da cidade."""
    try:
        result = await reverse_geocode_coords(latitude, longitude)
    except Exception:
        # Recurso opcional: falha inesperada vira "sem cidade" em vez de 500 —
        # o cliente rotula de "Minha localização".
        result = {"city": None, "country": None, "source": "none"}
    return ReverseGeocodeResponse(**result)
