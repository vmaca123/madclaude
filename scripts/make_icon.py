"""대시보드 바로가기 아이콘(assets/hub.ico, assets/hub-512.png)을 만든다. 보라→분홍 그라데이션 위에 흰 '나'."""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SIZE = 512


def draw():
    top, bottom = (79, 70, 229), (236, 72, 153)  # 보라 → 분홍
    grad = Image.new("RGB", (SIZE, SIZE))
    px = grad.load()
    for y in range(SIZE):
        for x in range(SIZE):
            t = (x + y) / (2 * SIZE)  # 왼쪽 위에서 오른쪽 아래로
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(top, bottom))
    mask = Image.new("L", (SIZE, SIZE), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, SIZE - 1, SIZE - 1), radius=112, fill=255)
    icon = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    icon.paste(grad, (0, 0), mask)

    d = ImageDraw.Draw(icon)
    font = ImageFont.truetype("C:/Windows/Fonts/malgunbd.ttf", 300)
    box = d.textbbox((0, 0), "나", font=font)
    w, h = box[2] - box[0], box[3] - box[1]
    d.text(((SIZE - w) / 2 - box[0], (SIZE - h) / 2 - box[1] - 10), "나", font=font, fill="white")
    d.ellipse((392, 70, 432, 110), fill="white")  # 오른쪽 위 작은 점: 알림 느낌
    return icon


if __name__ == "__main__":
    out = ROOT / "assets"
    out.mkdir(exist_ok=True)
    icon = draw()
    icon.save(out / "hub-512.png")
    icon.save(out / "hub.ico", sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)])
    print("만듦:", out / "hub.ico", out / "hub-512.png")
