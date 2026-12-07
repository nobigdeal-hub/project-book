"""Generate soft watercolor-style background images for Project Book.

Run:  python3 tools/make_watercolor.py
Writes JPEG files into www/bg/.
"""
import os
import numpy as np
from PIL import Image, ImageFilter

W, H = 900, 1950
OUT = os.path.join(os.path.dirname(__file__), "..", "www", "bg")
PAPER = (250, 246, 238)


def smooth_noise(rng, w, h, scale, octaves=4):
    """Fractal value noise in [0, 1]."""
    total = np.zeros((h, w), np.float32)
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        s = max(2, int(scale * (2 ** o)))
        small = rng.random((s * h // w + 2, s + 2)).astype(np.float32)
        img = Image.fromarray((small * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        total += np.asarray(img, np.float32) / 255 * amp
        norm += amp
        amp *= 0.5
    return total / norm


def blob_mask(rng, cx, cy, r, wobble):
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    dx, dy = xx - cx, yy - cy
    ang = np.arctan2(dy, dx)
    dist = np.sqrt(dx * dx + dy * dy)
    radius = np.full_like(ang, r)
    for k in range(2, 7):
        radius += r * wobble / k * np.sin(k * ang + rng.random() * 6.28)
    return (dist < radius).astype(np.float32)


def wash(rng, canvas, color, cx, cy, r, strength):
    base = blob_mask(rng, cx, cy, r, 0.3)
    base = np.asarray(Image.fromarray((base * 255).astype(np.uint8))
                      .filter(ImageFilter.GaussianBlur(r * 0.25)), np.float32) / 255
    # roughen only the edge zone with noise, for an organic bleed
    n = smooth_noise(rng, W, H, 5)
    mask = ((base + (n - 0.5) * 0.55) > 0.5).astype(np.float32)
    m_img = Image.fromarray((mask * 255).astype(np.uint8))
    soft = np.asarray(m_img.filter(ImageFilter.GaussianBlur(28)), np.float32) / 255
    wide = np.asarray(m_img.filter(ImageFilter.GaussianBlur(70)), np.float32) / 255
    # watercolor pools pigment at its edges: a darker rim
    edge = np.clip(soft - wide, 0, 1) * 1.6
    granulation = smooth_noise(rng, W, H, 60, 2)
    alpha = (soft * 0.5 + edge) * strength * (0.85 + granulation * 0.3)
    alpha = np.clip(alpha, 0, 0.85)[..., None]
    col = np.array(color, np.float32)[None, None, :]
    # multiply-like blend: pigment darkens the paper
    return canvas * (1 - alpha) + (canvas * col / 255) * alpha


def paper_texture(rng, canvas):
    fine = rng.normal(0, 1, (H, W)).astype(np.float32)
    fine = np.asarray(Image.fromarray(((fine * 20) + 128).clip(0, 255).astype(np.uint8))
                      .filter(ImageFilter.GaussianBlur(0.8)), np.float32) - 128
    coarse = (smooth_noise(rng, W, H, 30, 3) - 0.5) * 14
    return canvas + (fine * 0.2 + coarse * 0.4)[..., None]


PRESETS = {
    # name: (seed, [(color, cx, cy, r, strength), ...])
    # 화면 가운데는 비워 두고, 모서리에만 옅은 번짐 두 개를 둔다.
    "paper": (1, []),
    "spring": (3, [((240, 170, 175), 0.95, 0.02, 380, 0.45), ((245, 205, 170), 0.02, 0.98, 360, 0.35)]),
    "forest": (7, [((160, 195, 160), 0.02, 0.03, 380, 0.45), ((200, 215, 175), 0.98, 0.97, 360, 0.35)]),
    "sea": (11, [((150, 190, 225), 0.97, 0.03, 380, 0.45), ((185, 220, 225), 0.03, 0.97, 360, 0.35)]),
    "sunset": (19, [((245, 190, 145), 0.03, 0.02, 380, 0.45), ((205, 180, 220), 0.97, 0.98, 360, 0.35)]),
    "lavender": (23, [((200, 185, 230), 0.97, 0.02, 380, 0.45), ((225, 200, 225), 0.03, 0.98, 360, 0.35)]),
    "autumn": (31, [((230, 175, 120), 0.03, 0.03, 380, 0.45), ((225, 200, 140), 0.97, 0.97, 360, 0.35)]),
}


MUTE = 0.75 # 0 = 원래 색, 1 = 완전한 회색. 색을 차분하게 죽이는 정도


def mute(color, amount=MUTE):
    """색을 같은 밝기의 따뜻한 회색 쪽으로 섞어 채도를 낮춘다."""
    r, g, b = color
    lum = 0.3 * r + 0.59 * g + 0.11 * b
    warm_gray = (lum + 4, lum, lum - 6)
    return tuple(round(c * (1 - amount) + w * amount) for c, w in zip(color, warm_gray))


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, (seed, washes) in PRESETS.items():
        rng = np.random.default_rng(seed)
        canvas = np.ones((H, W, 3), np.float32) * np.array(PAPER, np.float32)
        for color, fx, fy, r, s in washes:
            canvas = wash(rng, canvas, mute(color), fx * W, fy * H, r, s * 0.75)
        canvas = paper_texture(rng, canvas)
        img = Image.fromarray(canvas.clip(0, 255).astype(np.uint8))
        path = os.path.join(OUT, f"{name}.jpg")
        img.save(path, quality=80, optimize=True, progressive=True)
        print(path, os.path.getsize(path) // 1024, "KB")


if __name__ == "__main__":
    main()
