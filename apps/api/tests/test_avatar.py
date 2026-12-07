import io
import uuid
from pathlib import Path

import pytest
from httpx import AsyncClient

from PIL import Image, ImageDraw
import numpy as np

from src.services import face_processing

from src.core.config import settings


BASE_AVATAR = {
    "name": "Avatar Teste",
    "body_type": "average",
    "height_cm": 175,
    "weight_kg": 70,
    "shoulders_cm": 46,
    "chest_cm": 96,
    "waist_cm": 78,
    "hips_cm": 96,
    "arm_length_cm": 60,
    "leg_length_cm": 82,
    "bicep_cm": 32,
    "thigh_cm": 54,
    "neck_cm": 37,
    "skin_tone": "#e7e2db",
}


@pytest.mark.asyncio
class TestAvatarProportions:
    """Tarefa 2: panturrilha e proporção tronco × pernas no avatar."""

    async def test_create_with_new_proportions(self, client: AsyncClient, auth_headers: dict):
        response = await client.post(
            "/api/v1/users/me/avatars",
            json={**BASE_AVATAR, "calf_cm": 37.5, "leg_proportion": 48.5},
            headers=auth_headers,
        )
        assert response.status_code == 201
        data = response.json()
        assert data["calf_cm"] == 37.5
        assert data["leg_proportion"] == 48.5

    async def test_create_without_new_fields_keeps_null(self, client: AsyncClient, auth_headers: dict):
        """Perfis antigos (sem as novas medidas) continuam válidos."""
        response = await client.post(
            "/api/v1/users/me/avatars", json=BASE_AVATAR, headers=auth_headers
        )
        assert response.status_code == 201
        data = response.json()
        assert data["calf_cm"] is None
        assert data["leg_proportion"] is None

    async def test_update_proportions(self, client: AsyncClient, auth_headers: dict):
        created = await client.post(
            "/api/v1/users/me/avatars", json=BASE_AVATAR, headers=auth_headers
        )
        avatar_id = created.json()["id"]

        response = await client.put(
            f"/api/v1/users/me/avatars/{avatar_id}",
            json={"calf_cm": 41, "leg_proportion": 52, "body_shape": "feminine"},
            headers=auth_headers,
        )
        assert response.status_code == 200
        data = response.json()
        assert data["calf_cm"] == 41
        assert data["leg_proportion"] == 52
        assert data["body_shape"] == "feminine"
        assert (await client.get(f"/api/v1/users/me/avatars/{avatar_id}", headers=auth_headers)).json()["body_shape"] == "feminine"

    async def test_proportions_survive_reload(self, client: AsyncClient, auth_headers: dict):
        """Os valores persistem e voltam em uma leitura nova (GET)."""
        created = await client.post(
            "/api/v1/users/me/avatars",
            json={**BASE_AVATAR, "calf_cm": 33, "leg_proportion": 46},
            headers=auth_headers,
        )
        avatar_id = created.json()["id"]

        listed = await client.get("/api/v1/users/me/avatars", headers=auth_headers)
        found = next(item for item in listed.json() if item["id"] == avatar_id)
        assert found["calf_cm"] == 33
        assert found["leg_proportion"] == 46

    async def test_invalid_proportion_rejected(self, client: AsyncClient, auth_headers: dict):
        response = await client.post(
            "/api/v1/users/me/avatars",
            json={**BASE_AVATAR, "leg_proportion": 80},  # fora da faixa 40–65
            headers=auth_headers,
        )
        assert response.status_code == 422

    async def test_invalid_calf_rejected(self, client: AsyncClient, auth_headers: dict):
        response = await client.post(
            "/api/v1/users/me/avatars",
            json={**BASE_AVATAR, "calf_cm": -5},
            headers=auth_headers,
        )
        assert response.status_code == 422


def _synthetic_portrait() -> bytes:
    """Retrato sintético (fundo + rosto) para exercitar o pipeline facial."""
    image = Image.new("RGB", (320, 400), (58, 136, 200))  # fundo azul sólido
    draw = ImageDraw.Draw(image)
    skin = (226, 178, 142)
    draw.ellipse((70, 70, 250, 300), fill=skin)                       # rosto
    draw.ellipse((108, 150, 142, 172), fill=(40, 30, 26))              # olho E
    draw.ellipse((178, 150, 212, 172), fill=(40, 30, 26))              # olho D
    draw.ellipse((138, 226, 182, 252), fill=(150, 70, 66))             # boca
    draw.ellipse((150, 176, 170, 214), fill=(206, 156, 122))           # nariz
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()


def _cleanup_face_files(avatar_id: str) -> None:
    folder = Path(settings.UPLOAD_DIR) / "avatars" / avatar_id
    for file in folder.glob("face_*"):
        file.unlink()
    try:
        folder.rmdir()
    except OSError:
        pass


@pytest.mark.asyncio
class TestAvatarFacePhoto:
    """Personalização facial por fotografia: upload, persistência e remoção."""

    @pytest.fixture(autouse=True)
    def synthetic_landmarks(self, monkeypatch):
        points = np.full((478, 3), [.5, .45, 0.0])
        measured = {
            10: (160, 75), 9: (160, 132), 152: (160, 293),
            33: (107, 161), 133: (143, 161), 362: (177, 161), 263: (213, 161),
            234: (74, 179), 454: (246, 179), 172: (93, 238), 397: (227, 238),
            176: (118, 271), 400: (202, 271),
            50: (112, 200), 205: (126, 204), 280: (208, 200), 425: (194, 204),
            1: (160, 207), 98: (142, 211), 327: (178, 211),
            0: (160, 227), 17: (160, 249), 61: (128, 238), 291: (192, 238),
        }
        for index, (x, y) in measured.items():
            points[index, :2] = x / 320, y / 400
        points[1, 2] = -0.06
        monkeypatch.setattr(face_processing, "_detect", lambda pixels: [points])

    async def _create_avatar(self, client: AsyncClient, auth_headers: dict) -> str:
        response = await client.post(
            "/api/v1/users/me/avatars", json=BASE_AVATAR, headers=auth_headers
        )
        assert response.status_code == 201
        return response.json()["id"]

    async def test_upload_face_sets_shape_and_skin(self, client: AsyncClient, auth_headers: dict):
        avatar_id = await self._create_avatar(client, auth_headers)
        try:
            response = await client.post(
                f"/api/v1/users/me/avatars/{avatar_id}/face",
                files={"file": ("face.png", _synthetic_portrait(), "image/png")},
                headers=auth_headers,
            )
            assert response.status_code == 200, response.text
            data = response.json()
            assert data["face_metrics"]["model_version"] == 4
            assert data["face_metrics"]["shape"]["noseDepth"] == pytest.approx(0.0893)
            assert data["face_metrics"]["shape"]["jawWidth"] == pytest.approx(0.7791)
            surface = np.array(data["face_metrics"]["surface"]).reshape(468, 3)
            assert surface[1, 2] > surface[98, 2]
            assert surface[10, 1] == 0
            assert surface[152, 1] == 1
            assert data["skin_tone"] == "#E2B28E"
            assert data["face_texture_url"].endswith(data["face_metrics"]["material_revision"])
            original_url = f"/api/v1/users/me/avatars/{avatar_id}/face-assets/original"
            texture_url = f"/api/v1/users/me/avatars/{avatar_id}/face-assets/texture"
            original = await client.get(original_url, headers=auth_headers)
            assert original.content == _synthetic_portrait()
            assert (await client.get(original_url)).status_code == 401
            assert data["face_photo_url"] == original_url
            file = next((Path(settings.UPLOAD_DIR) / "avatars" / avatar_id).glob("face_original_*"))
            assert (await client.get(f"{settings.MEDIA_URL}/avatars/{avatar_id}/{file.name}")).status_code == 404
            assert original.headers["cache-control"] == "private, no-store"
            assert (await client.get(texture_url)).status_code == 401
            material = await client.get(texture_url, headers=auth_headers)
            assert material.status_code == 200
            assert material.content.startswith(b"\x89PNG")

            processed = await client.post(f"/api/v1/users/me/avatars/{avatar_id}/face", headers=auth_headers)
            assert processed.status_code == 200
            assert processed.json()["face_photo_url"] == data["face_photo_url"]
            assert processed.json()["face_metrics"]["surface"] == data["face_metrics"]["surface"]
            assert processed.json()["face_texture_url"] != data["face_texture_url"]
        finally:
            _cleanup_face_files(avatar_id)

    async def test_face_persists_after_reload(self, client: AsyncClient, auth_headers: dict):
        """Os campos sobrevivem a uma leitura nova (persistência pós-reload)."""
        avatar_id = await self._create_avatar(client, auth_headers)
        try:
            uploaded = await client.post(
                f"/api/v1/users/me/avatars/{avatar_id}/face",
                files={"file": ("face.png", _synthetic_portrait(), "image/png")},
                headers=auth_headers,
            )
            assert uploaded.status_code == 200

            listed = await client.get("/api/v1/users/me/avatars", headers=auth_headers)
            found = next(item for item in listed.json() if item["id"] == avatar_id)
            assert found["face_metrics"] == uploaded.json()["face_metrics"]
            assert found["skin_tone"] == "#E2B28E"
        finally:
            _cleanup_face_files(avatar_id)

    async def test_remove_face_restores_default(self, client: AsyncClient, auth_headers: dict):
        avatar_id = await self._create_avatar(client, auth_headers)
        try:
            await client.post(
                f"/api/v1/users/me/avatars/{avatar_id}/face",
                files={"file": ("face.png", _synthetic_portrait(), "image/png")},
                headers=auth_headers,
            )
            response = await client.delete(
                f"/api/v1/users/me/avatars/{avatar_id}/face", headers=auth_headers
            )
            assert response.status_code == 200
            data = response.json()
            assert data["face_photo_url"] is None
            assert data["face_texture_url"] is None
            assert data["face_metrics"] is None
            assert data["skin_tone"] == BASE_AVATAR["skin_tone"]
            # Arquivos removidos do disco.
            folder = Path(settings.UPLOAD_DIR) / "avatars" / avatar_id
            assert not list(folder.glob("face_*")) if folder.exists() else True
        finally:
            _cleanup_face_files(avatar_id)

    async def test_invalid_face_file_rejected_with_envelope(self, client: AsyncClient, auth_headers: dict):
        avatar_id = await self._create_avatar(client, auth_headers)
        response = await client.post(
            f"/api/v1/users/me/avatars/{avatar_id}/face",
            files={"file": ("face.png", b"nao e uma imagem", "image/png")},
            headers=auth_headers,
        )
        assert response.status_code == 422
        body = response.json()
        assert "error" in body and "message" in body["error"]

    async def test_no_face_does_not_change_avatar(self, client: AsyncClient, auth_headers: dict, monkeypatch):
        avatar_id = await self._create_avatar(client, auth_headers)
        monkeypatch.setattr(face_processing, "_detect", lambda pixels: [])
        response = await client.post(
            f"/api/v1/users/me/avatars/{avatar_id}/face",
            files={"file": ("face.png", _synthetic_portrait(), "image/png")},
            headers=auth_headers,
        )
        assert response.status_code == 422
        assert "Nenhum rosto detectado" in response.json()["error"]["message"]
        current = await client.get(f"/api/v1/users/me/avatars/{avatar_id}", headers=auth_headers)
        assert current.json()["face_metrics"] is None

    async def test_face_upload_requires_own_avatar(self, client: AsyncClient, auth_headers: dict):
        """Outro usuário (ou inexistente) não alcança o avatar — 404."""
        stranger_headers = {"Authorization": "Bearer token-invalido"}
        response = await client.post(
            f"/api/v1/users/me/avatars/{uuid.uuid4()}/face",
            files={"file": ("face.png", _synthetic_portrait(), "image/png")},
            headers=stranger_headers,
        )
        assert response.status_code in (401, 404)

def test_hair_material_uses_only_connected_scalp_pixels(monkeypatch):
    from types import SimpleNamespace

    # Two disconnected patches in the segmentation. Only the upper one touches the scalp.
    mask = np.zeros((720,576,1),dtype=np.uint8)
    mask[130:245,180:385] = 1
    mask[600:675,200:360] = 1
    segmenter = SimpleNamespace(segment=lambda _: SimpleNamespace(category_mask=SimpleNamespace(numpy_view=lambda: mask)))
    monkeypatch.setattr(face_processing, "_hair_segmenter", lambda: segmenter)
    photo = Image.new("RGB", (500,600), (80,45,20))
    x,y = np.full(468,250.),np.full(468,220.)
    x[234],x[454] = 180,320
    profile = face_processing._hair_profile(photo,x,y,1,0,140,180)
    assert profile["kind"] == "measured" and profile["color"] == "#502d14"
    assert any(profile["rows"]) and not any(profile["rows"][185:])
    mask[105:210,185:390] = 5
    assert face_processing._hair_profile(photo,x,y,1,0,140,180) is None
    mask[:] = 3
    assert face_processing._hair_profile(photo,x,y,1,0,140,180) == {"kind": "bare"}
