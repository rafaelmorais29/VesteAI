"""Measure a frontal portrait for the avatar's parametric head and skin."""
from __future__ import annotations

from functools import lru_cache
from io import BytesIO
import math
from pathlib import Path
from threading import Lock

import numpy as np
from PIL import Image, ImageCms, ImageDraw, ImageFilter, ImageOps
from pillow_heif import register_heif_opener

register_heif_opener()

IMAGE_EXTENSIONS = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp", "HEIF": "heic"}
MODEL_VERSION = 4
FACE_LANDMARK_COUNT = 468
MODEL_PATH = Path(__file__).resolve().parents[2] / "assets" / "face_landmarker.task"
_detector_lock = Lock()


class FacePhotoError(ValueError):
    pass


class FaceModelUnavailable(RuntimeError):
    pass


def _open_photo(raw: bytes) -> tuple[Image.Image, str]:
    try:
        with Image.open(BytesIO(raw)) as source:
            extension = IMAGE_EXTENSIONS.get(source.format)
            if not extension or source.width * source.height > 36_000_000:
                raise FacePhotoError("Use uma foto JPG, PNG, WebP ou HEIC de até 36 megapixels.")
            oriented = ImageOps.exif_transpose(source)
            color_profile = source.info.get("icc_profile")
            if color_profile:
                try:
                    rgb = ImageCms.profileToProfile(
                        oriented, BytesIO(color_profile), ImageCms.createProfile("sRGB"), outputMode="RGB",
                    )
                    return rgb, extension
                except (ImageCms.PyCMSError, OSError, ValueError):
                    pass
            return oriented.convert("RGB"), extension
    except FacePhotoError:
        raise
    except (OSError, SyntaxError, ValueError, Image.DecompressionBombError) as exc:
        raise FacePhotoError("Não foi possível ler a foto do rosto.") from exc


def face_preview(raw: bytes) -> bytes:
    photo, _ = _open_photo(raw)
    photo.thumbnail((1000, 1000), Image.Resampling.LANCZOS)
    output = BytesIO()
    photo.save(output, "JPEG", quality=88)
    return output.getvalue()


@lru_cache(maxsize=1)
def _landmarker():
    import mediapipe as mp

    vision = mp.tasks.vision
    return vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(MODEL_PATH)),
        num_faces=2,
        min_face_detection_confidence=0.6,
        min_face_presence_confidence=0.6,
    ))


def _detect(pixels: np.ndarray) -> list[np.ndarray]:
    try:
        import mediapipe as mp

        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=pixels)
        with _detector_lock:
            result = _landmarker().detect(image)
    except (ImportError, OSError, RuntimeError, ValueError) as exc:
        raise FaceModelUnavailable("A análise facial está temporariamente indisponível. Tente novamente mais tarde.") from exc
    return [np.array([(p.x, p.y, p.z) for p in face]) for face in result.face_landmarks]


def _sample_skin(pixels: np.ndarray, points: np.ndarray, span: float) -> str:
    # Sample inside both cheeks and above the brow, clear of the eyes and lips.
    centers = [
        points[50, :2] * .65 + points[205, :2] * .35,
        points[280, :2] * .65 + points[425, :2] * .35,
        points[10, :2] * .35 + points[9, :2] * .65,
    ]
    height, width = pixels.shape[:2]
    radius = max(2, round(span * .042))
    samples = []
    for center in centers:
        x, y = np.rint(center).astype(int)
        if radius <= x < width - radius and radius <= y < height - radius:
            patch = pixels[y - radius:y + radius + 1, x - radius:x + radius + 1].reshape(-1, 3)
            lightness = patch @ np.array([.2126, .7152, .0722])
            # Keep diffuse light, dropping shadows and specular glare.
            low, high = np.quantile(lightness, [.42, .83])
            samples.append(np.median(patch[(lightness >= low) & (lightness <= high)], axis=0))
    if len(samples) < 2:
        raise FacePhotoError("Enquadre todo o rosto e tente novamente.")
    colors = np.asarray(samples)
    lightness = colors @ np.array([.2126, .7152, .0722])
    middle = np.median(lightness)
    reliable = colors[(lightness >= middle * .78) & (lightness <= middle * 1.22)]
    if not len(reliable):
        reliable = colors
    rgb = np.rint(np.median(reliable, axis=0)).astype(int)
    if rgb.max() < 25 or rgb.min() > 247:
        raise FacePhotoError("Use uma luz uniforme para que o tom de pele apareça na foto.")
    return "#" + "".join(f"{channel:02X}" for channel in rgb)


def _face_surface(points: np.ndarray, x: np.ndarray, y: np.ndarray, span: float, length: float) -> list[float]:
    # Anchor the projection at the cheek line, with facial Y measured from the forehead.
    # Remove the left-to-right depth tilt attributable to camera angle.
    center = (x[234] + x[454]) / 2
    horizontal = (x - center) / span
    depth = points[:, 2] - horizontal * (points[454, 2] - points[234, 2])
    cheek_depth = (depth[50] + depth[280]) / 2
    surface = np.column_stack((
        horizontal * 1.84,
        (y - y[10]) / length,
        np.clip(.91 + (cheek_depth - depth) / span * 1.5, .18, 1.48),
    ))
    return surface[:FACE_LANDMARK_COUNT].round(4).ravel().tolist()


def _skin_material(photo, x, y, dx, dy, eye_span, span, length):
    # Transform the measured face rectangle back into oriented source pixels.
    width, height = 384, 448
    cosine, sine = dx / eye_span, dy / eye_span
    x0, y0 = (x[234] + x[454]) / 2 - span / 2, y[10]
    affine = (cosine * span / width, -sine * length / height, cosine * x0 - sine * y0,
              sine * span / width, cosine * length / height, sine * x0 + cosine * y0)
    material = photo.transform((width, height), Image.Transform.AFFINE, affine, Image.Resampling.BICUBIC)
    oval = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,
            148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
    mask = Image.new("L", material.size)
    ImageDraw.Draw(mask).polygon([((x[i]-x0)*width/span, (y[i]-y0)*height/length) for i in oval], fill=255)
    # Fade inside the oval so hair, background and neck pixels cannot bleed into the sides.
    material.putalpha(mask.filter(ImageFilter.MinFilter(19)).filter(ImageFilter.GaussianBlur(5)))
    stream = BytesIO()
    material.save(stream, format="PNG")
    return stream.getvalue()


@lru_cache(maxsize=1)
def _hair_segmenter():
    import mediapipe as mp
    vision = mp.tasks.vision
    options = vision.ImageSegmenterOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(MODEL_PATH.with_name("selfie_multiclass.tflite"))),
        output_category_mask=True, output_confidence_masks=False,
    )
    return vision.ImageSegmenter.create_from_options(options)


def _hair_profile(photo, x, y, cosine, sine, span, length):
    import mediapipe as mp
    # Work in a head-aligned portrait crop. Long side locks, bangs and the
    # crown remain in view. All samples stay on this machine.
    cols, rows = 192, 240
    left, right, top, bottom = -1.9, 1.9, -.72, 1.85
    x0 = (x[234] + x[454]) / 2 + left * span / 1.84
    y0 = y[10] + top * length
    sx = (right - left) * span / 1.84 / (cols * 3)
    sy = (bottom - top) * length / (rows * 3)
    affine = (cosine*sx, -sine*sy, cosine*x0 - sine*y0, sine*sx, cosine*sy, sine*x0 + cosine*y0)
    crop = photo.transform((cols*3, rows*3), Image.Transform.AFFINE, affine, Image.Resampling.BICUBIC)
    image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(crop))
    try:
        with _detector_lock:
            result = _hair_segmenter().segment(image)
            classes = result.category_mask.numpy_view().copy()
    except (OSError, RuntimeError):
        # The face and skin measurements remain usable when segmentation is unavailable.
        return None
    labels = np.asarray(Image.fromarray(classes.squeeze()).resize((cols, rows), Image.Resampling.NEAREST))
    valid = Image.new("L", photo.size, 255).transform(crop.size, Image.Transform.AFFINE, affine)
    visible = np.asarray(valid.resize((cols, rows))) > 245
    hair = (labels == 1) & visible
    xx, yy = np.meshgrid(np.linspace(left, right, cols), np.linspace(top, bottom, rows))
    crown_visible = (abs(xx) < .59) & (yy > -.33) & (yy < .03) & visible
    if crown_visible.any() and np.isin(labels[crown_visible], [4, 5]).mean() > .55:
        return None
    scalp = (abs(xx) < 1.13) & (yy < .43)
    if (hair & scalp).sum() < 14:
        # A cropped forehead, hat or obscured scalp is not evidence of baldness.
        crown = (abs(xx) < .62) & (yy > -.27) & (yy < .04)
        return {"kind": "bare"} if visible[crown].mean() > .97 and (labels[crown] == 3).mean() > .50 else None

    # Only keep connected regions that touch the scalp: a beard, a second
    # person's hair or a stray patch on clothing must not extend the haircut.
    components = Image.fromarray((hair * 255).astype(np.uint8)).copy()
    for row, col in zip(*np.where(hair & scalp)):
        if components.getpixel((int(col), int(row))) == 255:
            ImageDraw.floodfill(components, (int(col), int(row)), 128)
    selected = np.asarray(components) == 128
    if not selected.any():
        return None
    colors = np.asarray(crop.resize((cols, rows), Image.Resampling.LANCZOS))
    # Sample away from the segmentation boundary, where skin or sky would
    # otherwise be repeated as bright horizontal bands around the rear scalp.
    interior = np.asarray(Image.fromarray((selected * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3))) > 0
    packed = []
    for row, mask, clean in zip(colors, selected, interior):
        edges = np.diff(np.pad(mask.astype(int), (1, 1)))
        runs = []
        for a, b in zip(np.where(edges == 1)[0], np.where(edges == -1)[0]):
            inside = np.flatnonzero(clean[a:b]) + a
            indices = np.arange(a, b)
            if len(inside):
                indices = np.clip(indices, inside[0], inside[-1])
            runs.append([int(a), row[indices].tobytes().hex()])
        packed.append(runs)
    median = np.median(colors[selected], axis=0).astype(np.uint8)
    return {"kind": "measured", "width": cols, "bounds": [left, right, top, bottom],
            "color": "#" + median.tobytes().hex(), "rows": packed}


def analyze_face(raw: bytes) -> tuple[dict, str, bytes]:
    photo, extension = _open_photo(raw)
    photo.thumbnail((1280, 1280), Image.Resampling.LANCZOS)
    pixels = np.asarray(photo)
    faces = _detect(pixels)
    if not faces:
        raise FacePhotoError("Nenhum rosto detectado. Use um retrato de frente, com boa luz.")
    if len(faces) != 1:
        raise FacePhotoError("Escolha uma foto com apenas uma pessoa.")

    width, height = photo.size
    points = faces[0] * (width, height, width)
    if not np.isfinite(points).all():
        raise FacePhotoError("Não foi possível medir o rosto. Tente outra foto.")
    eye_left = (points[33, :2] + points[133, :2]) / 2
    eye_right = (points[362, :2] + points[263, :2]) / 2
    dx, dy = eye_right - eye_left
    eye_span = math.hypot(dx, dy)
    if eye_span < 30 or dx < eye_span * .85:
        raise FacePhotoError("Aproxime o rosto e olhe de frente para a câmera.")
    # Rotate into the face's coordinate system so a slight camera tilt is harmless.
    x = (points[:, 0] * dx + points[:, 1] * dy) / eye_span
    y = (points[:, 1] * dx - points[:, 0] * dy) / eye_span
    span = x[454] - x[234]
    length = y[152] - y[10]
    left_width = x[133] - x[33]
    right_width = x[263] - x[362]
    eye_center = (x[33] + x[133] + x[362] + x[263]) / 4
    if (span < 65 or length < 80 or min(left_width, right_width) < max(left_width, right_width) * .65
            or abs(x[1] - eye_center) > eye_span * .23):
        raise FacePhotoError("Mantenha o rosto de frente e completamente visível.")

    def bounded(value: float, minimum: float, maximum: float) -> float:
        return round(float(np.clip(value, minimum, maximum)), 4)

    shape = {
        "faceHeight": bounded(length / span, 1.02, 1.58),
        "jawWidth": bounded((x[397] - x[172]) / span, .64, .97),
        "chinWidth": bounded((x[400] - x[176]) / span, .30, .65),
        "eyeSpacing": bounded(eye_span / span, .34, .52),
        "eyeWidth": bounded((left_width + right_width) / (2 * span), .16, .26),
        "eyeHeight": bounded(((y[33] + y[263]) / 2 - y[10]) / length, .29, .49),
        "noseWidth": bounded((x[327] - x[98]) / span, .16, .35),
        "noseHeight": bounded((y[1] - y[10]) / length, .50, .72),
        "noseDepth": bounded(.8 * ((points[98, 2] + points[327, 2]) / 2 - points[1, 2]) / span, .04, .18),
        "mouthWidth": bounded((x[291] - x[61]) / span, .27, .53),
        "mouthHeight": bounded(((y[0] + y[17]) / 2 - y[10]) / length, .70, .88),
        "lipFullness": bounded(((y[17] - y[0]) - .75 * (y[14] - y[13])) / span, .028, .14),
    }
    return {
        "model_version": MODEL_VERSION,
        "skin_tone": _sample_skin(pixels, points, span),
        "shape": shape,
        "hair": _hair_profile(photo, x, y, dx / eye_span, dy / eye_span, span, length),
        "surface": _face_surface(points, x, y, span, length),
    }, extension, _skin_material(photo, x, y, dx, dy, eye_span, span, length)
