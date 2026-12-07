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
    return canvas + (fine * 0.25 + coarse * 0.7)[..., None]


PRESETS = {
    # name: (seed, [(color, cx, cy, r, strength), ...])
    "spring": (3, [((240, 160, 170), 0.15, 0.08, 412, 0.9), ((250, 200, 150), 0.85, 0.22, 350, 0.7),
                   ((235, 170, 190), 0.75, 0.92, 450, 0.8), ((200, 220, 180), 0.1, 0.7, 275, 0.5)]),
    "forest": (7, [((150, 190, 150), 0.1, 0.1, 450, 0.9), ((190, 210, 160), 0.9, 0.3, 375, 0.7),
                   ((120, 170, 150), 0.8, 0.95, 475, 0.85), ((210, 220, 170), 0.2, 0.75, 300, 0.5)]),
    "sea": (11, [((140, 185, 220), 0.85, 0.06, 450, 0.9), ((170, 215, 220), 0.1, 0.3, 350, 0.7),
                 ((120, 160, 210), 0.3, 0.95, 500, 0.85), ((200, 225, 235), 0.9, 0.65, 300, 0.5)]),
    "sunset": (19, [((245, 180, 130), 0.2, 0.05, 425, 0.9), ((230, 150, 160), 0.85, 0.15, 375, 0.8),
                    ((190, 160, 210), 0.7, 0.92, 475, 0.8), ((250, 210, 160), 0.1, 0.8, 312, 0.6)]),
    "lavender": (23, [((195, 175, 225), 0.8, 0.08, 450, 0.9), ((220, 190, 220), 0.1, 0.25, 350, 0.6),
                      ((170, 170, 220), 0.25, 0.9, 475, 0.8), ((230, 210, 235), 0.9, 0.7, 300, 0.5)]),
    "autumn": (31, [((225, 160, 100), 0.15, 0.1, 425, 0.85), ((200, 120, 90), 0.9, 0.2, 325, 0.6),
                    ((230, 190, 110), 0.7, 0.9, 475, 0.8), ((180, 150, 110), 0.1, 0.65, 275, 0.5)]),
}


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, (seed, washes) in PRESETS.items():
        rng = np.random.default_rng(seed)
        canvas = np.ones((H, W, 3), np.float32) * np.array(PAPER, np.float32)
        for color, fx, fy, r, s in washes:
            canvas = wash(rng, canvas, color, fx * W, fy * H, r, s)
        canvas = paper_texture(rng, canvas)
        img = Image.fromarray(canvas.clip(0, 255).astype(np.uint8))
        path = os.path.join(OUT, f"{name}.jpg")
        img.save(path, quality=80, optimize=True, progressive=True)
        print(path, os.path.getsize(path) // 1024, "KB")


if __name__ == "__main__":
    main()
