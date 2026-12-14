"""Video de transicao "antes e depois" de uma tela do Apex (ex.: topo limpo).

Recebe duas capturas do mesmo tamanho (de preferencia em 2x, ex.: 3840x2160 de uma tela 1920x1080) e monta
um MP4 1920x1080 a 30 fps: abertura, tela inteira do antes, zoom na area que mudou, cortina para o depois,
zoom de volta, comparacao lado a lado e encerramento.

Uso:
  python antes_depois.py --antes antes.png --depois depois.png --out apex-antes-depois.mp4 \
      --zoom 730,0,1190 --titulo "Topo limpo" --subtitulo "menos informacao, mais grafico"

--zoom x,y,largura: area (em pixels da tela 1920x1080) que aparece ampliada; a altura segue 16:9.
--faixa y,altura: faixa usada na comparacao lado a lado (padrao: o topo, 0,52).
Precisa de Pillow e do ffmpeg no PATH.
"""
from __future__ import annotations

import argparse
import math
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H, FPS = 1920, 1080, 30
BG = (14, 16, 21)
INK = (236, 239, 244)
MUTED = (150, 158, 172)
ACCENT = (63, 211, 164)
RED = (232, 72, 85)

FONT_DIRS = ["/usr/share/fonts/opentype/inter", "C:/Windows/Fonts", "/System/Library/Fonts"]


def font(weight: str, size: int) -> ImageFont.FreeTypeFont:
    names = {"bold": ["Inter-Bold.otf", "arialbd.ttf"], "semi": ["Inter-SemiBold.otf", "arialbd.ttf"],
             "medium": ["Inter-Medium.otf", "arial.ttf"], "regular": ["Inter-Regular.otf", "arial.ttf"]}[weight]
    for d in FONT_DIRS:
        for n in names:
            p = Path(d) / n
            if p.exists():
                return ImageFont.truetype(str(p), size)
    return ImageFont.load_default(size)


def ease(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


class Source:
    """Captura em alta resolucao; recortes em coordenadas da tela 1920x1080."""

    def __init__(self, path: str) -> None:
        self.img = Image.open(path).convert("RGB")
        self.k = self.img.width / W
        self.full = self.img.resize((W, H), Image.LANCZOS)

    def view(self, x: float, y: float, w: float) -> Image.Image:
        h = w * H / W
        if w >= W - 0.5:
            return self.full.copy()
        box = tuple(round(v * self.k) for v in (x, y, x + w, y + h))
        return self.img.crop(box).resize((W, H), Image.BICUBIC)


def pill(frame: Image.Image, text: str, color: tuple[int, int, int], center_x: int, y: int, alpha: float = 1.0, size: int = 40) -> None:
    if alpha <= 0:
        return
    f = font("bold", size)
    tw = f.getlength(text)
    pad_x, h = size * 0.8, size * 1.7
    layer = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x0 = center_x - tw / 2 - pad_x
    shadow = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((x0, y + 8, x0 + tw + 2 * pad_x, y + h + 8), radius=h / 2, fill=(0, 0, 0, int(90 * alpha)))
    layer = Image.alpha_composite(layer, shadow.filter(ImageFilter.GaussianBlur(14)))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle((x0, y, x0 + tw + 2 * pad_x, y + h), radius=h / 2, fill=(*color, int(245 * alpha)))
    d.text((center_x, y + h / 2), text, font=f, fill=(255, 255, 255, int(255 * alpha)), anchor="mm")
    frame.paste(Image.alpha_composite(frame.convert("RGBA"), layer).convert("RGB"))


def caption(frame: Image.Image, text: str, alpha: float, y0: float = H - 150) -> None:
    if alpha <= 0 or not text:
        return
    f = font("medium", 34)
    tw = f.getlength(text)
    layer = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x0 = (W - tw) / 2 - 34
    d.rounded_rectangle((x0, y0, x0 + tw + 68, y0 + 74), radius=18, fill=(14, 16, 21, int(225 * alpha)))
    d.text((W / 2, y0 + 37), text, font=f, fill=(*INK, int(255 * alpha)), anchor="mm")
    frame.paste(Image.alpha_composite(frame.convert("RGBA"), layer).convert("RGB"))


def card(title: str, subtitle: str, kicker: str, alpha: float) -> Image.Image:
    frame = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(frame)
    for i in range(H):  # leve degrade
        c = int(6 * i / H)
        d.line((0, i, W, i), fill=(BG[0] + c, BG[1] + c, BG[2] + c + 2))
    a = int(255 * alpha)
    layer = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    ld.text((W / 2, H / 2 - 120), kicker, font=font("semi", 34), fill=(*ACCENT, a), anchor="mm")
    ld.text((W / 2, H / 2), title, font=font("bold", 120), fill=(*INK, a), anchor="mm")
    if subtitle:
        ld.text((W / 2, H / 2 + 110), subtitle, font=font("regular", 40), fill=(*MUTED, a), anchor="mm")
    frame.paste(Image.alpha_composite(frame.convert("RGBA"), layer).convert("RGB"))
    return frame


def spot(frame: Image.Image, bottom: float, alpha: float) -> Image.Image:
    """Escurece tudo abaixo da faixa que mudou (o olho vai direto para ela)."""
    if alpha <= 0 or bottom >= H:
        return frame
    y = max(0, round(bottom))
    shade = Image.new("RGB", (W, H - y), (8, 10, 14))
    lower = Image.blend(frame.crop((0, y, W, H)), shade, 0.62 * alpha)
    out = frame.copy()
    out.paste(lower, (0, y))
    if alpha > 0.05:
        ImageDraw.Draw(out).line((0, y, W, y), fill=(*ACCENT, ), width=max(1, round(3 * alpha)))
    return out


def wipe(a: Image.Image, b: Image.Image, p: float) -> Image.Image:
    """Cortina: o depois entra da esquerda para a direita, com a linha divisoria."""
    x = round(W * p)
    out = a.copy()
    if x > 0:
        out.paste(b.crop((0, 0, x, H)), (0, 0))
    if 0 < x < W:
        d = ImageDraw.Draw(out)
        d.rectangle((x - 3, 0, x + 3, H), fill=(255, 255, 255))
        r = 34
        d.ellipse((x - r, H / 2 - r, x + r, H / 2 + r), fill=(255, 255, 255), outline=(200, 205, 214), width=2)
        f = font("bold", 26)
        d.text((x, H / 2), "‹ ›", font=f, fill=(40, 46, 58), anchor="mm")
    return out


def compare(antes: Source, depois: Source, x: float, y: float, h: float, alpha: float) -> Image.Image:
    frame = card("", "", "", 1.0)
    strip_w = W - 160
    scale = strip_w / (W - x)
    sh = round(h * scale)
    a = antes.img.crop((round(x * antes.k), round(y * antes.k), antes.img.width, round((y + h) * antes.k))).resize((strip_w, sh), Image.LANCZOS)
    b = depois.img.crop((round(x * depois.k), round(y * depois.k), depois.img.width, round((y + h) * depois.k))).resize((strip_w, sh), Image.LANCZOS)
    d = ImageDraw.Draw(frame)
    top = H / 2 - sh - 70
    for i, (img, label, color) in enumerate(((a, "ANTES", RED), (b, "DEPOIS", ACCENT))):
        yy = round(top + i * (sh + 140))
        d.text((80, yy - 46), label, font=font("bold", 38), fill=color, anchor="lm")
        frame.paste(img, (80, yy))
        d.rounded_rectangle((78, yy - 2, 80 + strip_w + 2, yy + sh + 2), radius=6, outline=color, width=3)
    if alpha < 1:
        frame = Image.blend(Image.new("RGB", (W, H), BG), frame, alpha)
    return frame


def build(args: argparse.Namespace) -> None:
    antes, depois = Source(args.antes), Source(args.depois)
    zx, zy, zw = (float(v) for v in args.zoom.split(","))
    fy, fh = (float(v) for v in args.faixa.split(","))
    full = (0.0, 0.0, float(W))
    zoom = (zx, zy, zw)
    # fim da faixa (em pixels do video) para cada enquadramento
    edge = lambda view: (fy + fh - view[1]) * W / view[2]  # noqa: E731
    cap_y = edge(zoom) + 120

    def at(t: float, a: tuple, b: tuple) -> tuple:
        e = ease(t)
        return tuple(lerp(x, y, e) for x, y in zip(a, b))

    scenes: list[tuple[float, callable]] = []

    def scene(seconds: float):
        def deco(fn):
            scenes.append((seconds, fn))
            return fn
        return deco

    @scene(1.6)
    def _titulo(t):
        return card(args.titulo, args.subtitulo, "APEX 2.0", min(1, t / 0.25) * min(1, (1 - t) / 0.2 + 0.0001))

    @scene(1.6)
    def _antes(t):
        f = antes.full.copy()
        if t < 0.15:
            f = Image.blend(Image.new("RGB", (W, H), BG), f, t / 0.15)
        pill(f, "ANTES", RED, W // 2, H - 170, min(1, t / 0.2))
        return f

    @scene(1.0)
    def _zoom_in(t):
        v = at(t, full, zoom)
        return spot(antes.view(*v), edge(v), ease(t))

    @scene(1.5)
    def _antes_zoom(t):
        f = spot(antes.view(*zoom), edge(zoom), 1)
        caption(f, args.nota_antes, min(1, t / 0.2) * min(1, (1 - t) / 0.15), cap_y)
        return f

    @scene(1.4)
    def _cortina(t):
        return spot(wipe(antes.view(*zoom), depois.view(*zoom), ease(t)), edge(zoom), 1)

    @scene(1.7)
    def _depois_zoom(t):
        f = spot(depois.view(*zoom), edge(zoom), 1)
        caption(f, args.nota_depois, min(1, t / 0.2) * min(1, (1 - t) / 0.15), cap_y)
        return f

    @scene(1.0)
    def _zoom_out(t):
        v = at(t, zoom, full)
        return spot(depois.view(*v), edge(v), 1 - ease(t))

    @scene(1.6)
    def _depois(t):
        f = depois.full.copy()
        pill(f, "DEPOIS", ACCENT, W // 2, H - 170, min(1, t / 0.2))
        return f

    @scene(2.6)
    def _lado_a_lado(t):
        return compare(antes, depois, zx, fy, fh, min(1, t / 0.2) * min(1, (1 - t) / 0.12 + 0.0001))

    @scene(1.3)
    def _fim(t):
        return card(args.fim, "", "APEX 2.0", min(1, t / 0.25) * min(1, (1 - t) / 0.25 + 0.0001))

    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
           "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", args.out]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    total = 0
    for seconds, fn in scenes:
        n = max(1, round(seconds * FPS))
        for i in range(n):
            frame = fn(i / max(1, n - 1))
            proc.stdin.write(frame.tobytes())
            total += 1
    proc.stdin.close()
    if proc.wait() != 0:
        raise SystemExit("ffmpeg falhou")
    print(f"{args.out}: {total} quadros, {total / FPS:.1f} s")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--antes", required=True)
    ap.add_argument("--depois", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--zoom", default="730,0,1190")
    ap.add_argument("--faixa", default="0,52")
    ap.add_argument("--titulo", default="Topo limpo")
    ap.add_argument("--subtitulo", default="menos informação, mais gráfico")
    ap.add_argument("--nota-antes", default="Antes: números da conta, rota e o nome em cada botão")
    ap.add_argument("--nota-depois", default="Depois: patrimônio e resultado; botões viram ícones")
    ap.add_argument("--fim", default="Apex 2.0")
    build(ap.parse_args())
