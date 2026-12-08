"""Project Book 앱 아이콘 만들기.

실행:  python3 tools/make_icons.py
www/icons/ 에 PNG 아이콘을 만든다.
"""
import os

from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "..", "www", "icons")
PAPER = (246, 245, 243)
ROSE = (192, 108, 99)
ROSE_DARK = (150, 80, 74)
PAGES = (253, 252, 250)
INK = (59, 53, 48)


def draw_icon(size, safe):
    """safe: 그림이 들어갈 가운데 영역 비율 (maskable 아이콘은 더 작게)."""
    S = 4
    big = size * S
    img = Image.new("RGB", (big, big), PAPER)
    d = ImageDraw.Draw(img)
    u = big * safe / 10           # 그림 한 칸의 단위
    ox = (big - 10 * u) / 2
    oy = (big - 10 * u) / 2

    def box(x0, y0, x1, y1):
        return [ox + x0 * u, oy + y0 * u, ox + x1 * u, oy + y1 * u]

    # 그림자
    shadow = Image.new("L", (big, big), 0)
    ImageDraw.Draw(shadow).rounded_rectangle(box(2.3, 1.6, 8.3, 9.0), radius=0.5 * u, fill=90)
    shadow = shadow.filter(ImageFilter.GaussianBlur(0.35 * u))
    img.paste((200, 196, 190), (0, 0), shadow)
    # 책장(종이) 두께
    d.rounded_rectangle(box(2.4, 1.4, 7.9, 8.6), radius=0.45 * u, fill=PAGES, outline=(220, 214, 206), width=int(0.08 * u))
    # 표지
    d.rounded_rectangle(box(2.0, 1.0, 7.5, 8.4), radius=0.45 * u, fill=ROSE)
    # 책등
    d.rounded_rectangle(box(2.0, 1.0, 2.9, 8.4), radius=0.45 * u, fill=ROSE_DARK)
    d.rectangle(box(2.6, 1.0, 2.9, 8.4), fill=ROSE_DARK)
    # 표지 위 제목 줄
    d.rounded_rectangle(box(3.7, 2.6, 6.6, 2.95), radius=0.17 * u, fill=PAGES)
    d.rounded_rectangle(box(3.7, 3.45, 5.8, 3.75), radius=0.15 * u, fill=(236, 205, 199))
    # 책갈피 끈
    d.polygon([(ox + 6.0 * u, oy + 8.4 * u), (ox + 6.0 * u, oy + 9.6 * u), (ox + 6.35 * u, oy + 9.25 * u),
               (ox + 6.7 * u, oy + 9.6 * u), (ox + 6.7 * u, oy + 8.4 * u)], fill=INK)
    return img.resize((size, size), Image.LANCZOS)


def main():
    os.makedirs(OUT, exist_ok=True)
    for size in (192, 512):
        draw_icon(size, 0.86).save(os.path.join(OUT, f"icon-{size}.png"), optimize=True)
        draw_icon(size, 0.62).save(os.path.join(OUT, f"maskable-{size}.png"), optimize=True)
    draw_icon(180, 0.80).save(os.path.join(OUT, "apple-touch-icon.png"), optimize=True)
    draw_icon(64, 0.92).save(os.path.join(OUT, "favicon.png"), optimize=True)
    print("icons ->", os.path.abspath(OUT))


if __name__ == "__main__":
    main()
