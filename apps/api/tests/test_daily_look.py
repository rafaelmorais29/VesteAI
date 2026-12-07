import pytest
from httpx import AsyncClient
from uuid import uuid4
from datetime import datetime

from src.services import fashion_ai
from src.api.v1.weather import forecast_for_event, parse_weather_data


GARMENTS = [
    {"name": "Camiseta branca", "category": "tops", "primary_color": "branco", "formality": 4},
    {"name": "Calça jeans", "category": "bottoms", "primary_color": "azul", "formality": 5},
    {"name": "Tênis", "category": "footwear", "primary_color": "branco", "formality": 3},
]


async def create_wardrobe(client: AsyncClient, headers: dict) -> list[dict]:
    created = []
    for payload in GARMENTS:
        response = await client.post("/api/v1/garments", json=payload, headers=headers)
        assert response.status_code == 201, response.text
        created.append(response.json())
    return created


# Canned Open-Meteo response: basta para parse_weather_data sem rede.
FAKE_FORECAST = {
    "timezone": "America/Sao_Paulo",
    "current": {
        "time": "2026-10-21T12:00",
        "temperature_2m": 24.5,
        "relative_humidity_2m": 60,
        "apparent_temperature": 25.0,
        "wind_speed_10m": 10.0,
        "wind_direction_10m": 90,
        "pressure_msl": 1015.0,
        "precipitation": 0.0,
        "weather_code": 2,
        "uv_index": 5.0,
        "visibility": 10000,
    },
    "hourly": {
        "time": ["2026-10-21T12:00"],
        "temperature_2m": [24.5],
        "apparent_temperature": [25.0],
        "weather_code": [2],
        "precipitation_probability": [10],
        "precipitation": [0.0],
        "wind_speed_10m": [10.0],
        "relative_humidity_2m": [60],
        "uv_index": [5.0],
    },
    "daily": {
        "time": ["2026-10-21"],
        "temperature_2m_max": [27.0],
        "temperature_2m_min": [18.0],
        "apparent_temperature_max": [27.5],
        "apparent_temperature_min": [17.5],
        "weather_code": [2],
        "precipitation_probability_max": [15],
        "precipitation_sum": [0.0],
        "wind_speed_10m_max": [12.0],
        "uv_index_max": [7.0],
        "sunrise": ["2026-10-21T05:40"],
        "sunset": ["2026-10-21T18:15"],
    },
}


async def fake_fetch_weather(latitude: float, longitude: float) -> dict:
    return FAKE_FORECAST


def test_forecast_for_event_uses_hourly_chance_and_coldest_feels_like():
    forecast = parse_weather_data(FAKE_FORECAST, -23.55, -46.63, "São Paulo", "Brasil")
    forecast["hourly"].append({
        **forecast["hourly"][0], "time": "2026-10-21T13:00",
        "temperature": 15, "apparent_temperature": 12, "precipitation_probability": 85,
    })
    assert forecast["current"]["precipitation_probability"] == 10
    weather = forecast_for_event(forecast, datetime.fromisoformat("2026-10-21T15:00+00:00"), 2)
    assert weather["current"]["temperature"] == 24.5
    assert weather["current"]["min_apparent_temperature"] == 12
    assert weather["current"]["precipitation_probability"] == 85
    assert forecast_for_event(forecast, datetime(2026, 10, 24, 12)) is None


@pytest.mark.asyncio
async def test_consultant_can_change_bottom_without_losing_previous_look(client, auth_headers, monkeypatch):
    monkeypatch.setattr(fashion_ai, "configured", lambda: False)
    await create_wardrobe(client, auth_headers)
    shorts = await client.post("/api/v1/garments", headers=auth_headers,
                               json={"name": "Bermuda clara", "category": "bottoms", "formality": 2})
    assert shorts.status_code == 201

    async def ask(text, **kwargs):
        response = await client.post("/api/v1/ai/recommend", headers=auth_headers, json={
            "event": {"description": text}, "use_weather": False, "max_recommendations": 1, **kwargs,
        })
        assert response.status_code == 200, response.text
        return response.json()

    first = await ask("Quero a calça jeans para trabalhar.")
    old = {item["layer"]: item["garment_id"] for item in first["recommendations"][0]["items"]}
    revised = await ask("Troque a calça por uma bermuda.", previous_history_id=first["history_id"])
    new = {item["layer"]: item["garment_id"] for item in revised["recommendations"][0]["items"]}
    assert revised["parsed_event"]["event_type"] == "trabalho"
    assert new["bottom"] == shorts.json()["id"]
    assert new["base"] == old["base"]
    assert new["footwear"] == old["footwear"]


@pytest.mark.asyncio
async def test_consultant_uses_saved_rating_and_respects_opt_out(client, auth_headers, monkeypatch):
    monkeypatch.setattr(fashion_ai, "configured", lambda: False)
    await create_wardrobe(client, auth_headers)
    params = {"event": {"description": "Quero um look para trabalhar."},
              "use_weather": False, "max_recommendations": 1}

    async def recommend():
        response = await client.post("/api/v1/ai/recommend", headers=auth_headers, json=params)
        assert response.status_code == 200, response.text
        return response.json()

    initial = await recommend()
    look = initial["recommendations"][0]
    assert not initial["parsed_event"]["requirements"]["feedback_affinity"]
    rated = await client.post("/api/v1/ai/feedback", headers=auth_headers, json={
        "history_id": initial["history_id"], "recommendation_id": look["id"], "action": "rated", "rating": 5,
    })
    assert rated.status_code == 200, rated.text
    opened = await client.get(f"/api/v1/ai/history/{initial['history_id']}", headers=auth_headers)
    assert opened.json()["recommendations"][0]["rating"] == 5
    learned = (await recommend())["parsed_event"]["requirements"]["feedback_affinity"]
    assert learned[f"garment:{look['items'][0]['garment_id']}"] > 0
    updated = await client.put("/api/v1/users/me/profile", headers=auth_headers, json={"learn_from_feedback": False})
    assert updated.status_code == 200, updated.text
    assert not (await recommend())["parsed_event"]["requirements"]["feedback_affinity"]


@pytest.mark.asyncio
async def test_consultation_can_be_reopened_and_keeps_only_available_pieces(client, auth_headers, monkeypatch):
    monkeypatch.setattr("src.services.fashion_ai.configured", lambda: False)
    await create_wardrobe(client, auth_headers)
    result = await client.post("/api/v1/ai/recommend", json={
        "event": {"description": "Vou jantar em um restaurante."},
        "use_weather": False,
        "max_recommendations": 1,
    }, headers=auth_headers)
    assert result.status_code == 200, result.text
    suggestion = result.json()
    history_path = "/api/v1/ai/history"
    listing = await client.get(history_path, params={"consultations_only": True}, headers=auth_headers)
    assert listing.json()[0]["id"] == suggestion["history_id"]
    path = history_path + "/" + suggestion["history_id"]
    opened = await client.get(path, headers=auth_headers)
    assert opened.json()["recommendations"] == suggestion["recommendations"]

    garment_id = suggestion["recommendations"][0]["items"][0]["garment_id"]
    archived = await client.put("/api/v1/garments/" + garment_id, json={"is_archived": True}, headers=auth_headers)
    assert archived.status_code == 200
    reopened = await client.get(path, headers=auth_headers)
    assert reopened.status_code == 200
    assert reopened.json()["recommendations"] == []


@pytest.mark.asyncio
async def test_consultant_rejects_model_items_outside_wardrobe(client, auth_headers, monkeypatch):
    garments = await create_wardrobe(client, auth_headers)
    own_ids = {garment["id"] for garment in garments}
    nonexistent = uuid4()

    async def consult(_):
        return fashion_ai.Consultation(event_type="trabalho", formality=5, looks=[
            fashion_ai.ProposedLook(name="Proposta inválida", explanation="Look de teste.",
                                   items=[fashion_ai.ProposedItem(id=nonexistent, reasoning="Teste.")]),
            fashion_ai.ProposedLook(name="Proposta do acervo", explanation="Look de teste.",
                                   items=[fashion_ai.ProposedItem(id=garment["id"], reasoning="Teste.",
                                                                  alternatives=[nonexistent]) for garment in garments]),
        ])

    monkeypatch.setattr(fashion_ai, "configured", lambda: True)
    monkeypatch.setattr(fashion_ai, "consult", consult)
    response = await client.post("/api/v1/ai/recommend", headers=auth_headers, json={
        "event": {"description": "Vou trabalhar no escritório."}, "use_weather": False,
    })
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["provider"] == "openai"
    assert len(body["recommendations"]) == 1
    assert {item["garment_id"] for item in body["recommendations"][0]["items"]} == own_ids
    assert not any(item["alternatives"] for item in body["recommendations"][0]["items"])


@pytest.mark.asyncio
async def test_purchase_guidance_is_separate_and_requires_a_request(client, auth_headers, monkeypatch):
    monkeypatch.setattr(fashion_ai, "configured", lambda: False)
    for description, expects_guidance in [
        ("Monte um look para hoje.", False),
        ("Quero sugestões de compras.", True),
    ]:
        response = await client.post("/api/v1/ai/recommend", headers=auth_headers, json={
            "event": {"description": description}, "use_weather": False,
        })
        assert response.status_code == 200, response.text
        body = response.json()
        assert not body["recommendations"]
        assert bool(body["shopping_suggestions"]) is expects_guidance


@pytest.mark.asyncio
class TestDailyLook:
    """Tarefa 3: look automático do painel com peças reais + clima opcional."""

    async def test_empty_wardrobe_returns_envelope(self, client: AsyncClient, auth_headers: dict):
        response = await client.get("/api/v1/ai/daily-look", headers=auth_headers)
        assert response.status_code == 400
        assert "Adicione peças" in response.json()["error"]["message"]

    async def test_returns_own_garments_only(self, client: AsyncClient, auth_headers: dict):
        created = await create_wardrobe(client, auth_headers)
        own_ids = {item["id"] for item in created}

        response = await client.get("/api/v1/ai/daily-look", headers=auth_headers)
        assert response.status_code == 200
        data = response.json()

        item_ids = {item["garment_id"] for item in data["look"]["items"]}
        assert item_ids
        assert item_ids <= own_ids
        assert isinstance(data["alternates"], list)
        # Sem localização salva nem explícita: clima fica ausente, sem bloquear.
        assert data["weather"] is None
        assert any("não considerou o clima" in note for note in data["notes"])
        assert data["location"]["latitude"] is None

    async def test_every_returned_id_belongs_to_user(self, client: AsyncClient, auth_headers: dict):
        created = await create_wardrobe(client, auth_headers)
        own_ids = {item["id"] for item in created}

        response = await client.get(
            "/api/v1/ai/daily-look",
            params={"latitude": -23.55, "longitude": -46.63, "city": "São Paulo"},
            headers=auth_headers,
        )
        assert response.status_code == 200
        data = response.json()
        for recommendation in [data["look"], *data["alternates"]]:
            for item in recommendation["items"]:
                assert item["garment_id"] in own_ids
                for alternative in item["alternatives"]:
                    assert alternative in own_ids

    async def test_exclude_valid_ids_rotates_suggestion(self, client: AsyncClient, auth_headers: dict):
        created = await create_wardrobe(client, auth_headers)
        first = await client.get("/api/v1/ai/daily-look", headers=auth_headers)
        first_top = next(
            item["garment_id"]
            for item in first.json()["look"]["items"]
            if item["layer"] in ("base", "dress")
        )

        response = await client.get(
            "/api/v1/ai/daily-look", params={"exclude": first_top}, headers=auth_headers
        )
        assert response.status_code == 200
        data = response.json()
        all_ids = {
            item["garment_id"]
            for recommendation in [data["look"], *data["alternates"]]
            for item in recommendation["items"]
        }
        assert first_top not in all_ids
        # As três peças do acervo continuam válidas (sanidade do cadastro).
        assert {item["id"] for item in created} >= all_ids

    async def test_exclude_invalid_format_rejected(self, client: AsyncClient, auth_headers: dict):
        await create_wardrobe(client, auth_headers)
        response = await client.get(
            "/api/v1/ai/daily-look", params={"exclude": "nao-e-uuid"}, headers=auth_headers
        )
        assert response.status_code == 422
        assert "inválido" in response.json()["error"]["message"]

    async def test_other_daily_looks_can_reuse_the_same_shoes(self, client: AsyncClient, auth_headers: dict):
        _, _, shoes = await create_wardrobe(client, auth_headers)
        added = await client.post("/api/v1/garments", json={
            "name": "Outra calça", "category": "bottoms", "formality": 4,
        }, headers=auth_headers)
        assert added.status_code == 201
        path = "/api/v1/ai/daily-look"
        first = (await client.get(path, headers=auth_headers)).json()

        def combination(look):
            return ",".join(sorted(item["garment_id"] for item in look["items"]))

        first_signature = combination(first["look"])
        second = await client.get(path, params={"shown": first_signature}, headers=auth_headers)
        assert second.status_code == 200, second.text
        second_signature = combination(second.json()["look"])
        assert second_signature != first_signature
        assert shoes["id"] in second_signature.split(",")
        done = await client.get(path, params={"shown": first_signature + "|" + second_signature}, headers=auth_headers)
        assert done.status_code == 200
        assert done.json()["exhausted"] is True

    async def test_exclude_foreign_garment_rejected(
        self, client: AsyncClient, auth_headers: dict, test_user_data: dict
    ):
        await create_wardrobe(client, auth_headers)
        # Segunda conta com uma peça própria.
        other = await client.post(
            "/api/v1/auth/register",
            json={**test_user_data, "email": "outra.conta.datalook@exemplo.com"},
        )
        assert other.status_code == 201
        other_headers = {"Authorization": f"Bearer {other.json()['access_token']}"}
        foreign = await client.post(
            "/api/v1/garments",
            json={"name": "De outra pessoa", "category": "tops", "primary_color": "preto", "formality": 4},
            headers=other_headers,
        )
        foreign_id = foreign.json()["id"]

        response = await client.get(
            "/api/v1/ai/daily-look", params={"exclude": foreign_id}, headers=auth_headers
        )
        assert response.status_code == 400
        assert "fora do seu guarda-roupa" in response.json()["error"]["message"]

    async def test_weather_with_cache_and_fallback(
        self, client: AsyncClient, auth_headers: dict, monkeypatch: pytest.MonkeyPatch
    ):
        monkeypatch.setattr("src.api.v1.weather.fetch_weather_data", fake_fetch_weather)
        await create_wardrobe(client, auth_headers)
        params = {"latitude": -23.55, "longitude": -46.63, "city": "São Paulo"}

        first = await client.get("/api/v1/ai/daily-look", params=params, headers=auth_headers)
        assert first.status_code == 200
        data = first.json()
        assert data["weather"]["current"]["temperature"] == 24.5
        assert data["weather_from_cache"] is False
        assert data["parsed_event"]["weather"]["temperature"] == 24.5

        # Segunda chamada: cache local da API (sem nova busca externa).
        second = await client.get("/api/v1/ai/daily-look", params=params, headers=auth_headers)
        assert second.status_code == 200
        assert second.json()["weather_from_cache"] is True
        assert any("cache" in note for note in second.json()["notes"])

    async def test_weather_failure_does_not_block(
        self, client: AsyncClient, auth_headers: dict, monkeypatch: pytest.MonkeyPatch
    ):
        import httpx

        async def broken_fetch(latitude: float, longitude: float) -> dict:
            raise httpx.ConnectError("sem rede")

        monkeypatch.setattr("src.api.v1.weather.fetch_weather_data", broken_fetch)
        await create_wardrobe(client, auth_headers)

        response = await client.get(
            "/api/v1/ai/daily-look",
            params={"latitude": -23.55, "longitude": -46.63},
            headers=auth_headers,
        )
        assert response.status_code == 200
        data = response.json()
        assert data["weather"] is None
        assert data["look"]["items"]
        assert any("Meteorologia indisponível" in note for note in data["notes"])


@pytest.mark.asyncio
class TestProfileLocation:
    """Persistência mínima da localização (origem + consentimento)."""

    async def test_profile_location_roundtrip(self, client: AsyncClient, auth_headers: dict):
        put = await client.put(
            "/api/v1/users/me/profile",
            json={
                "display_name": "Tarefa 3",
                "location_source": "gps",
                "geolocation_enabled": True,
                "latitude": -23.5505,
                "longitude": -46.6333,
                "default_city": "São Paulo",
            },
            headers=auth_headers,
        )
        assert put.status_code == 200, put.text
        data = put.json()
        assert data["location_source"] == "gps"
        assert data["geolocation_enabled"] is True
        assert data["latitude"] == -23.5505

        get = await client.get("/api/v1/users/me/profile", headers=auth_headers)
        assert get.status_code == 200
        assert get.json()["location_source"] == "gps"
        assert get.json()["geolocation_enabled"] is True

    async def test_invalid_location_source_rejected(self, client: AsyncClient, auth_headers: dict):
        response = await client.put(
            "/api/v1/users/me/profile",
            json={"display_name": "Tarefa 3", "location_source": "satelite"},
            headers=auth_headers,
        )
        assert response.status_code == 422

    async def test_manual_city_saves_without_gps_flag(self, client: AsyncClient, auth_headers: dict):
        put = await client.put(
            "/api/v1/users/me/profile",
            json={
                "display_name": "Tarefa 3",
                "location_source": "manual",
                "geolocation_enabled": False,
                "default_city": "Recife",
                "latitude": -8.0476,
                "longitude": -34.877,
            },
            headers=auth_headers,
        )
        assert put.status_code == 200
        data = put.json()
        assert data["location_source"] == "manual"
        assert data["geolocation_enabled"] is False


@pytest.mark.asyncio
class TestGeocoding:
    """Forward (Open-Meteo) e reverse (Nominatim com fallback)."""

    async def test_forward_geocode_validates_query(self, client: AsyncClient, auth_headers: dict):
        response = await client.get("/api/v1/weather/geocode", params={"q": "a"}, headers=auth_headers)
        assert response.status_code == 422

    async def test_forward_geocode_returns_results(
        self, client: AsyncClient, auth_headers: dict, monkeypatch: pytest.MonkeyPatch
    ):
        async def fake_forward(query: str) -> list[dict]:
            return [
                {
                    "name": "Recife",
                    "admin1": "Pernambuco",
                    "country": "Brasil",
                    "country_code": "BR",
                    "latitude": -8.0476,
                    "longitude": -34.877,
                }
            ]

        monkeypatch.setattr("src.api.v1.weather.forward_geocode", fake_forward)
        response = await client.get(
            "/api/v1/weather/geocode", params={"q": "Recife"}, headers=auth_headers
        )
        assert response.status_code == 200
        data = response.json()
        assert data["results"][0]["name"] == "Recife"
        assert data["results"][0]["latitude"] == -8.0476

    async def test_reverse_geocode_reports_city(
        self, client: AsyncClient, auth_headers: dict, monkeypatch: pytest.MonkeyPatch
    ):
        async def fake_reverse(latitude: float, longitude: float) -> dict:
            return {"city": "Recife", "country": "Brasil", "source": "nominatim"}

        monkeypatch.setattr("src.api.v1.weather.reverse_geocode_coords", fake_reverse)
        response = await client.get(
            "/api/v1/weather/reverse-geocode",
            params={"latitude": -8.0476, "longitude": -34.877},
            headers=auth_headers,
        )
        assert response.status_code == 200
        assert response.json() == {"city": "Recife", "country": "Brasil", "source": "nominatim"}

    async def test_reverse_geocode_failure_returns_none_city(
        self, client: AsyncClient, auth_headers: dict, monkeypatch: pytest.MonkeyPatch
    ):
        """Falha das duas fontes -> cidade None (cliente rotula; nada inventado)."""
        import httpx

        async def broken_reverse(latitude: float, longitude: float) -> dict:
            raise httpx.ConnectError("sem rede")

        monkeypatch.setattr("src.api.v1.weather.reverse_geocode_coords", broken_reverse)
        response = await client.get(
            "/api/v1/weather/reverse-geocode",
            params={"latitude": -8.0476, "longitude": -34.877},
            headers=auth_headers,
        )
        assert response.status_code == 200
        assert response.json()["city"] is None
        assert response.json()["source"] == "none"

async def test_manual_temperature_selects_cold_layer_without_forecast(client, auth_headers, monkeypatch):
    async def unavailable(*args, **kwargs):
        raise AssertionError("Manual weather does not call a provider")
    monkeypatch.setattr("src.api.v1.weather.get_weather_cached", unavailable)
    for name, category in [("Camiseta", "tops"), ("Jeans", "bottoms"), ("Tênis", "footwear"), ("Casaco", "outerwear")]:
        response = await client.post("/api/v1/garments", headers=auth_headers, json={"name": name, "category": category})
        assert response.status_code == 201
    url = "/api/v1/ai/daily-look?latitude=-23.55&longitude=-46.63&temperature_c="
    cold = await client.get(url + "8", headers=auth_headers)
    warm = await client.get(url + "32", headers=auth_headers)
    assert cold.status_code == warm.status_code == 200
    assert "outerwear" in {item["layer"] for item in cold.json()["look"]["items"]}
    assert "outerwear" not in {item["layer"] for item in warm.json()["look"]["items"]}

async def test_weather_rejects_oversized_location_label(client, auth_headers):
    response = await client.get("/api/v1/weather/current", headers=auth_headers, params={
        "latitude": -23.55, "longitude": -46.63, "city": "a" * 101,
    })
    assert response.status_code == 422
