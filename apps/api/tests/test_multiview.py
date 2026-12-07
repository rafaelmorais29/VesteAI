"""Reconstrução multi-ângulo: whitelist de ângulos, atlas por quadrantes,
estados persistidos e preservação das fotos originais em caso de falha."""

import io
import json

import pytest
from httpx import AsyncClient
from PIL import Image, ImageDraw

from src.api.v1.garments import ALLOWED_ANGLES
from src.core.config import settings
from src.services import image_processing


def _image_bytes(color: tuple[int, int, int], size: tuple[int, int] = (200, 260)) -> bytes:
    """Gera uma foto JPEG sintética de cor sólida (fundo legível por Pillow)."""
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, "JPEG", quality=85)
    return buffer.getvalue()


async def _create_garment(client: AsyncClient, headers: dict, **overrides) -> dict:
    payload = {
        "name": "Camisa multi-ângulo",
        "category": "tops",
        "primary_color": "azul",
    }
    payload.update(overrides)
    response = await client.post("/api/v1/garments", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


async def _upload(
    client: AsyncClient,
    headers: dict,
    garment_id: str,
    angle: str,
    color: tuple[int, int, int] = (30, 80, 200),
):
    return await client.post(
        f"/api/v1/garments/{garment_id}/images",
        headers=headers,
        data={"angle": angle, "is_primary": "true" if angle == "front" else "false"},
        files={"file": (f"{angle}.jpg", _image_bytes(color), "image/jpeg")},
    )


@pytest.fixture
def upload_dir(tmp_path, monkeypatch):
    """Redireciona os uploads para um diretório temporário do teste."""
    target = tmp_path / "media"
    target.mkdir()
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(target))
    return target


async def test_batch_upload_preserves_original_bytes_and_rolls_back_invalid_photo(
    client: AsyncClient, auth_headers: dict, upload_dir,
):
    metadata = json.dumps({"name": "Camisa com etiqueta", "category": "tops", "cut": "reta"})
    original = _image_bytes((30, 80, 200))
    photos = [
        ("photos", ("frente.jpg", original, "image/jpeg")),
        ("photos", ("costas.jpg", b"arquivo incompleto", "image/jpeg")),
    ]
    data = {"metadata": metadata, "angles": ["front", "back"]}
    rejected = await client.post("/api/v1/garments/with-photos", headers=auth_headers, data=data, files=photos)
    assert rejected.status_code == 415, rejected.text
    assert not list(upload_dir.rglob("*.jpg"))
    wardrobe = await client.get("/api/v1/garments", headers=auth_headers)
    assert wardrobe.json()["data"] == []

    photos[1] = ("photos", ("costas.jpg", _image_bytes((52, 83, 110)), "image/jpeg"))
    saved = await client.post("/api/v1/garments/with-photos", headers=auth_headers, data=data, files=photos)
    assert saved.status_code == 201, saved.text
    garment = saved.json()
    assert garment["cut"] == "reta"
    assert garment["asset"]["provider"] == "local-color"
    assert {image["angle"] for image in garment["images"]} == {"front", "back"}
    front = next(image for image in garment["images"] if image["is_primary"])
    assert front["angle"] == "front"
    url = f"/api/v1/garments/{garment['id']}/images/{front['id']}/original"
    response = await client.get(url, headers=auth_headers)
    assert response.status_code == 200
    assert response.content == original
    assert (await client.get(url)).status_code == 401


def _shirt_photo(long_sleeves: bool) -> Image.Image:
    image = Image.new("RGB", (200, 224), "#F3EEE6")
    cuff = 183 if long_sleeves else 91
    ImageDraw.Draw(image).polygon(
        [(70, 34), (130, 34), (182, cuff - 6), (164, cuff), (129, 92),
         (130, 195), (70, 195), (71, 92), (36, cuff), (18, cuff - 6)],
        fill="#34678F",
    )
    return image


async def test_upload_recognizes_short_sleeves_and_never_replaces_manual_style(client, auth_headers, upload_dir):
    metadata = json.dumps({"name": "Camisa azul", "category": "tops", "measurements": {"sleeve_style": "elbow"}})
    image = _shirt_photo(False)
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    response = await client.post("/api/v1/garments/with-photos", headers=auth_headers,
        data={"metadata": metadata, "angles": ["front"]},
        files=[("photos", ("frente.png", buffer.getvalue(), "image/png"))])
    assert response.status_code == 201, response.text
    measurements = response.json()["measurements"]
    assert response.json()["asset"]["provider"] == "local-fabric"
    assert measurements["photo_fit"]["left_sleeve_color"]
    assert measurements["photo_fit"]["length_to_width"] > 1.2
    assert measurements["photo_sleeve_style"] == "short"
    assert measurements["sleeve_style"] == "elbow"
    assert image_processing.analyze_picture(_shirt_photo(True))["sleeve_style"] == "long"


def test_top_panel_keeps_print_and_excludes_the_background_and_neck_opening():
    background = (238, 204, 148)
    cloth = (25, 66, 100)
    image = Image.new("RGB", (260, 245), background)
    draw = ImageDraw.Draw(image)
    draw.polygon([(88, 22), (109, 22), (130, 65), (151, 22), (172, 22),
                  (230, 65), (209, 94), (172, 78), (183, 213), (77, 213),
                  (88, 78), (51, 94), (30, 65)], fill=cloth)
    draw.rectangle((104, 99, 153, 116), fill=(208, 52, 50))
    cutout, removed = image_processing.remove_background(image)
    assert removed
    fit = image_processing.upper_photo_fit(cutout)
    assert fit and fit["neckline"] == "v"
    assert fit["hem_to_chest"] >= 1
    panel = image_processing.fabric_panel(cutout, torso=True)
    assert panel and panel.mode == "RGB"
    colors = set(panel.getdata())
    assert background not in colors
    assert cloth in colors
    assert (208, 52, 50) in colors


class TestAngleWhitelist:
    """A API recusa rótulos de ângulo fora da lista fechada (nada é classificado
    silenciosamente num ângulo que o provador não conhece)."""

    async def test_rejects_unknown_angle(self, client: AsyncClient, auth_headers: dict, upload_dir):
        garment = await _create_garment(client, auth_headers)
        response = await _upload(client, auth_headers, garment["id"], "diagonal-45")
        assert response.status_code == 422
        assert "diagonal-45" in response.json()["error"]["message"]

    async def test_accepts_every_allowed_angle(
        self, client: AsyncClient, auth_headers: dict, upload_dir
    ):
        garment = await _create_garment(client, auth_headers)
        for angle in sorted(ALLOWED_ANGLES):
            response = await _upload(client, auth_headers, garment["id"], angle)
            assert response.status_code == 201, (angle, response.text)
            assert response.json()["angle"] == angle

    async def test_patch_rejects_unknown_angle(
        self, client: AsyncClient, auth_headers: dict, upload_dir
    ):
        garment = await _create_garment(client, auth_headers)
        created = await _upload(client, auth_headers, garment["id"], "front")
        image_id = created.json()["id"]
        response = await client.patch(
            f"/api/v1/garments/{garment['id']}/images/{image_id}",
            headers=auth_headers,
            data={"angle": "cima"},
        )
        assert response.status_code == 422


class TestCoverageStates:
    """Estados persistidos: limited quando faltam ângulos essenciais, completed
    quando estão todos, incomplete_photos quando só há detalhes."""

    async def test_front_only_is_limited(self, client: AsyncClient, auth_headers: dict, upload_dir):
        garment = await _create_garment(client, auth_headers)
        response = await _upload(client, auth_headers, garment["id"], "front")
        assert response.status_code == 201
        detail = await client.get(f"/api/v1/garments/{garment['id']}", headers=auth_headers)
        body = detail.json()
        assert body["asset_status"] == "limited"
        assert body["asset"] is not None  # textura real existe, mesmo parcial

    async def test_all_four_angles_is_completed(
        self, client: AsyncClient, auth_headers: dict, upload_dir
    ):
        garment = await _create_garment(client, auth_headers)
        for angle in ("front", "back", "left", "right"):
            assert (await _upload(client, auth_headers, garment["id"], angle)).status_code == 201
        detail = await client.get(f"/api/v1/garments/{garment['id']}", headers=auth_headers)
        body = detail.json()
        assert body["asset_status"] == "completed"
        # A textura lista de qual ângulo veio cada foto (proveniência).
        assert len(body["asset"]["textures"]) == 4

    async def test_detail_only_is_incomplete(
        self, client: AsyncClient, auth_headers: dict, upload_dir
    ):
        garment = await _create_garment(client, auth_headers)
        response = await _upload(client, auth_headers, garment["id"], "detail")
        assert response.status_code == 201
        detail = await client.get(f"/api/v1/garments/{garment['id']}", headers=auth_headers)
        body = detail.json()
        # Só há foto de detalhe: nenhum lado da peça, logo sem textura — mas
        # não é falha de processamento.
        assert body["asset_status"] == "incomplete_photos"
        assert body["asset"] is None

    async def test_missing_angles_reflect_category_requirements(
        self, client: AsyncClient, auth_headers: dict, upload_dir
    ):
        # headwear exige apenas front + back.
        garment = await _create_garment(client, auth_headers, category="headwear")
        for angle in ("front", "back"):
            assert (await _upload(client, auth_headers, garment["id"], angle)).status_code == 201
        detail = await client.get(f"/api/v1/garments/{garment['id']}", headers=auth_headers)
        assert detail.json()["asset_status"] == "completed"

    def test_coverage_matrix_matches_frontend_requirements(self):
        """Os ângulos essenciais por categoria casam com o mapa do frontend."""
        cases = [
            ("tops", {"back", "left", "right"}),
            ("footwear", {"back", "left", "right"}),
            ("bags", {"back", "left", "right"}),
            ("eyewear", {"left", "right"}),
            ("headwear", {"back"}),
            ("jewelry", set()),
            ("accessories", set()),
            ("other", set()),
        ]
        for category, expected_missing in cases:
            status, missing, _ = image_processing.evaluate_photo_coverage(category, ["front"])
            if not expected_missing:
                assert status == "completed", category
            else:
                assert status == "limited", category
                assert set(missing) == expected_missing, category


class TestAtlasQuadrants:
    """Cada quadrante do atlas usa a foto do próprio ângulo — nunca a frontal
    esticada em todas as faces.

    Layout do atlas (u cresce da esquerda para a direita): back em u=0,
    left em u=0.25, front em u=0.5, right em u=0.75.
    """

    def test_quadrants_use_own_photos(self):
        # Cores distintas por ângulo: frente vermelha, direita verde, costas
        # azul, esquerda amarela.
        views = {
            "front": Image.new("RGB", (120, 160), (200, 30, 30)),
            "right": Image.new("RGB", (120, 160), (30, 200, 30)),
            "back": Image.new("RGB", (120, 160), (30, 30, 200)),
            "left": Image.new("RGB", (120, 160), (200, 200, 30)),
        }
        atlas = image_processing.build_texture_atlas(views)
        width, height = atlas.size

        # Cada lateral é dominada pela própria foto do lado em Toda a altura
        # (a emenda com a vista vizinha ocupa só uma faixa estreita da borda).
        samples = {
            "front": (int(width * 0.50), height // 2),
            "right": (int(width * 0.75), height // 2),
            "back": (int(width * 0.005), height // 2),
            "left": (int(width * 0.25), height // 2),
        }
        for angle, (x, y) in samples.items():
            base = views[angle].getpixel((60, 80))
            pixel = atlas.getpixel((x, y))
            for base_channel, pixel_channel in zip(base, pixel):
                assert abs(base_channel - pixel_channel) < 40, (
                    f"quadrante {angle}: {pixel} não bate com a foto {base}"
                )

    def test_missing_back_uses_blurred_front_not_blank(self):
        """Sem foto de costas, o quadrante traseiro é a frente desfocada —
        cor preservada, nunca um vazio inventado."""
        views = {"front": Image.new("RGB", (120, 160), (180, 60, 60))}
        atlas = image_processing.build_texture_atlas(views)
        pixel = atlas.getpixel((10, atlas.size[1] // 2))
        # Desfoque da frente: mesma família de cor, com folga para interpolação.
        assert abs(pixel[0] - 180) < 50
        assert abs(pixel[1] - 60) < 50

    def test_single_side_photo_fills_both_lateral_quadrants(self):
        """Uma única foto lateral cobre os dois lados (regra documentada)."""
        views = {
            "front": Image.new("RGB", (120, 160), (200, 30, 30)),
            "side": Image.new("RGB", (120, 160), (30, 30, 200)),
        }
        atlas = image_processing.build_texture_atlas(views)
        width, height = atlas.size
        left_pixel = atlas.getpixel((int(width * 0.25), height - 10))
        right_pixel = atlas.getpixel((int(width * 0.75), height - 10))
        for pixel in (left_pixel, right_pixel):
            assert abs(pixel[2] - 200) < 40  # azul da foto lateral


class TestAtlasIntegrity:
    """Correções do pipeline: recorte RGBA preservado, costas sem espelhar,
    encaixe que nunca corta a peça."""

    def test_back_photo_is_not_mirrored(self):
        """A foto de costas entra direita: no cilindro o u já inverte ao
        observar de trás, então um logotipo/estampa fica legível."""
        back = Image.new("RGB", (120, 160), (30, 30, 200))
        # Metade esquerda vermelha, metade direita verde (assimetria marcada).
        for x in range(60):
            for y in range(160):
                back.putpixel((x, y), (200, 30, 30))
        for x in range(60, 120):
            for y in range(160):
                back.putpixel((x, y), (30, 200, 30))
        atlas = image_processing.build_texture_atlas({"back": back})
        width, height = atlas.size

        # Slot de costas ocupa x < width/8 e x > 7*width/8 (wrap em u=0).
        # Sem espelhar: metade esquerda da foto (vermelha) fica à esquerda do
        # slot (perto de x = 7*width/8) e a direita (verde) em x pequeno.
        left_half = atlas.getpixel((int(width * 0.89), height // 2))
        right_half = atlas.getpixel((int(width * 0.03), height // 2))
        assert left_half[0] > 150 and left_half[1] < 100, left_half
        assert right_half[1] > 150 and right_half[0] < 100, right_half

    def test_cutout_background_is_not_baked_into_atlas(self):
        """O recorte RGBA vira textura sem o fundo branco da foto de produto:
        o transparente é composto sobre a cor derivada da própria peça."""
        cutout = Image.new("RGBA", (120, 160), (255, 255, 255, 0))
        for x in range(30, 90):
            for y in range(20, 140):
                cutout.putpixel((x, y), (30, 60, 180, 255))  # peça azul
        atlas = image_processing.build_texture_atlas({"front": cutout})
        width, height = atlas.size

        # Canto do slot frontal (u ~0.38): era fundo transparente da foto.
        corner = atlas.getpixel((int(width * 0.38), 4))
        assert corner[2] > 100, corner  # herda a azul da peça, não branco
        assert not (corner[0] > 230 and corner[1] > 230 and corner[2] > 230), corner

    def test_place_view_never_crops_content(self):
        """A peça inteira cabe no slot: marcadores das bordas da foto
        sobrevivem ao encaixe (contain + extensão de bordas)."""
        photo = Image.new("RGB", (200, 80), (120, 120, 120))
        for x in range(8):
            for y in range(80):
                photo.putpixel((x, y), (255, 0, 0))  # marcador esquerdo
        for x in range(192, 200):
            for y in range(80):
                photo.putpixel((x, y), (0, 255, 0))  # marcador direito

        placed = image_processing._place_view(photo, 512, 1024)
        found_red = found_green = False
        for y in range(0, 1024, 8):
            for x in range(0, 512, 8):
                r, g, b = placed.getpixel((x, y))
                if r > 200 and g < 80:
                    found_red = True
                if g > 200 and r < 80:
                    found_green = True
        assert found_red and found_green  # nenhum lado descartado por corte

    def test_side_slot_keeps_side_photo_scale(self):
        """A lateral mantém a foto lateral na escala certa (o antigo _stitch
        esmagava a imagem inteira dentro de cada banda ~8x na vertical)."""
        # Foto lateral com listra grossa no meio e finas nas bordas.
        side = Image.new("RGB", (120, 160), (240, 240, 240))
        for y in range(70, 90):
            for x in range(120):
                side.putpixel((x, y), (20, 40, 160))
        atlas = image_processing.build_texture_atlas(
            {
                "front": Image.new("RGB", (120, 160), (200, 30, 30)),
                "side": side,
            }
        )
        width, height = atlas.size
        # No centro do quadrante direito, a listra grossa deve aparecer
        # exatamente uma vez numa varredura vertical (não ~8 repetições).
        x = int(width * 0.75)
        stripe_rows = 0
        inside = False
        for y in range(height):
            r, g, b = atlas.getpixel((x, y))
            is_stripe = b > 120 and r < 100
            if is_stripe and not inside:
                stripe_rows += 1
                inside = True
            elif not is_stripe:
                inside = False
        assert stripe_rows == 1, f"listra repetida {stripe_rows}x na lateral"


class TestFailurePreservesFiles:
    """Falha no processamento preserva as fotos originais e permite retry."""

    async def test_failed_status_keeps_images_and_retry_works(
        self, client: AsyncClient, auth_headers: dict, upload_dir, monkeypatch
    ):
        garment = await _create_garment(client, auth_headers)
        assert (await _upload(client, auth_headers, garment["id"], "front")).status_code == 201
        assert (await _upload(client, auth_headers, garment["id"], "back")).status_code == 201

        folder = upload_dir / "garments" / garment["id"]
        original_files = sorted(p.name for p in folder.glob("*.jpg"))
        assert original_files  # fotos no disco antes da falha

        # Simula falha do processamento de imagem.
        original_build = image_processing.build_texture_atlas

        def boom(*args, **kwargs):
            raise RuntimeError("falha simulada")

        monkeypatch.setattr(image_processing, "build_texture_atlas", boom)
        response = await client.post(
            f"/api/v1/garments/{garment['id']}/reprocess", headers=auth_headers
        )
        assert response.status_code == 200

        detail = await client.get(f"/api/v1/garments/{garment['id']}", headers=auth_headers)
        body = detail.json()
        assert body["asset_status"] == "failed"
        assert body["asset"]["status"] == "failed"
        # As fotos originais continuam no disco e anexadas à peça.
        assert sorted(p.name for p in folder.glob("*.jpg")) == original_files
        assert len(body["images"]) == 2

        # Retry com o processamento restaurado recupera a peça.
        monkeypatch.setattr(image_processing, "build_texture_atlas", original_build)
        response = await client.post(
            f"/api/v1/garments/{garment['id']}/reprocess", headers=auth_headers
        )
        assert response.status_code == 200
        detail = await client.get(f"/api/v1/garments/{garment['id']}", headers=auth_headers)
        assert detail.json()["asset_status"] == "limited"  # front+back, faltam laterais
