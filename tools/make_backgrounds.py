"""Project Book 배경 그림 만들기 (회색 톤).

실행:  python3 tools/make_backgrounds.py
www/bg/ 에 JPEG 파일을 만든다.
  <이름>.jpg       폰용 세로 그림 (900x1950)
  <이름>-wide.jpg  PC용 가로 그림 (2400x1200). 가운데는 책장이 덮으니 그림은 양옆과 위아래에.

배경마다 '먹의 농도' 지도를 그린 뒤 종이 위에 얹는다.
글이 묻히지 않도록 그림은 화면 가장자리에 두고, 농도는 옅게 유지한다.
"""
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 900, 1950            # 지금 그리는 그림 크기 (main 에서 바꿔 가며 그린다)
SIZES = [("", 900, 1950), ("-wide", 2400, 1200)]
S = 2                       # 선을 매끈하게 그리려고 두 배로 그린 뒤 줄인다
OUT = os.path.join(os.path.dirname(__file__), "..", "www", "bg")
PAPER = np.array((246, 245, 243), np.float32)
INK = np.array((52, 52, 54), np.float32)
GRAPHITE = np.array((78, 80, 88), np.float32)


# ------------------------------------------------------------------ helpers
def noise(rng, scale, octaves=4, w=None, h=None):
    """부드러운 잡음 (0~1)."""
    w, h = w or W, h or H
    total = np.zeros((h, w), np.float32)
    amp = norm = 0.0
    amp = 1.0
    for o in range(octaves):
        s = max(2, int(scale * 2 ** o))
        small = rng.random((max(2, s * h // w) + 2, s + 2)).astype(np.float32)
        img = Image.fromarray((small * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        total += np.asarray(img, np.float32) / 255 * amp
        norm += amp
        amp *= 0.5
    return total / norm


def blur(a, r):
    img = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
    return np.asarray(img.filter(ImageFilter.GaussianBlur(r)), np.float32) / 255


def big_layer():
    return Image.new("L", (W * S, H * S), 0)


def shrink(img):
    return np.asarray(img.resize((W, H), Image.LANCZOS), np.float32) / 255


def paper(rng):
    fine = rng.normal(0, 1, (H, W)).astype(np.float32)
    fine = blur(fine * 0.08 + 0.5, 0.7) - 0.5
    coarse = noise(rng, 30, 3) - 0.5
    base = np.ones((H, W, 3), np.float32) * PAPER
    return base + (fine * 40 + coarse * 6)[..., None]


def compose(rng, layers):
    """layers: [(농도 지도, 색)] 을 종이 위에 차례로 얹는다."""
    canvas = paper(rng)
    grain = 0.85 + noise(rng, 80, 2) * 0.3
    for dens, color in layers:
        d = np.clip(dens * grain, 0, 1)[..., None]
        canvas = canvas * (1 - d) + color * d
    return Image.fromarray(np.clip(canvas, 0, 255).astype(np.uint8))


def area():
    """폰 그림에 비해 넓이가 몇 배인지 (빗줄기·재 개수를 맞추려고)."""
    return W * H / (900 * 1950)


def wide():
    return W > H


def ridge(rng, x, base, amp, waves):
    y = np.full_like(x, base, dtype=np.float32)
    for k in range(waves):
        f = rng.uniform(0.5, 1.6) * (k + 1) / W
        y += amp / (k + 1) * np.sin(2 * math.pi * f * x + rng.uniform(0, 6.3))
    return y


# ------------------------------------------------------------------ 무지
def plain(rng):
    return compose(rng, [])


# ------------------------------------------------------------------ 안개: 안개 속 먼 산
def fog(rng):
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    dens = np.zeros((H, W), np.float32)
    x = np.arange(W, dtype=np.float32)
    layers = [(0.72, 55, 0.07), (0.78, 50, 0.10), (0.85, 45, 0.14), (0.92, 35, 0.18)]
    for base, amp, strength in layers:
        top = ridge(rng, x, base * H, amp, 3)[None, :]
        below = yy - top
        # 능선은 또렷하게, 아래로 갈수록 안개에 잠겨 흐려진다
        body = np.clip(1 - below / 260, 0, 1) * (below > 0)
        body = blur(body, 2.5)
        mist = noise(rng, 4, 3)
        dens = dens * (1 - body * strength) + body * strength * (0.75 + mist * 0.5)
    # 위쪽의 옅은 안개 띠
    band = np.exp(-((yy - H * 0.12) / 90) ** 2) * (noise(rng, 3, 3) * 0.05)
    dens += band
    return compose(rng, [(dens, INK)])


# ------------------------------------------------------------------ 먹: 수묵 대나무
def leaf(draw, x, y, angle, length, width, value):
    pts_l, pts_r = [], []
    steps = 18
    ca, sa = math.cos(angle), math.sin(angle)
    for i in range(steps + 1):
        t = i / steps
        w = width * (math.sin(math.pi * t) ** 0.8) * (1 - 0.35 * t)
        px, py = x + ca * length * t, y + sa * length * t
        pts_l.append((px - sa * w, py + ca * w))
        pts_r.append((px + sa * w, py - ca * w))
    draw.polygon(pts_l + pts_r[::-1], fill=value)


def ink(rng):
    stalks, leaves = big_layer(), big_layer()
    ds, dl = ImageDraw.Draw(stalks), ImageDraw.Draw(leaves)
    nodes = []
    groups = [(0.84, -0.07, 24, 150), (0.96, -0.03, 17, 105)]
    if wide():
        groups = [(0.88, -0.07, 24, 150), (0.96, -0.03, 17, 105), (0.06, 0.05, 20, 120)]
    for sx, tilt, width, val in groups:
        y = -40.0
        x = sx * W
        while y < H * (0.62 if wide() else 0.48):
            seg = rng.uniform(140, 200)
            x2, y2 = x + tilt * seg, y + seg
            ds.line([(x * S, y * S), ((x2) * S, (y2 - 5) * S)], fill=val, width=int(width * S))
            nodes.append((x2, y2, val))
            x, y = x2, y2
    for nx, ny, val in nodes[1:]:
        for _ in range(rng.integers(2, 5)):
            ang = rng.uniform(math.pi * 0.55, math.pi * 1.05)  # 왼쪽 아래로 늘어진 잎
            L = rng.uniform(160, 260)
            leaf(dl, nx * S, ny * S, ang, L * S, rng.uniform(17, 25) * S, int(val * rng.uniform(0.8, 1.15)))
    st = shrink(stalks)
    # 마디 사이의 마른 붓 결
    streak = noise(rng, 2, 2, W, H)
    st = st * (0.7 + 0.3 * blur(streak, 1))
    lv = blur(shrink(leaves), 0.6)
    dens = np.clip(st + lv, 0, 1) * 0.42
    # 바닥의 옅은 먹 번짐
    yy = np.mgrid[0:H, 0:W][0].astype(np.float32)
    ground = np.clip((yy - H * 0.93) / (H * 0.07), 0, 1) * noise(rng, 3, 4) * 0.12
    return compose(rng, [(dens + ground, INK)])


# ------------------------------------------------------------------ 비: 빗줄기와 물결
def rain(rng):
    lines = big_layer()
    d = ImageDraw.Draw(lines)
    ang = math.radians(78)
    for _ in range(int(420 * area())):
        x, y = rng.uniform(-100, W), rng.uniform(-50, H * 0.85)
        L = rng.uniform(30, 110)
        v = int(rng.uniform(80, 160) * (1.0 - 0.5 * y / H))
        d.line([(x * S, y * S), ((x + math.cos(ang) * L * 0.25) * S, (y + math.sin(ang) * L) * S)],
               fill=v, width=3)
    ripples = big_layer()
    d2 = ImageDraw.Draw(ripples)
    for _ in range(int(9 * W / 900)):
        cx, cy = rng.uniform(60, W - 60), rng.uniform(H * 0.88, H * (0.97 if wide() else 0.99))
        for k in range(rng.integers(2, 5)):
            r = 14 + k * rng.uniform(16, 24)
            v = int(190 - k * 35)
            d2.ellipse([(cx - r) * S, (cy - r * 0.28) * S, (cx + r) * S, (cy + r * 0.28) * S],
                       outline=v, width=3)
    yy = np.mgrid[0:H, 0:W][0].astype(np.float32)
    sky = np.clip(1 - yy / (H * 0.28), 0, 1) ** 2 * (0.09 + noise(rng, 3, 3) * 0.08)
    dens = shrink(lines) * 0.9 + blur(shrink(ripples), 0.5) * 0.8 + sky
    return compose(rng, [(dens, INK)])


# ------------------------------------------------------------------ 연필: 빗금과 스케치 선
def hatch_patch(d, rng, cx, cy, rx, ry, angle, spacing, value):
    ca, sa = math.cos(angle), math.sin(angle)
    reach = max(rx, ry) * 1.6
    off = -reach
    while off < reach:
        pts = []
        for t in np.linspace(-reach, reach, 40):
            px, py = cx + ca * t - sa * off, cy + sa * t + ca * off
            # 타원 모양 안쪽만, 가장자리는 들쭉날쭉하게
            e = ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2
            if e < 1 + rng.uniform(-0.15, 0.1):
                pts.append((px * S, py * S))
            elif pts:
                break
        if len(pts) > 1:
            d.line(pts, fill=min(255, int(value * rng.uniform(0.75, 1.1))), width=3)
        off += spacing * rng.uniform(0.8, 1.2)


def sketch_curve(d, rng, x, y, length, value):
    pts = []
    ang = rng.uniform(0, 2 * math.pi)
    for i in range(60):
        ang += rng.normal(0, 0.12)
        x += math.cos(ang) * length / 60
        y += math.sin(ang) * length / 60
        pts.append((x * S, y * S))
    d.line(pts, fill=value, width=3)


def pencil(rng):
    """오른쪽 아래에 비스듬히 놓인 연필 한 자루와, 연필 끝에서 이어진 낙서 선."""
    L, R = 720, 22                      # 연필 길이, 반폭
    ang = math.radians(28)
    bx, by = W * 0.99, H * 0.975        # 지우개 끝이 오른쪽 아래 모서리에 오도록
    cx, cy = bx - L / 2 * math.cos(ang), by - L / 2 * math.sin(ang)
    ca, sa = math.cos(ang), math.sin(ang)

    def P(u, v):                        # 연필 좌표(u: 끝→뒤, v: 폭) → 화면 좌표(2배)
        x = cx + (u - L / 2) * ca - v * sa
        y = cy + (u - L / 2) * sa + v * ca
        return (x * S, y * S)

    def poly(layer, pts, val):
        ImageDraw.Draw(layer).polygon([P(u, v) for u, v in pts], fill=int(val * 255))

    body = big_layer()
    # 그림자
    sh = big_layer()
    poly(sh, [(0, 0), (85, -R), (L - 8, -R), (L, -R + 8), (L, R - 8), (L - 8, R), (85, R)], 1.0)
    shadow = blur(np.roll(np.roll(shrink(sh), 12, axis=0), 6, axis=1), 9) * 0.14
    # 깎은 나무 부분 (끝은 물결 모양)
    wave = [(85 - 7 * (i % 2), -R + i * (2 * R / 8)) for i in range(9)]
    poly(body, [(20, -6)] + wave + [(20, 6)], 0.15)
    # 흑연 심
    poly(body, [(0, 0), (20, -6), (20, 6)], 0.70)
    # 몸통: 육각 연필의 세 면 (밝은 면 · 가운데 · 그늘진 면)
    F = 7
    poly(body, [(80, -R), (600, -R), (600, -F), (80, -F)], 0.20)
    poly(body, [(80, -F), (600, -F), (600, F), (80, F)], 0.31)
    poly(body, [(80, F), (600, F), (600, R), (80, R)], 0.44)
    # 쇠 띠와 주름
    poly(body, [(600, -R - 1), (660, -R - 1), (660, R + 1), (600, R + 1)], 0.36)
    for u in (610, 620, 638, 648):
        poly(body, [(u, -R - 1), (u + 3, -R - 1), (u + 3, R + 1), (u, R + 1)], 0.56)
    # 지우개
    poly(body, [(660, -R + 1), (L - 8, -R + 1), (L, -R + 9), (L, R - 9), (L - 8, R - 1), (660, R - 1)], 0.26)
    pen = blur(shrink(body), 0.5)

    # 연필 끝에서 이어진 낙서 (고리 모양 손글씨)
    marks = big_layer()
    d = ImageDraw.Draw(marks)
    tx, ty = P(0, 0)
    tx, ty = tx / S, ty / S
    pts, r, k = [], 17, 10.5
    for i in range(800):
        t = i / 800 * 6.5 * math.pi
        x = tx - 4 - (k * t - r * math.sin(t)) + rng.normal(0, 0.2)
        y = ty - 2 - r * 0.9 * (1 - math.cos(t)) - 0.08 * k * t + rng.normal(0, 0.2)
        pts.append((x * S, y * S))
    d.line(pts, fill=215, width=4)
    # 왼쪽 위 모서리의 옅은 빗금
    hatch_patch(d, rng, W * 0.04, H * 0.05, 200, 150, math.radians(-40), 10, 150)
    lines = blur(shrink(marks), 0.4) * 0.75

    dens = shadow * (1 - pen) + pen + lines * (1 - pen)
    return compose(rng, [(dens, GRAPHITE)])


# ------------------------------------------------------------------ 구름: 회색 하늘과 흰 구름
def cloud_mask(rng, cx, cy, width, height):
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    m = np.zeros((H, W), np.float32)
    n = 7
    for i in range(n):
        t = i / (n - 1)
        bx = cx - width / 2 + width * t
        r = height * (0.45 + 0.55 * math.sin(math.pi * t)) * rng.uniform(0.8, 1.1)
        by = cy - r * 0.35
        m = np.maximum(m, ((xx - bx) ** 2 + (yy - by) ** 2 < r * r).astype(np.float32))
    m *= np.clip(1 - (yy - cy) / (height * 0.5), 0, 1)  # 아래쪽은 흐릿하게 사라진다
    return blur(m, 11)


def cloud(rng):
    yy = np.mgrid[0:H, 0:W][0].astype(np.float32)
    sky = np.clip(1 - yy / (H * 0.42), 0, 1) ** 1.3 * 0.14
    dens = sky * (0.85 + noise(rng, 3, 3) * 0.3)
    spots = [(W * 0.70, H * 0.12, 560, 130), (W * 0.15, H * 0.24, 380, 90)]
    if wide():
        spots = [(W * 0.84, H * 0.16, 620, 140), (W * 0.13, H * 0.30, 460, 110), (W * 0.47, H * 0.07, 420, 80)]
    for cx, cy, w, h in spots:
        m = cloud_mask(rng, cx, cy, w, h)
        shade = np.clip(blur(m, 4) - blur(np.roll(m, -18, axis=0), 6), 0, 1)  # 아랫면 그늘
        dens = dens * (1 - m) + shade * 0.10
    return compose(rng, [(dens, INK)])


# ------------------------------------------------------------------ 재: 피어오르는 재와 연기
def ash(rng):
    flakes = big_layer()
    d = ImageDraw.Draw(flakes)
    for _ in range(int(1400 * area())):
        y = H * (1 - rng.random() ** 2.2)            # 아래쪽에 더 많이
        x = rng.uniform(0, W)
        r = rng.uniform(0.9, 3.4) * (1.6 if rng.random() < 0.1 else 1)
        v = int(rng.uniform(110, 230) * (0.45 + 0.55 * y / H))
        pts = [((x + math.cos(a) * r * rng.uniform(0.6, 1.3)) * S, (y + math.sin(a) * r * rng.uniform(0.6, 1.3)) * S)
               for a in np.linspace(0, 2 * math.pi, 6, endpoint=False)]
        d.polygon(pts, fill=v)
    smoke = big_layer()
    d2 = ImageDraw.Draw(smoke)
    for fx in ((0.10, 0.27, 0.74, 0.90) if wide() else (0.18, 0.55, 0.86)):                  # 서로 겹치지 않게 떨어뜨린 연기 세 줄기
        x, y = W * fx, H * 1.02
        pts = []
        ph = rng.uniform(0, 6.3)
        for i in range(120):
            y -= 6
            x += math.sin(i / 12 + ph) * 3.2 + rng.normal(0, 0.5)
            pts.append((x * S, y * S))
        d2.line(pts, fill=110, width=16 * S)
    yy = np.mgrid[0:H, 0:W][0].astype(np.float32)
    heap = np.clip((yy - H * 0.88) / (H * 0.12), 0, 1) ** 1.6 * (0.10 + noise(rng, 6, 4) * 0.12)
    dens = blur(shrink(flakes), 0.5) * 0.8 + blur(shrink(smoke), 18) * 0.7 + heap
    return compose(rng, [(dens, INK)])


PRESETS = {
    "plain": (1, plain),
    "fog": (2, fog),
    "ink": (3, ink),
    "rain": (4, rain),
    "pencil": (5, pencil),
    "cloud": (6, cloud),
    "ash": (7, ash),
}


def main():
    global W, H
    os.makedirs(OUT, exist_ok=True)
    only = set(sys.argv[1:])            # 예: python3 tools/make_backgrounds.py -wide
    for suffix, w, h in SIZES:
        if only and suffix not in only and (suffix or "tall") not in only:
            continue
        W, H = w, h
        for name, (seed, fn) in PRESETS.items():
            img = fn(np.random.default_rng(seed))
            path = os.path.join(OUT, f"{name}{suffix}.jpg")
            img.save(path, quality=82, optimize=True, progressive=True)
            print(name + suffix, os.path.getsize(path) // 1024, "KB")


if __name__ == "__main__":
    main()
