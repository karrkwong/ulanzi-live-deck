#!/usr/bin/env python3
"""Generate crisp 196x196 PNG icons and lightweight animated state GIFs (<200KB)
for Ulanzi Live Deck without any external image dependencies.
"""
from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT_DIR = Path(__file__).resolve().parent.parent
RES_DIR = ROOT_DIR / "plugin" / "io.github.karrkwong.livedeck.ulanziPlugin" / "resources"
STATES_DIR = RES_DIR / "states"

SIZE = 196
RADIUS = 28
NUM_FRAMES = 18
FRAME_MS = 60


def hex_to_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def mix(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    t = max(0.0, min(1.0, t))
    return tuple(int(round(a[i] * (1.0 - t) + b[i] * t)) for i in range(3))


def load_font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "/System/Library/Fonts/SFNS.ttf",
        "/System/Library/Fonts/SFNSDisplay.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/Library/Fonts/Arial Bold.ttf",
        "/Library/Fonts/Arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ]
    if not bold:
        candidates = [
            "/System/Library/Fonts/SFNS.ttf",
            "/System/Library/Fonts/Helvetica.ttc",
            "/Library/Fonts/Arial.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
    for p in candidates:
        if Path(p).is_file():
            try:
                return ImageFont.truetype(p, size=size)
            except Exception:
                continue
    return ImageFont.load_default()


def build_perimeter(inset: int = 10, r: int = 24, step: int = 3) -> list[tuple[float, float]]:
    """Sample points evenly along a rounded-rectangle border for smooth orbiting glow."""
    x0, y0 = inset, inset
    x1, y1 = SIZE - inset, SIZE - inset
    pts: list[tuple[float, float]] = []

    def add_line(ax: float, ay: float, bx: float, by: float) -> None:
        dist = math.hypot(bx - ax, by - ay)
        n = max(1, int(dist / step))
        for i in range(n):
            u = i / n
            pts.append((ax + (bx - ax) * u, ay + (by - ay) * u))

    def add_arc(cx: float, cy: float, a0: float, a1: float) -> None:
        arc_len = abs(a1 - a0) * r
        n = max(2, int(arc_len / step))
        for i in range(n):
            ang = a0 + (a1 - a0) * (i / n)
            pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))

    add_line(x0 + r, y0, x1 - r, y0)
    add_arc(x1 - r, y0 + r, -math.pi / 2, 0.0)
    add_line(x1, y0 + r, x1, y1 - r)
    add_arc(x1 - r, y1 - r, 0.0, math.pi / 2)
    add_line(x1 - r, y1, x0 + r, y1)
    add_arc(x0 + r, y1 - r, math.pi / 2, math.pi)
    add_line(x0, y1 - r, x0, y0 + r)
    add_arc(x0 + r, y0 + r, math.pi, 3 * math.pi / 2)
    return pts


PERIMETER = build_perimeter()


def draw_centered_text(draw: ImageDraw.ImageDraw, text: str, cx: int, cy: int, font, fill) -> None:
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = cx - tw // 2 - bbox[0]
    ty = cy - th // 2 - bbox[1]
    draw.text((tx, ty), text, font=font, fill=fill)


def draw_glyph(draw: ImageDraw.ImageDraw, glyph: str, cx: int, cy: int, color: tuple[int, int, int, int]) -> None:
    """Crisp geometric vector glyphs drawn cleanly with Pillow primitives."""
    if glyph == "idle_dot":
        # Outer subtle ring + calm inner dot
        draw.ellipse((cx - 32, cy - 32, cx + 32, cy + 32), outline=color, width=5)
        draw.ellipse((cx - 11, cy - 11, cx + 11, cy + 11), fill=color)
    elif glyph == "pulse":
        # Concentric signal rings + bright core
        draw.ellipse((cx - 36, cy - 36, cx + 36, cy + 36), outline=(*color[:3], 130), width=4)
        draw.ellipse((cx - 23, cy - 23, cx + 23, cy + 23), outline=color, width=5)
        draw.ellipse((cx - 10, cy - 10, cx + 10, cy + 10), fill=(255, 255, 255, 245))
    elif glyph == "alert":
        # Warning triangle + exclamation
        top = (cx, cy - 34)
        bl = (cx - 36, cy + 26)
        br = (cx + 36, cy + 26)
        draw.polygon([top, br, bl], fill=(*color[:3], 45), outline=color, width=6)
        draw.line([(cx, cy - 15), (cx, cy + 5)], fill=(255, 255, 255, 250), width=6)
        draw.ellipse((cx - 4, cy + 12, cx + 4, cy + 20), fill=(255, 255, 255, 250))
    elif glyph == "check":
        # Emerald circle + bold checkmark
        draw.ellipse((cx - 34, cy - 34, cx + 34, cy + 34), fill=(*color[:3], 50), outline=color, width=6)
        draw.line([(cx - 17, cy + 1), (cx - 4, cy + 15), (cx + 19, cy - 13)], fill=(255, 255, 255, 250), width=7)
    elif glyph == "error":
        # Crimson circle + bold X
        draw.ellipse((cx - 34, cy - 34, cx + 34, cy + 34), fill=(*color[:3], 55), outline=color, width=6)
        draw.line([(cx - 14, cy - 14), (cx + 14, cy + 14)], fill=(255, 255, 255, 250), width=7)
        draw.line([(cx + 14, cy - 14), (cx - 14, cy + 14)], fill=(255, 255, 255, 250), width=7)
    elif glyph == "bolt":
        # Action trigger / play-bolt icon
        pts = [
            (cx + 4, cy - 34),
            (cx - 22, cy + 4),
            (cx - 2, cy + 4),
            (cx - 8, cy + 34),
            (cx + 22, cy - 4),
            (cx + 2, cy - 4),
        ]
        draw.polygon(pts, fill=color)
    elif glyph == "metric":
        # Vertical equalizer / chart bars inside card
        draw.rounded_rectangle((cx - 34, cy - 30, cx + 34, cy + 30), radius=10, outline=(*color[:3], 120), width=3)
        bars = [(-20, 4, 18), (-4, -14, 18), (12, -4, 18)]
        for bx, top_y, bot_y in bars:
            draw.rounded_rectangle((cx + bx - 5, cy + top_y, cx + bx + 5, cy + bot_y), radius=3, fill=color)
    elif glyph == "strip":
        # Wide progress bar emblem
        draw.rounded_rectangle((cx - 48, cy - 24, cx + 48, cy + 24), radius=12, outline=color, width=4)
        draw.rounded_rectangle((cx - 36, cy - 6, cx + 14, cy + 6), radius=5, fill=color)
        draw.rounded_rectangle((cx - 36, cy - 6, cx + 36, cy + 6), radius=5, outline=(*color[:3], 130), width=2)
    elif glyph == "lamp":
        # Beacon emblem
        draw.ellipse((cx - 36, cy - 36, cx + 36, cy + 36), outline=(*color[:3], 130), width=4)
        draw.ellipse((cx - 18, cy - 18, cx + 18, cy + 18), fill=color)
    elif glyph == "brand":
        # Live Deck icon: sleek deck frame with active dot + wide bar
        draw.rounded_rectangle((cx - 46, cy - 40, cx + 46, cy + 40), radius=16, fill=(24, 30, 45, 255), outline=color, width=5)
        draw.ellipse((cx - 28, cy - 22, cx - 8, cy - 2), fill=(56, 189, 248, 255))
        draw.ellipse((cx + 8, cy - 22, cx + 28, cy - 2), fill=(62, 207, 107, 255))
        draw.rounded_rectangle((cx - 28, cy + 10, cx + 28, cy + 24), radius=6, fill=(167, 139, 250, 255))


def render_static_card(
    out_path: Path,
    accent_hex: str,
    label: str,
    glyph: str,
    border_hex: str = "#2A3142",
    bg_hex: str = "#131720",
    label_hex: str = "#CBD5E1",
) -> None:
    accent = hex_to_rgb(accent_hex)
    border = hex_to_rgb(border_hex)
    bg = hex_to_rgb(bg_hex)
    label_col = hex_to_rgb(label_hex)

    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 255))
    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle((8, 8, SIZE - 8, SIZE - 8), radius=RADIUS, fill=(*bg, 255), outline=(*border, 255), width=3)
    # Subtle top accent bar
    draw.rounded_rectangle((26, 14, SIZE - 26, 20), radius=3, fill=(*accent, 210))

    draw_glyph(draw, glyph, SIZE // 2, 82, (*accent, 255))

    if label:
        font = load_font(22 if len(label) <= 7 else 19)
        draw_centered_text(draw, label, SIZE // 2, 152, font, (*label_col, 255))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(out_path, format="PNG", optimize=True)


def render_animated_gif(
    out_path: Path,
    accent_hex: str,
    bg_low_hex: str,
    bg_high_hex: str,
    label: str,
    glyph: str,
    rapid: bool = False,
) -> int:
    accent = hex_to_rgb(accent_hex)
    bright = mix(accent, (255, 255, 255), 0.68)
    bg_low = hex_to_rgb(bg_low_hex)
    bg_high = hex_to_rgb(bg_high_hex)

    n_frames = 14 if rapid else NUM_FRAMES
    frame_ms = 50 if rapid else FRAME_MS
    n_pts = len(PERIMETER)
    font = load_font(22 if len(label) <= 7 else 19)

    frames_rgb: list[Image.Image] = []
    for fi in range(n_frames):
        t = fi / n_frames
        pulse = 0.5 - 0.5 * math.cos((4.0 if rapid else 2.0) * math.pi * t)
        bg_col = mix(bg_low, bg_high, pulse)

        canvas = Image.new("RGBA", (SIZE, SIZE), (6, 8, 12, 255))
        glow_layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        gd = ImageDraw.Draw(glow_layer)

        # Breathing interior glow + card fill
        gd.rounded_rectangle((10, 10, SIZE - 10, SIZE - 10), radius=24, fill=(*bg_col, 255))
        halo_alpha = int(110 + 115 * pulse)
        gd.ellipse((34, 24, SIZE - 34, SIZE - 44), fill=(*bright, halo_alpha))
        glow_layer = glow_layer.filter(ImageFilter.GaussianBlur(14))

        canvas = Image.alpha_composite(canvas, glow_layer)
        cd = ImageDraw.Draw(canvas)
        cd.rounded_rectangle(
            (10, 10, SIZE - 10, SIZE - 10),
            radius=24,
            fill=(*bg_col, 210),
            outline=(*accent, int(190 + 60 * pulse)),
            width=4,
        )

        # Orbiting comet along border
        orbit = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        od = ImageDraw.Draw(orbit)
        head = int((fi / n_frames) * n_pts) % n_pts
        tail_len = max(14, n_pts // 4)
        for s in range(tail_len):
            idx = (head - s) % n_pts
            px, py = PERIMETER[idx]
            u = 1.0 - (s / tail_len)
            r_pt = 2.0 + 3.2 * (u ** 1.5)
            alpha = int(250 * (u ** 1.6))
            col = mix(accent, (255, 255, 255), 0.7 * (u ** 2))
            od.ellipse((px - r_pt, py - r_pt, px + r_pt, py + r_pt), fill=(*col, alpha))
        orbit_blur = orbit.filter(ImageFilter.GaussianBlur(4))
        canvas = Image.alpha_composite(canvas, orbit_blur)
        canvas = Image.alpha_composite(canvas, orbit)

        fg = ImageDraw.Draw(canvas)
        draw_glyph(fg, glyph, SIZE // 2, 80, (*bright, 255))
        if label:
            draw_centered_text(fg, label, SIZE // 2, 152, font, (255, 255, 255, 255))

        frames_rgb.append(canvas.convert("RGB").quantize(colors=64, method=Image.Quantize.MEDIANCUT))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    frames_rgb[0].save(
        out_path,
        save_all=True,
        append_images=frames_rgb[1:],
        duration=frame_ms,
        loop=0,
        optimize=True,
    )
    return out_path.stat().st_size


def main() -> None:
    # Main plugin & action icons
    render_static_card(RES_DIR / "icon.png", "#38BDF8", "LIVE DECK", "brand", border_hex="#334155", label_hex="#F8FAFC")
    render_static_card(RES_DIR / "action_lamp.png", "#38BDF8", "STATUS", "lamp", border_hex="#334155")
    render_static_card(RES_DIR / "action_metric.png", "#A78BFA", "METRIC", "metric", border_hex="#334155")
    render_static_card(RES_DIR / "action_strip.png", "#3ECF6B", "STRIP", "strip", border_hex="#334155")
    render_static_card(RES_DIR / "action_smart.png", "#F59E0B", "ACTION", "bolt", border_hex="#334155")

    # Status Lamp states (0=idle static, 1=running, 2=alert, 3=done, 4=error)
    render_static_card(STATES_DIR / "lamp_idle.png", "#64748B", "READY", "idle_dot", border_hex="#262E3D", label_hex="#94A3B8")
    sizes = {
        "lamp_running.gif": render_animated_gif(STATES_DIR / "lamp_running.gif", "#38BDF8", "#0A2A43", "#126E9E", "ACTIVE", "pulse"),
        "lamp_alert.gif": render_animated_gif(STATES_DIR / "lamp_alert.gif", "#F59E0B", "#7C2D12", "#D97706", "ATTN", "alert", rapid=True),
        "lamp_done.gif": render_animated_gif(STATES_DIR / "lamp_done.gif", "#3ECF6B", "#0C3820", "#18964F", "DONE", "check"),
        "lamp_error.gif": render_animated_gif(STATES_DIR / "lamp_error.gif", "#EF4444", "#5C1018", "#B91C1C", "ERROR", "error", rapid=True),
    }

    # Smart Action Button states (0=idle static, 1=active, 2=alert)
    render_static_card(STATES_DIR / "action_idle.png", "#60A5FA", "ACTION", "bolt", border_hex="#262E3D", label_hex="#CBD5E1")
    sizes["action_active.gif"] = render_animated_gif(STATES_DIR / "action_active.gif", "#38BDF8", "#0F2942", "#1D5E91", "ACTIVE", "bolt")
    sizes["action_alert.gif"] = render_animated_gif(STATES_DIR / "action_alert.gif", "#EF4444", "#6B1218", "#C82834", "CONFIRM", "alert", rapid=True)

    for name, sz in sizes.items():
        kb = sz / 1024
        print(f"generated {name}: {kb:.1f} KB")
        if sz >= 250 * 1024:
            raise RuntimeError(f"{name} exceeded 250KB ({sz} bytes)")
    print("All icons & state assets generated cleanly.")


if __name__ == "__main__":
    main()
