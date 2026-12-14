"""Gera frontend/src/theme-light.css a partir do tema escuro (styles.css + theme-b.css).

Rode de novo sempre que mudar cores do tema escuro:  python scripts/gerar_tema_claro.py
Fundos neutros escuros viram claros (mantendo a ordem de elevação), texto claro vira escuro,
sobreposições brancas/pretas viram tons de azul-acinzentado e cores de destaque ficam iguais.
"""
from __future__ import annotations

import colorsys
import re
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "frontend" / "src"
SCOPE = 'html[data-theme="light"]'
INK = (15, 23, 42)  # base das sombras/linhas no claro

HEX = re.compile(r"#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b")
RGBA = re.compile(r"rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)")
BG_PROPS = {"background", "background-color", "background-image"}
TEXT_PROPS = {"color", "fill", "caret-color", "-webkit-text-fill-color"}
LINE_PROPS = {"border", "border-color", "border-top", "border-bottom", "border-left", "border-right", "border-top-color",
              "outline", "outline-color", "stroke", "border-bottom-color"}
SHADOW_PROPS = {"box-shadow", "text-shadow", "filter"}


def lum(r: int, g: int, b: int) -> float:
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255


def sat(r: int, g: int, b: int) -> float:
    return colorsys.rgb_to_hls(r / 255, g / 255, b / 255)[2]


def with_l(r: int, g: int, b: int, target: float) -> tuple[int, int, int]:
    h, _, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
    rr, gg, bb = colorsys.hls_to_rgb(h, max(0.0, min(1.0, target)), min(s, 0.18))
    return round(rr * 255), round(gg * 255), round(bb * 255)


def fmt(rgb: tuple[int, int, int], a: float | None) -> str:
    if a is None or a >= 0.999:
        return "#%02x%02x%02x" % rgb
    return f"rgba({rgb[0]}, {rgb[1]}, {rgb[2]}, {round(a, 3)})"


def convert(r: int, g: int, b: int, a: float | None, kind: str) -> str | None:
    L = lum(r, g, b)
    neutral = sat(r, g, b) < 0.3 or (max(r, g, b) - min(r, g, b)) < 40
    if not neutral:
        # Texto/ícone colorido claro (feito para fundo escuro): escurece mantendo o tom, para ler no branco.
        if kind in ("text", "line") and L > 0.55:
            h, _, s_ = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
            rr, gg, bb = colorsys.hls_to_rgb(h, 0.36, min(1.0, s_ * 0.9 + 0.1))
            return fmt((round(rr * 255), round(gg * 255), round(bb * 255)), a)
        return None  # verde/vermelho/azul de destaque: igual nos dois temas
    alpha = 1.0 if a is None else a
    if kind == "bg":
        if L > 0.85 and alpha < 0.5:  # brilho branco por cima (hover/realce)
            return fmt(INK, alpha * 0.9)
        if L < 0.06 and alpha < 0.95:  # véu preto (campos, trilhos)
            return fmt(INK, min(0.08, alpha * 0.25))
        if L < 0.45:  # superfícies: quanto mais "alta" no escuro, mais branca no claro
            target = 0.93 + (L - 0.04) * 0.75
            return fmt(with_l(r, g, b, min(1.0, target)), a if alpha < 0.999 else None if alpha >= 0.999 else a)
        return None
    if kind == "text":
        if L > 0.45:
            return fmt(with_l(r, g, b, max(0.1, 1.0 - L - 0.02)), a)
        if L < 0.15:  # texto escuro sobre botão claro (ex.: botão azul): continua
            return None
        return None
    if kind == "line":
        if L > 0.6:
            return fmt(INK, min(0.16, alpha * 0.9))
        if L < 0.2:
            return fmt(with_l(r, g, b, 0.9), a)
        return None
    if kind == "shadow":
        if L < 0.1:
            return fmt(INK, alpha * 0.3)
        if L > 0.85:
            return fmt((255, 255, 255), min(0.9, alpha * 4))
        return None
    return None


def convert_value(prop: str, value: str) -> str | None:
    kind = "bg" if prop in BG_PROPS else "text" if prop in TEXT_PROPS else "line" if prop in LINE_PROPS else "shadow" if prop in SHADOW_PROPS else None
    if prop.startswith("--"):
        kind = "var"
    if kind is None:
        return None
    changed = False

    def repl_rgba(m: re.Match[str]) -> str:
        nonlocal changed
        r, g, b = int(m[1]), int(m[2]), int(m[3])
        a = float(m[4]) if m[4] is not None else None
        out = convert(r, g, b, a, kind)
        if out is None:
            return m[0]
        changed = True
        return out

    def repl_hex(m: re.Match[str]) -> str:
        nonlocal changed
        h = m[1]
        if len(h) == 3:
            h = "".join(c * 2 for c in h)
        out = convert(int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), None, kind)
        if out is None:
            return m[0]
        changed = True
        return out

    if kind == "var":
        return None  # variáveis do tema são definidas à mão abaixo
    new = RGBA.sub(repl_rgba, value)
    new = HEX.sub(repl_hex, new)
    return new if changed else None


def rules(css: str):
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    i = 0
    stack: list[str] = []
    while i < len(css):
        brace = css.find("{", i)
        close = css.find("}", i)
        if brace == -1 and close == -1:
            break
        if close != -1 and (brace == -1 or close < brace):
            if stack:
                stack.pop()
            i = close + 1
            continue
        head = css[i:brace].strip()
        if head.startswith("@media") or head.startswith("@supports"):
            stack.append(head)
            i = brace + 1
            continue
        if head.startswith("@keyframes") or head.startswith("@font-face"):
            depth = 0
            j = brace
            while j < len(css):
                if css[j] == "{":
                    depth += 1
                elif css[j] == "}":
                    depth -= 1
                    if depth == 0:
                        break
                j += 1
            i = j + 1
            continue
        end = css.find("}", brace)
        yield (stack[-1] if stack else None), head, css[brace + 1:end]
        i = end + 1


def scoped(selector: str) -> str:
    parts = []
    for sel in selector.split(","):
        sel = sel.strip()
        if not sel:
            continue
        if sel in (":root", "html"):
            parts.append(SCOPE)
        elif sel.startswith("html"):
            parts.append(SCOPE + sel[4:])
        else:
            parts.append(f"{SCOPE} {sel}")
    return ", ".join(parts)


def main() -> None:
    out = [
        "/* GERADO por scripts/gerar_tema_claro.py: nao edite a mao. Ajustes manuais ficam em theme-light-manual.css. */",
        f"{SCOPE} {{ color-scheme: light; --b-ink: #172033; --b-muted: #556074; --b-dim: #808a9c; --b-up: #0f9f74; --b-down: #e0384f; "
        "--b-accent: #2f6fd6; --b-glass: rgba(255, 255, 255, .78); --b-line: rgba(15, 23, 42, .12); "
        "--db-pos: #0f9f74; --db-neg: #e0384f; --db-surface: #ffffff; }",
        f"{SCOPE} body {{ background: radial-gradient(1200px 700px at 30% 15%, #ffffff 0%, #f1f4f9 55%, #e9edf4 100%); color: var(--b-ink); }}",
    ]
    for name in ("styles.css", "theme-b.css"):
        for media, selector, body in rules((SRC / name).read_text(encoding="utf-8")):
            if selector.startswith(("html, body", ":root")) and selector != ":root":
                continue
            decls = []
            for decl in body.split(";"):
                if ":" not in decl:
                    continue
                prop, value = decl.split(":", 1)
                prop = prop.strip().lower()
                new = convert_value(prop, value.strip())
                if new is not None:
                    decls.append(f"{prop}: {new}")
            if decls and selector:
                rule = f"{scoped(selector)} {{ {'; '.join(decls)}; }}"
                out.append(f"{media} {{ {rule} }}" if media else rule)
    (SRC / "theme-light.css").write_text("\n".join(out) + "\n", encoding="utf-8")
    print(f"theme-light.css: {len(out)} regras")


if __name__ == "__main__":
    main()
