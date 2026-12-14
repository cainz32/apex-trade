"""Shorts (vertical 1080x1920) narrado: o que mudou no Apex novo.

Voz: Piper (pt_BR). Legendas grandes no estilo shorts, uma parte do Apex por vez.
Uso:
  python shorts.py --antes atual-claro.png --novo novo-claro.png --escuro novo-escuro.png \
      --piper venv/bin/piper --voz voices/pt_BR-faber-medium.onnx --out apex-shorts.mp4
As capturas sao de uma tela 1920x1080 em 2x (3840x2160).
"""
from __future__ import annotations

import argparse
import subprocess
import tempfile
import wave
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H, FPS = 1080, 1920, 30
SW = 1920  # largura da tela capturada (pixels logicos)
ACCENT = (63, 211, 164)
YELLOW = (255, 216, 74)
INK = (240, 243, 248)
MUTED = (150, 158, 172)
FONTS = Path("/usr/share/fonts/opentype/inter")

# (titulo, fala, visual)
ROTEIRO = [
    ("", "O Apex ganhou cara nova. Olha o antes e o depois.", "abertura"),
    ("ANTES  →  DEPOIS", "Antes, muita informação espalhada pela tela. Agora, cada coisa no seu lugar.", "cortina"),
    ("TOPO", "No topo, uma linha só: o ativo, o tempo gráfico e a conta onde a ordem sai, com o patrimônio e o resultado do dia.", "topo"),
    ("GRÁFICO", "No gráfico, desenhos e zonas mais limpos. A ordem mostra a conta e quanto você ganha ou perde, e dá para zerar direto na linha.", "grafico"),
    ("BOLETA", "A boleta continua com o risco primeiro. Agora ela mostra numa barra quanto você perde e quanto ganha, e o resultado da última ordem.", "boleta"),
    ("LISTA E POSIÇÕES", "Do lado, a lista de ativos com a variação do dia. Embaixo, as posições de todas as contas.", "lista"),
    ("MODO ESCURO", "E tudo isso também no modo escuro.", "escuro"),
    ("", "Esse é o novo Apex.", "fim"),
]
DESTAQUE = {"apex", "antes", "depois", "agora", "topo", "ativo", "conta", "gráfico", "ordem", "zerar", "boleta", "risco", "perde",
            "ganha", "lista", "posições", "escuro", "novo", "nova", "limpos", "linha"}


def font(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONTS / name), size)


def ease(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


class Shot:
    def __init__(self, path: str) -> None:
        self.img = Image.open(path).convert("RGB")
        self.k = self.img.width / SW

        self.cache: dict[tuple, Image.Image] = {}

    def crop(self, x: float, y: float, w: float, h: float, out_w: int, out_h: int) -> Image.Image:
        box = tuple(round(v * self.k) for v in (x, y, x + w, y + h))
        key = (*box, out_w, out_h)
        if key not in self.cache:
            if len(self.cache) > 64:
                self.cache.clear()
            self.cache[key] = self.img.crop(box).resize((out_w, out_h), Image.LANCZOS)
        return self.cache[key]


def background() -> Image.Image:
    bg = Image.new("RGB", (W, H), (10, 12, 17))
    d = ImageDraw.Draw(bg)
    for i in range(H):
        c = int(14 * i / H)
        d.line((0, i, W, i), fill=(10 + c // 2, 12 + c // 2, 17 + c))
    glow = Image.new("RGB", (W, H), (0, 0, 0))
    ImageDraw.Draw(glow).ellipse((-300, -200, W + 300, 700), fill=(18, 60, 52))
    return Image.blend(bg, glow.filter(ImageFilter.GaussianBlur(160)), 0.35)


BG = None


def panel(frame: Image.Image, img: Image.Image, x: int, y: int, label: str = "", label_color=ACCENT) -> None:
    """Cola a imagem com cantos arredondados e sombra."""
    w, h = img.size
    shadow = Image.new("RGBA", (w + 80, h + 80), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((40, 50, w + 40, h + 50), radius=30, fill=(0, 0, 0, 150))
    frame.paste(shadow.filter(ImageFilter.GaussianBlur(22)), (x - 40, y - 40), shadow.filter(ImageFilter.GaussianBlur(22)))
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), radius=26, fill=255)
    frame.paste(img, (x, y), mask)
    ImageDraw.Draw(frame).rounded_rectangle((x, y, x + w - 1, y + h - 1), radius=26, outline=(58, 64, 78), width=2)
    if label:
        f = font("Inter-ExtraBold.otf", 30)
        tw = f.getlength(label)
        d = ImageDraw.Draw(frame)
        d.rounded_rectangle((x + 18, y + 18, x + 18 + tw + 32, y + 18 + 50), radius=25, fill=label_color)
        d.text((x + 34, y + 43), label, font=f, fill=(255, 255, 255), anchor="lm")


def headline(frame: Image.Image, text: str, alpha: float) -> None:
    if not text or alpha <= 0:
        return
    layer = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.text((W / 2, 150), "APEX · NOVA CARA", font=font("Inter-Bold.otf", 30), fill=(*ACCENT, int(255 * alpha)), anchor="mm")
    d.text((W / 2, 225), text, font=font("InterDisplay-Black.otf", 86), fill=(*INK, int(255 * alpha)), anchor="mm")
    frame.paste(Image.alpha_composite(frame.convert("RGBA"), layer).convert("RGB"))


def chunks(text: str) -> list[str]:
    words, out, cur = text.split(), [], []
    for w in words:
        cur.append(w)
        if len(" ".join(cur)) >= 14 or w.endswith((".", ",", ":")):
            out.append(" ".join(cur)); cur = []
    if cur:
        out.append(" ".join(cur))
    return out


def subtitle(frame: Image.Image, text: str, pop: float) -> None:
    """Legenda grande, branca com contorno; palavras-chave em amarelo; entra com um leve pulo."""
    if not text:
        return
    size = int(78 * (0.92 + 0.08 * ease(pop)))
    f = font("InterDisplay-Black.otf", size)
    words = text.split()
    widths = [f.getlength(w + " ") for w in words]
    total = sum(widths) - f.getlength(" ")
    x = (W - total) / 2
    y = 1700
    d = ImageDraw.Draw(frame)
    for w, ww in zip(words, widths):
        key = w.strip(".,:").lower() in DESTAQUE
        d.text((x, y), w.upper(), font=f, fill=YELLOW if key else (255, 255, 255), anchor="lm", stroke_width=7, stroke_fill=(0, 0, 0))
        x += f.getlength(w.upper() + " ")


def progress(frame: Image.Image, p: float) -> None:
    d = ImageDraw.Draw(frame)
    d.rectangle((0, 0, W, 8), fill=(40, 44, 54))
    d.rectangle((0, 0, round(W * p), 8), fill=ACCENT)


def wipe(a: Image.Image, b: Image.Image, p: float) -> Image.Image:
    x = round(a.width * p)
    out = a.copy()
    if x > 0:
        out.paste(b.crop((0, 0, x, b.height)), (0, 0))
    if 0 < x < a.width:
        d = ImageDraw.Draw(out)
        d.rectangle((x - 3, 0, x + 3, out.height), fill=(255, 255, 255))
        d.ellipse((x - 26, out.height / 2 - 26, x + 26, out.height / 2 + 26), fill=(255, 255, 255))
        d.text((x, out.height / 2), "‹›", font=font("Inter-Bold.otf", 26), fill=(40, 46, 58), anchor="mm")
    return out


def visual(kind: str, t: float, antes: Shot, novo: Shot, escuro: Shot) -> Image.Image:
    f = BG.copy()
    if kind == "abertura":
        a = antes.crop(0, 0, SW, 1080, 960, 540)
        b = novo.crop(0, 0, SW, 1080, 960, 540)
        panel(f, a, 60, 360, "ANTES", (232, 72, 85))
        panel(f, b, 60, 960, "DEPOIS")
        d = ImageDraw.Draw(f)
        d.text((W / 2, 170), "APEX", font=font("InterDisplay-Black.otf", 120), fill=INK, anchor="mm")
        d.text((W / 2, 265), "antes  x  depois", font=font("Inter-Bold.otf", 46), fill=ACCENT, anchor="mm")
    elif kind == "cortina":
        a = antes.crop(0, 0, SW, 1080, 1000, 562)
        b = novo.crop(0, 0, SW, 1080, 1000, 562)
        panel(f, wipe(a, b, 0.05 + 0.9 * ease((t - 0.15) / 0.7)), 40, 660)
    elif kind == "topo":
        panel(f, novo.crop(255, 4, 570, 48, 1000, 84), 40, 520, "")
        panel(f, novo.crop(1190, 4, 725, 48, 1000, 66), 40, 760, "")
        d = ImageDraw.Draw(f)
        d.text((60, 490), "Ativo e tempo gráfico", font=font("Inter-Bold.otf", 34), fill=MUTED, anchor="ls")
        d.text((60, 730), "Conta, patrimônio e resultado do dia", font=font("Inter-Bold.otf", 34), fill=MUTED, anchor="ls")
        z = 1 + 0.06 * t
        w0 = 1220 / z
        panel(f, novo.crop(1920 - w0 - 10, 0, w0, w0 * 0.42, 1000, 420), 40, 900, "NOVO")
    elif kind == "grafico":
        z = 1 + 0.10 * ease(t)
        w0 = 760 / z
        panel(f, novo.crop(330 + (760 - w0) * 0.3, 160 + (760 - w0) * 0.35, w0, w0, 1000, 1000), 40, 400)
    elif kind == "boleta":
        y0 = 58 + (1050 - 58 - 452) * ease((t - 0.1) / 0.8)
        panel(f, novo.crop(1572, y0, 348, 452, 900, 1169), 90, 360)
    elif kind == "lista":
        d = ImageDraw.Draw(f)
        d.text((60, 400), "Lista de ativos", font=font("Inter-Bold.otf", 34), fill=MUTED, anchor="ls")
        panel(f, novo.crop(56, 140, 256, 380, 560, 831), 260, 425)
        d = ImageDraw.Draw(f)
        d.text((60, 1300), "Posições de todas as contas", font=font("Inter-Bold.otf", 34), fill=MUTED, anchor="ls")
        panel(f, novo.crop(312, 925, 690, 125, 1000, 181), 40, 1325)
    elif kind == "escuro":
        a = novo.crop(990, 56, 930, 930, 1000, 1000)
        b = escuro.crop(990, 56, 930, 930, 1000, 1000)
        panel(f, wipe(a, b, 0.05 + 0.9 * ease((t - 0.1) / 0.65)), 40, 400)
    elif kind == "fim":
        d = ImageDraw.Draw(f)
        logo = Image.new("RGB", (220, 220))
        ld = ImageDraw.Draw(logo)
        for i in range(220):
            ld.line((0, i, 220, i), fill=(59 + (18 - 59) * i // 220, 130 + (163 - 130) * i // 220, 246 + (124 - 246) * i // 220))
        mask = Image.new("L", (220, 220), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, 219, 219), radius=56, fill=255)
        f.paste(logo, (W // 2 - 110, 640), mask)
        d.text((W / 2, 750), "A", font=font("InterDisplay-Black.otf", 140), fill=(255, 255, 255), anchor="mm")
        d.text((W / 2, 980), "apex", font=font("InterDisplay-Black.otf", 120), fill=INK, anchor="mm")
        d.text((W / 2, 1080), "nova cara", font=font("Inter-Bold.otf", 48), fill=ACCENT, anchor="mm")
    return f


def tts(piper: str, voz: str, text: str, out: Path) -> float:
    subprocess.run([piper, "-m", voz, "-f", str(out), "--length-scale", "0.95"], input=text.encode(), check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with wave.open(str(out)) as w:
        return w.getnframes() / w.getframerate()


def build(args: argparse.Namespace) -> None:
    global BG
    BG = background()
    antes, novo, escuro = Shot(args.antes), Shot(args.novo), Shot(args.escuro)
    tmp = Path(tempfile.mkdtemp())
    pause = 0.35
    parts = []
    for i, (title, fala, kind) in enumerate(ROTEIRO):
        wav = tmp / f"p{i}.wav"
        dur = tts(args.piper, args.voz, fala, wav)
        parts.append((title, fala, kind, wav, dur + pause))
    # audio: falas com pausa entre elas
    with wave.open(str(parts[0][3])) as w0:
        params = w0.getparams()
    narr = tmp / "narracao.wav"
    with wave.open(str(narr), "wb") as out:
        out.setparams(params)
        for _, _, _, wav, seg in parts:
            with wave.open(str(wav)) as w:
                frames = w.readframes(w.getnframes())
                out.writeframes(frames)
                pad = round((seg - w.getnframes() / w.getframerate()) * w.getframerate())
                out.writeframes(b"\x00\x00" * params.nchannels * max(0, pad))
    total = sum(p[4] for p in parts)
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
           "-i", str(narr), "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "160k", "-af", "loudnorm=I=-16:TP=-1.5", "-shortest", "-movflags", "+faststart", args.out]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    elapsed = 0.0
    for title, fala, kind, _, seg in parts:
        n = max(1, round(seg * FPS))
        cs = chunks(fala)
        weights = [len(c) + 4 for c in cs]
        speak = seg - pause
        for i in range(n):
            t = i / max(1, n - 1)
            sec = i / FPS
            frame = visual(kind, t, antes, novo, escuro)
            headline(frame, title, min(1.0, sec / 0.25))
            # legenda do trecho falado agora (proporcional ao tamanho de cada pedaço)
            acc, cur, start = 0.0, cs[-1], 0.0
            for c, wgt in zip(cs, weights):
                span = speak * wgt / sum(weights)
                if sec < acc + span:
                    cur, start = c, acc
                    break
                acc += span
            subtitle(frame, cur, (sec - start) / 0.12)
            progress(frame, (elapsed + sec) / total)
            proc.stdin.write(frame.tobytes())
        elapsed += seg
    proc.stdin.close()
    if proc.wait() != 0:
        raise SystemExit("ffmpeg falhou")
    print(f"{args.out}: {elapsed:.1f} s")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--antes", required=True)
    ap.add_argument("--novo", required=True)
    ap.add_argument("--escuro", required=True)
    ap.add_argument("--piper", required=True)
    ap.add_argument("--voz", required=True)
    ap.add_argument("--out", required=True)
    build(ap.parse_args())
