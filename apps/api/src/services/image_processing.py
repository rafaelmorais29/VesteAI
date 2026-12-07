"""Processamento local das fotos das peças (Pillow).

Todo resultado aqui é medido sobre os pixels realmente enviados: paleta,
proporção e recorte do fundo. Nenhum modelo de linguagem participa deste
processo — a categoria da peça continua sendo informada por quem cadastrou, e
a aparência do provador deriva da fotografia original, não de uma descrição.

O artefato principal é o **atlas cilíndrico**: a foto frontal projetada na
frente da geometria (u = 0.5) e as demais regiões preenchidas com a própria
cor medida na peça. Uma única foto frontal não revela as costas da peça. Quando
o usuário envia a foto de costas, ela é usada de verdade na região traseira.
"""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

# Largura do atlas: u percorre toda a circunferência da peça. O material no
# frontend usa texture.offset.x = 0.5, então a frente cai exatamente no meio.
ATLAS_WIDTH = 2048
ATLAS_HEIGHT = 1024

# Nome aproximado em pt-BR para as cores que aparecem em fotos de roupa.
NAMED_COLORS: Sequence[Tuple[str, Tuple[int, int, int]]] = (
    ("branco", (255, 255, 255)),
    ("off white", (245, 243, 236)),
    ("creme", (240, 226, 198)),
    ("bege", (222, 202, 168)),
    ("cinza claro", (196, 196, 196)),
    ("cinza", (140, 140, 140)),
    ("cinza escuro", (90, 90, 94)),
    ("preto", (22, 22, 24)),
    ("marrom", (110, 74, 48)),
    ("caramelo", (176, 116, 68)),
    ("cru", (214, 196, 160)),
    ("rosa", (232, 168, 176)),
    ("vermelho", (198, 48, 56)),
    ("bordô", (120, 28, 44)),
    ("laranja", (226, 130, 54)),
    ("amarelo", (240, 208, 84)),
    ("verde", (86, 138, 92)),
    ("verde escuro", (44, 82, 62)),
    ("azul claro", (140, 184, 224)),
    ("azul", (58, 100, 168)),
    ("azul marinho", (38, 52, 88)),
    ("roxo", (118, 82, 168)),
    ("violeta", (150, 108, 196)),
    ("amarelo ouro", (214, 168, 66)),
    ("sálvia", (150, 168, 138)),
    ("sobrepujo", (150, 120, 110)),
)


def color_name(rgb: Sequence[int]) -> Tuple[str, str]:
    """Aproxima um RGB em um nome comum em pt-BR (mais o hex original)."""
    r, g, b = (int(rgb[0]), int(rgb[1]), int(rgb[2]))
    best_name, best_distance = "cinza", float("inf")
    for name, reference in NAMED_COLORS:
        distance = (
            (r - reference[0]) ** 2 + (g - reference[1]) ** 2 + (b - reference[2]) ** 2
        )
        if distance < best_distance:
            best_name, best_distance = name, distance
    return best_name, f"#{r:02x}{g:02x}{b:02x}"


def _as_rgb(picture: Image.Image) -> Image.Image:
    """Normaliza para RGB aplicando a orientação EXIF (fotos de celular)."""
    oriented = ImageOps.exif_transpose(picture)
    return oriented.convert("RGB")


def _open(path: Path) -> Image.Image:
    with Image.open(path) as handle:
        handle.load()
        return _as_rgb(handle)


def load_view_picture(path: Path) -> Optional[Image.Image]:
    """Lê uma foto de vista preservando o alfa quando ela existe.

    O recorte processado (`*_cut.png`) vem RGBA com o fundo transparente e o
    bbox já ajustado à peça. Converter para RGB aqui jogaria fora a máscara e
    devolveria os pixels do fundo ao atlas — exatamente o defeito que colocava
    o branco da foto de produto em cima da roupa 3D.
    """
    try:
        with Image.open(path) as handle:
            handle.load()
            oriented = ImageOps.exif_transpose(handle)
            if oriented.mode in ("RGBA", "LA", "P"):
                return oriented.convert("RGBA")
            return oriented.convert("RGB")
    except Exception:  # noqa: BLE001 - arquivo ausente/corrompido: sinalizar falha
        return None


def dominant_colors(picture: Image.Image, count: int = 5) -> List[dict]:
    """Paleta real por quantização, ordenada pela área que ocupa.

    Recortes RGBA são quantizados com Fast Octree (o único método que aceita
    alfa) e as cores do fundo transparente são descartadas do cálculo.
    """
    sample = picture.copy()
    sample.thumbnail((320, 320))

    has_alpha = sample.mode in ("RGBA", "LA") or "transparency" in sample.info
    if has_alpha:
        quantized = sample.convert("RGBA").quantize(
            colors=count, method=Image.Quantize.FASTOCTREE
        )
        palette = quantized.getpalette("RGBA") or []
        step = 4
    else:
        quantized = sample.convert("RGB").quantize(
            colors=count, method=Image.Quantize.MEDIANCUT
        )
        palette = quantized.getpalette("RGB") or []
        step = 3

    histogram = quantized.getcolors(maxcolors=count) or []

    entries: List[Tuple[int, Tuple[int, int, int]]] = []
    visible_total = 0
    for times, index in sorted(histogram, key=lambda item: item[0], reverse=True):
        chunk = palette[index * step : index * step + step]
        if len(chunk) < 3:
            continue
        if has_alpha and (len(chunk) < 4 or chunk[3] < 128):
            continue  # pixels removidos junto com o fundo
        visible_total += times
        entries.append((times, (chunk[0], chunk[1], chunk[2])))

    if not visible_total:
        return []

    colors: List[dict] = []
    for times, rgb in entries:
        name, hex_value = color_name(rgb)
        colors.append(
            {
                "name": name,
                "hex": hex_value,
                "share": round(times / visible_total, 4),
            }
        )
    return colors


def remove_background(
    picture: Image.Image, tolerance: int = 42
) -> Tuple[Image.Image, bool]:
    """Recorta o fundo a partir das bordas, quando ele é razoavelmente uniforme.

    Devolve (RGBA com transparência, True) quando a remoção aconteceu de fato;
    caso contrário devolve a imagem original em RGB e False — nunca forçamos um
    recorte que apagaria a própria peça.
    """
    rgb = _as_rgb(picture)
    marker = (255, 0, 254)
    work = rgb.copy()
    width, height = work.size

    seeds = (
        (0, 0),
        (width - 1, 0),
        (0, height - 1),
        (width - 1, height - 1),
        (width // 2, 0),
        (width // 2, height - 1),
        (0, height // 2),
        (width - 1, height // 2),
    )
    for seed in seeds:
        try:
            ImageDraw.floodfill(work, seed, marker, thresh=tolerance)
        except (ValueError, IndexError):
            continue

    # Pixels que terminaram iguais ao marcador = fundo preenchido.
    diff = ImageChops.difference(work, Image.new("RGB", rgb.size, marker))
    background_mask = diff.convert("L").point(lambda value: 255 if value == 0 else 0)

    background_pixels = background_mask.histogram()[255]
    removed_ratio = background_pixels / (width * height)
    if removed_ratio <= 0.02 or removed_ratio >= 0.92:
        # Quase nada foi removido (fundo fotográfico) ou quase tudo foi
        # (peça monocromática igual ao fundo): manter a foto como está.
        return rgb, False

    alpha = ImageChops.invert(background_mask)
    # Suaviza o serrilhado da borda sem encolher a peça.
    smoothed = alpha.filter(ImageFilter.MedianFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    alpha = ImageChops.darker(alpha, smoothed)

    cutout = rgb.copy()
    cutout.putalpha(alpha)

    box = alpha.getbbox()
    if box:
        cutout = cutout.crop(box)
    return cutout, True


def analyze_picture(picture: Image.Image) -> dict:
    """Mede a foto enviada: proporção, paleta e resultado do recorte."""
    rgb = _as_rgb(picture)
    if picture.mode == "RGBA" and picture.getchannel("A").getextrema()[0] < 255:
        cutout, removed = _content_crop(picture), True
    else:
        cutout, removed = remove_background(rgb)

    colors = dominant_colors(cutout if removed else rgb)
    outline = upper_outline(cutout) if removed else None
    return {
        "width": rgb.width,
        "height": rgb.height,
        "aspect_ratio": round(rgb.width / rgb.height, 4) if rgb.height else None,
        "palette": colors,
        "dominant_color": colors[0] if colors else None,
        "sleeve_style": outline[0] if outline else None,
        "background_removed": removed,
        "method": "pilha local (Pillow) — sem modelo externo",
    }


def upper_outline(picture: Image.Image) -> tuple[str, float, float] | None:
    """Measure both sleeves of a flat garment with a usable foreground mask."""
    if picture.mode != "RGBA":
        return None
    alpha = picture.getchannel("A")
    bounds = alpha.point(lambda value: 255 if value >= 160 else 0).getbbox()
    if bounds is None:
        return None
    size = 128
    mask = np.asarray(alpha.crop(bounds).resize((size, size))) >= 160
    center = size // 2
    torso = []
    for row in mask[70:115]:
        if not row[center]:
            continue
        left = np.flatnonzero(~row[:center])
        right = np.flatnonzero(~row[center:])
        torso.append((left[-1] + 1 if len(left) else 0, center + right[0] if len(right) else size))
    if len(torso) < 25:
        return None
    left, right = np.median(torso, axis=0).astype(int)
    if not (size * .29 < right - left < size * .81 and left >= 12 and right <= size - 12):
        return None
    ends = []
    for sleeve in (mask[:, :left - 5], mask[:, right + 5:]):
        rows = np.flatnonzero(sleeve.sum(axis=1) >= 5)
        if len(rows) < 11 or rows[0] > size * .57:
            return None
        ends.append(float(np.quantile(rows, .94)) / size)
    if abs(ends[0] - ends[1]) > .14:
        return None
    end = sum(ends) / 2
    if end < .53:
        style = "short"
    elif end < .68:
        style = "elbow"
    elif end >= .72:
        style = "long"
    else:
        return None
    return style, left / size, right / size


def upper_photo_fit(picture: Image.Image) -> dict | None:
    """Extract dimensionless proportions from the front of an isolated top."""
    outline = upper_outline(picture)
    if not outline:
        return None
    _, left, right = outline
    content = _content_crop(picture)
    mask = np.asarray(content.getchannel("A").resize((128, 128))) >= 160
    center = round((left + right) * 64)

    def span_at(start: int, end: int) -> float:
        widths = []
        for row in mask[start:end]:
            if row[center]:
                gaps = np.flatnonzero(~row)
                a = max(gaps[gaps < center], default=-1)
                b = min(gaps[gaps > center], default=128)
                widths.append(b - a - 1)
        return float(np.median(widths)) if widths else (right - left) * 128

    chest = (right - left) * 128
    center_rows = np.flatnonzero(mask[:, center:center + 1].any(axis=1))
    shoulders = np.flatnonzero(mask[:, max(0, round(left * 128) + 5)])
    depth = int(center_rows[0]) - int(shoulders[0]) if len(center_rows) and len(shoulders) else 0
    neckline = "crew"
    if 7 <= depth <= 37:
        upper_gap = np.flatnonzero(mask[max(0, int(center_rows[0]) - depth // 2), center:])
        tip_gap = np.flatnonzero(mask[max(0, int(center_rows[0]) - depth // 5), center:])
        if len(upper_gap) and len(tip_gap) and 0 < upper_gap[0] < chest * .3:
            neckline = "v" if tip_gap[0] <= upper_gap[0] * .67 else "round"

    left_end, right_start = round(left * 128) - 5, round(right * 128) + 5
    outside = np.concatenate((mask[:, :left_end], mask[:, right_start:]), axis=1)
    ends = np.flatnonzero(outside.sum(axis=1) >= 10)
    sleeve_end = float(np.quantile(ends, .94)) / 128 if len(ends) else .35

    reduced = np.dstack((np.asarray(content.convert("RGB").resize((128, 128), Image.Resampling.LANCZOS)),
                         np.asarray(content.getchannel("A").resize((128, 128), Image.Resampling.LANCZOS))))
    def sleeve_color(region: np.ndarray) -> str | None:
        fabric = region[region[..., 3] >= 222, :3]
        if len(fabric) < 100:
            return None
        return "#" + "".join(f"{int(channel):02X}" for channel in np.median(fabric, axis=0))

    def sleeve_bands(region):
        # Follow a narrow strip of each sleeve from shoulder to cuff. Align each
        # column to its own hem before taking the median so slanted piping survives.
        traces = []
        for column in range(region.shape[1] // 3, 3 * region.shape[1] // 4):
            strip = region[:, column]
            rows = np.flatnonzero(strip[:, 3] > 224)
            if len(rows) < 12:
                continue
            indices = np.rint(np.linspace(rows[1], rows[-2], 64)).astype(int)
            # Light piping can connect to the light backdrop and lose alpha.
            # Allow a narrow interior gap bounded by verified sleeve pixels.
            if np.mean(strip[indices, 3] > 205) >= .84:
                traces.append(strip[indices, :3])
        if not traces:
            return None
        colors = np.asarray(traces)
        bands = np.median(colors, axis=0)
        # A stripe crosses different columns at different heights. Retain
        # the actual trace whose stripe sits nearest its median position.
        luminance = colors @ np.array([.2126, .7152, .0722])
        contrast = np.abs(luminance - np.median(luminance, axis=1)[:, None])
        peaks = contrast[:, 4:-4].argmax(axis=1) + 4
        strong = np.flatnonzero(contrast[np.arange(len(peaks)), peaks] >= 45)
        if len(strong) >= max(3, len(traces) * .65):
            center = np.median(peaks[strong])
            representative = strong[np.argmin(np.abs(peaks[strong] - center))]
            bands = colors[representative]
        return bands.astype(np.uint8).tobytes().hex()

    return {
        "left_sleeve_bands": sleeve_bands(reduced[:, :left_end]),
        "right_sleeve_bands": sleeve_bands(reduced[:, right_start:][:, ::-1]),
        "length_to_width": round(float(np.clip(content.height / (content.width * (right - left)), .65, 2.4)), 3),
        "waist_to_chest": round(float(np.clip(span_at(81, 96) / chest, .65, 1.35)), 3),
        "hem_to_chest": round(float(np.clip(span_at(105, 120) / chest, .65, 1.45)), 3),
        "sleeve_end": round(sleeve_end, 3),
        "neckline": neckline,
        "neck_depth": round(max(0, min(depth / 128, .29)), 3),
        "left_sleeve_color": sleeve_color(reduced[:, :left_end]),
        "right_sleeve_color": sleeve_color(reduced[:, right_start:]),
    }


def fabric_panel(picture: Image.Image, torso: bool) -> Image.Image | None:
    """Sample fabric within the foreground, without projecting its outline."""
    if picture.mode != "RGBA":
        return None
    content = _content_crop(picture)
    outline = upper_outline(content) if torso else None
    if torso and not outline:
        return None
    original_width = content.width
    if outline:
        _, left, right = outline
        content = content.crop((round(left * original_width), 0, round(right * original_width), content.height))
    content.thumbnail((512, 1024), Image.Resampling.LANCZOS)
    pixels = np.asarray(content)
    opaque = np.asarray(content.getchannel("A").filter(ImageFilter.MinFilter(3))) >= 215
    if opaque.mean() < .48 or picture.getchannel("A").getextrema()[0] > 30:
        return None
    panel = np.empty(pixels.shape[:2] + (3,), dtype=np.uint8)
    panel[:] = _fill_color(content)
    for y, mask in enumerate(opaque):
        inside = np.flatnonzero(mask)
        if len(inside) < content.width * .35:
            continue
        # Carry each real row to the panel edges without printing the sides
        # of the garment, its outline, or the background at the neckline.
        row = pixels[y, :, :3]
        panel[y, mask] = row[mask]
        panel[y, :inside[0]] = row[inside[0]]
        panel[y, inside[-1] + 1:] = row[inside[-1]]
    if outline:
        height, width = opaque.shape
        if opaque[:max(2, height // 16), width // 2].any():
            # Replace only the inside back-neck triangle with neighbouring
            # cloth. Keep chest coordinates fixed, including logos near the collar.
            for row in range(round(height * .15)):
                t = row / (height * .15)
                radius = round(width * .21 * (1 - t * t))
                center = width // 2
                if radius > 0:
                    left, right = center - radius, center + radius
                    panel[row, left:right] = np.linspace(panel[row, left - 1], panel[row, right],
                                                         right - left)
    return Image.fromarray(panel)


def _content_crop(view: Image.Image) -> Image.Image:
    """Recorta ao conteudo da peca quando a vista tem alfa (recorte processado)."""
    if view.mode in ("RGBA", "LA"):
        bbox = view.convert("RGBA").split()[-1].getbbox()
        if bbox:
            return view.crop(bbox)
    return view


def _fill_color(content: Image.Image) -> Tuple[int, int, int]:
    """Cor de preenchimento derivada da propria peca (borda realmente visivel).

    Nunca e branco puro inventado: sai dos pixels realmente enviados. Uma peca
    preta ganha preto; uma listrada ganha a media das listras da borda.

    A borda EXATA do bbox fica com alpha baixo (o blur do recorte forma um halo
    translucido de ~2 px), entao amostra uma faixa interna de cada borda — a
    propria peca — e cai na media global dos pixels opacos antes de recorrer ao
    cinza neutro. Antes, o halo fazia todos os samples falharem e todo o slot
    virava cinza (124,124,124) em volta da peca.
    """
    rgba = content.convert("RGBA")
    width, height = rgba.size
    pixels = rgba.load()
    samples: List[Tuple[int, int, int]] = []
    step_x = max(1, width // 64)
    step_y = max(1, height // 64)
    inset = max(2, min(24, min(width, height) // 12))
    band_step = max(1, inset // 6)
    for band in range(0, inset, band_step):
        for x in range(0, width, step_x):
            for y in (band, height - 1 - band):
                r, g, b, a = pixels[x, y]
                if a >= 200:
                    samples.append((r, g, b))
        for y in range(0, height, step_y):
            for x in (band, width - 1 - band):
                r, g, b, a = pixels[x, y]
                if a >= 200:
                    samples.append((r, g, b))
        if samples:
            break
    if not samples:
        # Redanca: media global dos pixels opacos (peca fina/irregular na borda).
        probe = rgba.resize((64, 64), Image.Resampling.NEAREST)
        probe_pixels = probe.load()
        for x in range(64):
            for y in range(64):
                r, g, b, a = probe_pixels[x, y]
                if a >= 200:
                    samples.append((r, g, b))
    if not samples:
        return (124, 124, 124)
    total = len(samples)
    return (
        sum(s[0] for s in samples) // total,
        sum(s[1] for s in samples) // total,
        sum(s[2] for s in samples) // total,
    )


def _place_view(view: Image.Image, slot_width: int, slot_height: int) -> Image.Image:
    """Encaixa uma vista no slot do atlas SEM cortar a peca.

    - Se a vista tem alfa, os pixels transparentes sao compostos sobre a cor
      derivada da propria peca (o fundo da foto de produto nao vira tecido).
    - A foto inteira e escalada para caber (contain): mangas, colarinhos e
      barras nao sao descartados por corte lateral.
    - As margens do slot sao preenchidas estendendo a coluna/linha adjacente:
      listras horizontais continuam sem emenda e a v vertical da peca fica
      alinhada (colarinho perto do topo, barra perto da base).
    """
    content = _content_crop(view)
    rgba = content.convert("RGBA")
    fill = _fill_color(rgba)
    base = Image.new("RGB", rgba.size, fill)
    base.paste(rgba, mask=rgba.split()[-1])

    scale = min(slot_width / base.width, slot_height / base.height)
    new_width = max(1, min(slot_width, round(base.width * scale)))
    new_height = max(1, min(slot_height, round(base.height * scale)))
    resized = base.resize((new_width, new_height), Image.Resampling.LANCZOS)

    x0 = (slot_width - new_width) // 2
    y0 = (slot_height - new_height) // 2

    canvas = Image.new("RGB", (slot_width, slot_height), fill)
    canvas.paste(resized, (x0, y0))

    # Extensao lateral: a coluna adjacente esticada mantem listras/estampas
    # continuas ate a costura do cilindro.
    if x0 > 0:
        left = resized.crop((0, 0, 1, new_height)).resize((x0, new_height))
        canvas.paste(left, (0, y0))
        right = resized.crop((new_width - 1, 0, new_width, new_height)).resize(
            (slot_width - x0 - new_width, new_height)
        )
        canvas.paste(right, (x0 + new_width, y0))

    # Extensao vertical: a linha adjacente esticada cobre a faixa superior e
    # inferior com a propria peca, sem inventar conteudo.
    if y0 > 0:
        top = canvas.crop((0, y0, slot_width, y0 + 1)).resize((slot_width, y0))
        canvas.paste(top, (0, 0))
        bottom_row_y = y0 + new_height - 1
        bottom_height = slot_height - bottom_row_y - 1
        if bottom_height > 0:
            bottom = canvas.crop(
                (0, bottom_row_y, slot_width, bottom_row_y + 1)
            ).resize((slot_width, bottom_height))
            canvas.paste(bottom, (0, bottom_row_y + 1))

    return canvas


def _ramp_mask(width: int, height: int, from_right: bool) -> Image.Image:
    """Mascara em rampa: opaca na borda do slot, transparente para dentro."""
    values = [
        int(255 * ((i / (width - 1)) if from_right else (1 - i / (width - 1))))
        for i in range(width)
    ]
    ramp = Image.new("L", (width, 1))
    ramp.putdata(values)
    return ramp.resize((width, height))


def _feather_edge(target: Image.Image, neighbor_column: Image.Image, side: str, width: int = 56) -> None:
    """Emenda suave na costura vertical entre dois slots do cilindro.

    A coluna mais proxima do slot vizinho e misturada na borda do `target`
    com uma rampa, para a transicao frente->lateral nao ser um corte seco.
    """
    height = target.height
    strip = neighbor_column.resize((width, height), Image.Resampling.BILINEAR)
    mask = _ramp_mask(width, height, from_right=(side == "right"))
    if side == "left":
        region = target.crop((0, 0, width, height))
        target.paste(Image.composite(strip, region, mask), (0, 0))
    else:
        x0 = target.width - width
        region = target.crop((x0, 0, target.width, height))
        target.paste(Image.composite(strip, region, mask), (x0, 0))


def validate_atlas(atlas: Image.Image) -> None:
    """Gate de qualidade do ativo: recusa um atlas vazio ou truncado.

    Uma textura minuscula demais nao pode ser marcada como reconstrucao
    concluida: a peca fica `failed` com a mensagem e as fotos originais
    permanecem para novo processamento. Uniformidade NAO e critério de
    rejeicao — uma camiseta branca lisa gera um atlas plano de proposito.
    """
    if atlas.width < ATLAS_WIDTH // 2 or atlas.height < ATLAS_HEIGHT // 2:
        raise ValueError("atlas gerado pequeno demais para texturar a peca")


def _paste_wrapped(canvas: Image.Image, image: Image.Image, x0: int) -> None:
    """Cola na costura de u = 0 (a textura é contínua ao redor da peça)."""
    for offset in (0, -ATLAS_WIDTH, ATLAS_WIDTH):
        canvas.paste(image, (x0 + offset, 0))


def evaluate_photo_coverage(
    category: str, angles_present: Sequence[str]
) -> Tuple[str, List[str], str]:
    """Avalia o conjunto de fotografias recebidas em relação aos requisitos anatômicos.

    Os ângulos essenciais por categoria são os mesmos que a tela de cadastro
    (`multi-angle-capture.tsx`) marca como obrigatórios — a interface e a API
    precisam concordar sobre o que é "reconstrução completa".

    Retorna:
    - status: 'completed' (reconstrução 360° total), 'limited' (parcial) ou
      'incomplete_photos' (nenhuma foto essencial legível)
    - missing_angles: lista dos ângulos essenciais faltantes
    - quality: 'high', 'medium' ou 'low'
    """
    angles_set = set(angles_present)

    essential_by_category: Dict[str, List[str]] = {
        # Roupas: os 4 lados do cilindro da peça.
        "tops": ["front", "back", "left", "right"],
        "bottoms": ["front", "back", "left", "right"],
        "dresses": ["front", "back", "left", "right"],
        "outerwear": ["front", "back", "left", "right"],
        # Calçado: perfil dos dois lados + bico e calcanhar.
        "footwear": ["front", "back", "left", "right"],
        # Bolsa: painéis + profundidade lateral.
        "bags": ["front", "back", "left", "right"],
        # Óculos: armação frontal e as duas hastes.
        "eyewear": ["front", "left", "right"],
        # Boné/chapéu: painel frontal e ajuste traseiro.
        "headwear": ["front", "back"],
        # Joias e acessórios: a foto principal basta (detalhes são opcionais).
        "jewelry": ["front"],
        "accessories": ["front"],
    }
    essential = essential_by_category.get(category, ["front"])

    missing = [angle for angle in essential if angle not in angles_set]

    if not missing:
        return "completed", [], "high"
    elif "front" in angles_set and len(angles_set) >= 2:
        return "limited", missing, "medium"
    elif "front" in angles_set:
        return "limited", missing, "low"
    else:
        return "incomplete_photos", missing, "low"


def build_texture_atlas(views: Dict[str, Image.Image], *, fabric_panels: bool = False) -> Image.Image:
    """Monta a textura 360 graus da peca a partir das fotos reais disponiveis.

    Layout cilindrico (u cresce da esquerda para a direita): back em u~=0
    (wrap), left em u=0.25, front em u=0.5, right em u=0.75.

    Regras de integridade:
    - A foto de costas entra SEM espelhar: no mapeamento cilindrico o u ja
      inverte ao observar de tras, entao texto e estampa ficam legiveis.
    - Cada lateral usa a propria foto do lado, com emenda suave (rampa) na
      costura com a vista vizinha - nunca a frontal esticada por cima.
    - Se so existe uma foto lateral unica ('side'), ela cobre os dois lados.
    - Regioes sem foto recebem apenas uma cor medida na peca.

    O atlas passa por `validate_atlas` antes de sair: um artefato degenerado
    vira excecao (a peca fica `failed`, nunca uma reconstrucao falsa).
    """
    sample = views.get("front") or next(iter(views.values()))
    slot = ATLAS_WIDTH // 4
    canvas = Image.new("RGB", (ATLAS_WIDTH, ATLAS_HEIGHT))
    solid = Image.new("RGB", (slot, ATLAS_HEIGHT), _fill_color(sample.convert("RGBA")))

    # Frente centrada em u = 0.5 (os UVs da geometria apontam para ca).
    front_x = ATLAS_WIDTH * 3 // 8
    right_x = ATLAS_WIDTH * 5 // 8
    left_x = ATLAS_WIDTH // 8
    back_x = -(ATLAS_WIDTH // 8)

    def texture_slot(angle: str) -> Image.Image:
        picture = views.get(angle)
        if picture is None and angle in ("left", "right"):
            picture = views.get("side")
        if picture is None:
            return solid.copy()
        if fabric_panels:
            return picture.resize((slot, ATLAS_HEIGHT), Image.Resampling.LANCZOS)
        return _place_view(picture, slot, ATLAS_HEIGHT)

    if fabric_panels and "front" in views and not any(angle in views for angle in ("left", "right", "side")):
        # Unproject each photograph onto its own half of the torso. A linear
        # quarter-width slot squeezes chest markings into a badge at the front.
        half = ATLAS_WIDTH // 2
        angles = (np.arange(half) + .5) * np.pi / half - np.pi / 2
        for angle, origin in (("front", ATLAS_WIDTH // 4), ("back", -ATLAS_WIDTH // 4)):
            panel = texture_slot(angle)
            columns = np.rint((np.sin(angles) + 1) * .5 * (panel.width - 1)).astype(int)
            _paste_wrapped(canvas, Image.fromarray(np.asarray(panel)[:, columns]), origin)
        validate_atlas(canvas)
        return canvas

    front_slot = texture_slot("front")
    back_slot = texture_slot("back")
    right_slot = texture_slot("right")
    left_slot = texture_slot("left")

    # Emenda suave nas costuras verticais do cilindro. Ordem em u:
    # back(wrap) | left | front | right | back(wrap).
    _feather_edge(left_slot, back_slot.crop((slot - 1, 0, slot, ATLAS_HEIGHT)), "left")
    _feather_edge(left_slot, front_slot.crop((0, 0, 1, ATLAS_HEIGHT)), "right")
    _feather_edge(front_slot, left_slot.crop((slot - 1, 0, slot, ATLAS_HEIGHT)), "left")
    _feather_edge(front_slot, right_slot.crop((0, 0, 1, ATLAS_HEIGHT)), "right")
    _feather_edge(right_slot, front_slot.crop((slot - 1, 0, slot, ATLAS_HEIGHT)), "left")
    _feather_edge(right_slot, back_slot.crop((0, 0, 1, ATLAS_HEIGHT)), "right")

    canvas.paste(front_slot, (front_x, 0))
    canvas.paste(right_slot, (right_x, 0))
    canvas.paste(left_slot, (left_x, 0))
    _paste_wrapped(canvas, back_slot, back_x)

    validate_atlas(canvas)
    return canvas


def save_jpeg(image: Image.Image, path: Path, quality: int = 86) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.convert("RGB").save(path, "JPEG", quality=quality, optimize=True)


def save_png(image: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, "PNG", optimize=True)


def load_picture(path: Path) -> Optional[Image.Image]:
    try:
        return _open(path)
    except Exception:  # noqa: BLE001 - arquivo ausente/corrompido: sinalizar falha
        return None


def picture_from_bytes(raw: bytes) -> Optional[Image.Image]:
    try:
        with Image.open(BytesIO(raw)) as handle:
            handle.load()
            return _as_rgb(handle)
    except Exception:  # noqa: BLE001
        return None


def relative_to_media(url: str, media_url: str, upload_dir: Path) -> Path:
    """Converte `/media/garments/...` no caminho real em disco."""
    relative = url.removeprefix(media_url).lstrip("/")
    return upload_dir / relative
