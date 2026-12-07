import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
class TestAuth:
    async def test_register_success(self, client: AsyncClient, test_user_data: dict):
        response = await client.post("/api/v1/auth/register", json=test_user_data)
        assert response.status_code == 201
        data = response.json()
        assert "access_token" in data
        assert "refresh_token" in data
        assert data["token_type"] == "bearer"

    async def test_register_duplicate_email(self, client: AsyncClient, registered_user: dict, test_user_data: dict):
        response = await client.post("/api/v1/auth/register", json=test_user_data)
        assert response.status_code == 400
        assert "já cadastrado" in response.json()["error"]["message"]

    async def test_register_invalid_email(self, client: AsyncClient):
        response = await client.post("/api/v1/auth/register", json={
            "email": "invalid-email",
            "password": "password123",
            "full_name": "Test",
            "accept_terms": True,
        })
        assert response.status_code == 422

    async def test_register_short_password(self, client: AsyncClient):
        response = await client.post("/api/v1/auth/register", json={
            "email": "test2@example.com",
            "password": "short",
            "full_name": "Test",
            "accept_terms": True,
        })
        assert response.status_code == 422

    async def test_login_success(self, client: AsyncClient, registered_user: dict):
        response = await client.post("/api/v1/auth/login", data={
            "username": "test@example.com",
            "password": "testpassword123",
        })
        assert response.status_code == 200
        data = response.json()
        assert "access_token" in data
        assert "refresh_token" in data

    async def test_login_wrong_password(self, client: AsyncClient, registered_user: dict):
        response = await client.post("/api/v1/auth/login", data={
            "username": "test@example.com",
            "password": "wrongpassword",
        })
        assert response.status_code == 401

    async def test_login_nonexistent_user(self, client: AsyncClient):
        response = await client.post("/api/v1/auth/login", data={
            "username": "nonexistent@example.com",
            "password": "password123",
        })
        assert response.status_code == 401

    async def test_refresh_token(self, client: AsyncClient, registered_user: dict):
        response = await client.post("/api/v1/auth/refresh", headers={
            "Authorization": f"Bearer {registered_user['refresh_token']}"
        })
        assert response.status_code == 200
        data = response.json()
        assert "access_token" in data
        assert "refresh_token" in data

    async def test_refresh_with_access_token_fails(self, client: AsyncClient, registered_user: dict):
        response = await client.post("/api/v1/auth/refresh", headers={
            "Authorization": f"Bearer {registered_user['access_token']}"
        })
        assert response.status_code == 401

    async def test_get_me(self, client: AsyncClient, auth_headers: dict):
        response = await client.get("/api/v1/auth/me", headers=auth_headers)
        assert response.status_code == 200
        data = response.json()
        assert data["email"] == "test@example.com"
        assert data["full_name"] == "Test User"

    async def test_get_me_unauthorized(self, client: AsyncClient):
        response = await client.get("/api/v1/auth/me")
        assert response.status_code == 401

    async def test_password_recovery_updates_credentials_and_revokes_sessions(
        self, client, registered_user, auth_headers, monkeypatch,
    ):
        from src.services import recovery_email

        delivered = {}
        monkeypatch.setattr(recovery_email, "configured", lambda: True)
        monkeypatch.setattr(recovery_email, "send", delivered.__setitem__)
        request = "/api/v1/auth/reset-password"
        known = await client.post(request, json={"email": "test@example.com"})
        unknown = await client.post(request, json={"email": "unknown@example.com"})
        assert known.status_code == unknown.status_code == 202
        assert known.json() == unknown.json()
        assert list(delivered) == ["test@example.com"]

        token = delivered["test@example.com"]
        retry = await client.post(request, json={"email": "test@example.com"})
        assert retry.status_code == 202
        assert delivered["test@example.com"] == token
        password = "senha-nova-segura"
        data = {"token": token, "new_password": password}
        assert (await client.post(request + "/confirm", json=data)).status_code == 200
        assert (await client.post(request + "/confirm", json=data)).status_code == 400
        assert (await client.get("/api/v1/users/me", headers=auth_headers)).status_code == 401
        old_refresh = {"Authorization": f"Bearer {registered_user['refresh_token']}"}
        assert (await client.post("/api/v1/auth/refresh", headers=old_refresh)).status_code == 401
        login = await client.post("/api/v1/auth/login", data={"username": "test@example.com", "password": password})
        assert login.status_code == 200
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
        account = await client.get("/api/v1/auth/me", headers=headers)
        assert account.status_code == 200
        assert account.json()["email_verified"] is True

    async def test_password_recovery_reports_unavailable_transport(self, client, monkeypatch):
        monkeypatch.setattr("src.services.recovery_email.configured", lambda: False)
        response = await client.post("/api/v1/auth/reset-password", json={"email": "test@example.com"})
        assert response.status_code == 503

    async def test_case_insensitive_login_and_long_name(self, client: AsyncClient, test_user_data: dict):
        name = "Nome completo " * 5
        response = await client.post("/api/v1/auth/register", json={
            **test_user_data, "email": "Teste@Example.com", "full_name": name,
        })
        assert response.status_code == 201, response.text
        token = response.json()["access_token"]
        profile = await client.get("/api/v1/users/me/profile", headers={"Authorization": f"Bearer {token}"})
        assert profile.json()["display_name"] == name[:50]
        response = await client.post("/api/v1/auth/login", data={
            "username": " TESTE@example.com ", "password": test_user_data["password"],
        })
        assert response.status_code == 200

    async def test_validation_error_does_not_repeat_password(self, client: AsyncClient, test_user_data: dict):
        response = await client.post("/api/v1/auth/register", json={**test_user_data, "password": "p@55"})
        assert response.status_code == 422
        assert "p@55" not in response.text

    async def test_refresh_token_cannot_access_account(self, client: AsyncClient, registered_user: dict):
        response = await client.get("/api/v1/auth/me", headers={
            "Authorization": f"Bearer {registered_user['refresh_token']}",
        })
        assert response.status_code == 401

    async def test_email_verification_requires_mailbox_link(self, client, test_user_data, monkeypatch):
        from src.core.config import settings
        from src.core.security import create_token_pair
        delivered = {}
        monkeypatch.setattr(settings, "REQUIRE_VERIFIED_EMAIL", True)
        monkeypatch.setattr("src.services.recovery_email.configured", lambda: True)
        monkeypatch.setattr("src.services.recovery_email.send_verification", delivered.__setitem__)
        auth = "/api/v1/auth"
        registered = await client.post(auth + "/register", json=test_user_data)
        assert registered.status_code == 201
        assert registered.json() == {"verification_required": True}
        credentials = {"username": test_user_data["email"], "password": test_user_data["password"]}
        assert (await client.post(auth + "/login", data=credentials)).json() == {"verification_required": True}

        token = delivered[test_user_data["email"]]
        from src.core.security import decode_token
        claims = decode_token(token)
        old = create_token_pair(claims.sub, claims.email)
        headers = {"Authorization": f"Bearer {old.access_token}"}
        assert (await client.get(auth + "/me", headers=headers)).status_code == 403
        assert (await client.post(auth + "/refresh", headers={"Authorization": f"Bearer {old.refresh_token}"})).status_code == 403
        assert (await client.post(auth + "/verify-email", json={"token": old.access_token, "password": credentials["password"]})).status_code == 400
        assert (await client.post(auth + "/verify-email", json={
            "token": token, "password": "wrong-password",
        })).status_code == 400
        confirmation = {"token": token, "password": credentials["password"]}
        assert (await client.post(auth + "/verify-email", json=confirmation)).status_code == 200
        assert (await client.post(auth + "/verify-email", json=confirmation)).status_code == 400
        assert (await client.get(auth + "/me", headers=headers)).status_code == 401
        login = await client.post(auth + "/login", data=credentials)
        assert login.status_code == 200
        headers = {"Authorization": "Bearer " + login.json()["access_token"]}
        assert (await client.get(auth + "/me", headers=headers)).json()["email_verified"] is True
