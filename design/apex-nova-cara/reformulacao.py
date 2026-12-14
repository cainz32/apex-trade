"""Video da reformulacao do Apex: o atual vira o novo (cortina), passeio de zoom pelas partes do novo
(topo, grafico, boleta, lista e posicoes), modo escuro e comparacao com a cortina indo e voltando.

Uso:
  python reformulacao.py --antes atual-claro.png --novo novo-claro.png --escuro novo-escuro.png --out apex-nova-cara.mp4
As capturas sao de uma tela 1920x1080 (de preferencia em 2x). Precisa de Pillow e do ffmpeg no PATH.
"""
from __future__ import annotations

import argparse
import math
import subprocess
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "apex-terminal" / "scripts" / "video"))
from antes_depois import ACCENT, BG, FPS, H, RED, W, Source, caption, card, ease, lerp, pill, wipe  # noqa: E402

FULL = (0.0, 0.0, float(W))
# Passeio pelo novo: (regiao x, y, largura em pixels da tela 1920x1080; legenda; altura da legenda opcional)
TOUR = [
    ((1080.0, 0.0, 840.0), "Topo: ativo, tempo gráfico e a conta numa linha só"),
    ((300.0, 50.0, 1290.0), "Gráfico: desenhos, zonas e sessões mais limpos; a ordem mostra conta, US$ e R"),
    ((1110.0, 40.0, 810.0), "Boleta: risco primeiro, lote por conta e o R:R na hora"),
    ((1110.0, 480.0, 810.0), "Resultado de cada ordem na boleta e gestão em um clique"),
    ((40.0, 520.0, 1000.0), "Lista com variação do dia e posições de todas as contas", 60.0),
]


def build(args: argparse.Namespace) -> None:
    antes, novo, escuro = Source(args.antes), Source(args.novo), Source(args.escuro)
    scenes: list[tuple[float, callable]] = []

    def scene(seconds: float):
        def deco(fn):
            scenes.append((seconds, fn))
            return fn
        return deco

    def fade(t: float, a: float = 0.18, b: float = 0.15) -> float:
        return max(0.0, min(1.0, t / a, (1 - t) / b if b else 1))

    def move(src: Source, a: tuple, b: tuple, t: float) -> Image.Image:
        e = ease(t)
        return src.view(*(lerp(p, q, e) for p, q in zip(a, b)))

    @scene(1.9)
    def _titulo(t):
        return card("Nova cara", "gráfico, boleta, lista e posições reformulados", "APEX", fade(t, 0.2, 0.18))

    @scene(1.8)
    def _hoje(t):
        f = antes.full.copy()
        if t < 0.12:
            f = Image.blend(Image.new("RGB", (W, H), BG), f, t / 0.12)
        pill(f, "HOJE", RED, W // 2, H - 170, min(1, t / 0.2))
        return f

    @scene(1.7)
    def _cortina(t):
        return wipe(antes.full, novo.full, ease(t))

    @scene(1.5)
    def _novo(t):
        f = novo.full.copy()
        pill(f, "NOVO", ACCENT, W // 2, H - 170, min(1, t / 0.2))
        return f

    prev = FULL
    for region, text, *rest in TOUR:
        a = prev
        cap_y = rest[0] if rest else H - 150

        @scene(0.95)
        def _vai(t, a=a, b=region):
            return move(novo, a, b, t)

        @scene(1.9)
        def _mostra(t, r=region, text=text, cy=cap_y):
            f = novo.view(*r)
            caption(f, text, fade(t, 0.15, 0.12), cy)
            return f

        prev = region

    @scene(0.95)
    def _volta(t, a=prev):
        return move(novo, a, FULL, t)

    @scene(1.5)
    def _para_escuro(t):
        return wipe(novo.full, escuro.full, ease(t))

    @scene(1.7)
    def _escuro(t):
        f = escuro.full.copy()
        pill(f, "MODO ESCURO", (90, 100, 120), W // 2, H - 170, min(1, t / 0.2))
        return f

    @scene(3.0)
    def _compara(t):
        # cortina indo e voltando: hoje (esquerda) x novo (direita)
        p = 0.5 + 0.32 * math.sin(t * math.pi * 2)
        f = wipe(novo.full, antes.full, p)
        pill(f, "HOJE", RED, max(110, round(W * p / 2)), 40, 1, size=30)
        pill(f, "NOVO", ACCENT, min(W - 110, round(W * p + W * (1 - p) / 2)), 40, 1, size=30)
        return f

    @scene(1.6)
    def _fim(t):
        return card("Apex", "nova cara", "", fade(t, 0.2, 0.25))

    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
           "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", args.out]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    total = 0
    for seconds, fn in scenes:
        n = max(1, round(seconds * FPS))
        for i in range(n):
            proc.stdin.write(fn(i / max(1, n - 1)).tobytes())
            total += 1
    proc.stdin.close()
    if proc.wait() != 0:
        raise SystemExit("ffmpeg falhou")
    print(f"{args.out}: {total} quadros, {total / FPS:.1f} s")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--antes", required=True)
    ap.add_argument("--novo", required=True)
    ap.add_argument("--escuro", required=True)
    ap.add_argument("--out", required=True)
    build(ap.parse_args())
