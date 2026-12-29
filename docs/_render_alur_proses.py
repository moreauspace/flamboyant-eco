"""Render ProcessOn-style swimlane PNG/SVG for the sales fulfillment flow."""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent
W, H = 1680, 1440
M = 18
TITLE_H = 52
HEAD_H = 46
COLS = 4
COL_W = (W - 2 * M) / COLS

CYAN = (126, 224, 234)
GREEN = (124, 220, 90)
YELLOW = (255, 224, 102)
INK = (20, 20, 20)
TITLE_BG = (214, 179, 240)
HEAD = [
    (191, 219, 254),
    (249, 168, 212),
    (187, 247, 208),
    (253, 186, 116),
]
PAGE = (255, 255, 255)
WHITE = (255, 255, 255)
HEAD_LABELS = [
    "Sales & Marketing",
    "Warehouse & Logistics",
    "Purchasing (Pengadaan)",
    "Sales Admin & Finance",
]


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    name = "segoeuib.ttf" if bold else "segoeui.ttf"
    try:
        return ImageFont.truetype(fr"C:\Windows\Fonts\{name}", size)
    except OSError:
        return ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf", size)


F_TITLE = font(22, True)
F_HEAD = font(15, True)
F_BOX = font(14)
F_OVAL = font(16, True)
F_DIA = font(13, True)
F_LAB = font(12, True)


def col_center(i: int) -> float:
    return M + COL_W * i + COL_W / 2


def col_line(i: int) -> float:
    return M + COL_W * i


def wrap(draw: ImageDraw.ImageDraw, text: str, fnt, max_w: float) -> list[str]:
    words = text.split()
    lines: list[str] = []
    cur = ""
    for word in words:
        test = (cur + " " + word).strip()
        if draw.textlength(test, font=fnt) <= max_w:
            cur = test
        else:
            if cur:
                lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines or [text]


def text_block(draw, cx, cy, text, fnt, max_w, line_h=18):
    lines = wrap(draw, text, fnt, max_w)
    total = line_h * len(lines)
    y = cy - total / 2 + 1
    for line in lines:
        draw.text((cx, y), line, font=fnt, fill=INK, anchor="mt")
        y += line_h
    return lines


def arrowhead(draw, x, y, dx, dy, size=11):
    length = max((dx * dx + dy * dy) ** 0.5, 0.001)
    ux, uy = dx / length, dy / length
    px, py = -uy, ux
    tip = (x, y)
    left = (x - ux * size + px * size * 0.55, y - uy * size + py * size * 0.55)
    right = (x - ux * size - px * size * 0.55, y - uy * size - py * size * 0.55)
    draw.polygon([tip, left, right], fill=INK)


class Renderer:
    def __init__(self):
        self.img = Image.new("RGB", (W, H), PAGE)
        self.draw = ImageDraw.Draw(self.img)
        self.nodes = {}
        self.polylines = []  # (pts, label, label_at)

    def frame(self):
        d = self.draw
        d.rectangle([M, M, W - M, H - M], outline=INK, width=3)
        d.rectangle([M, M, W - M, M + TITLE_H], fill=TITLE_BG, outline=INK, width=3)
        d.text(
            (W / 2, M + TITLE_H / 2),
            "Diagram Alur Proses Pemenuhan Permintaan Gilingan Plastik",
            font=F_TITLE,
            fill=INK,
            anchor="mm",
        )
        for i in range(COLS):
            x0 = col_line(i)
            x1 = col_line(i + 1) if i < COLS - 1 else W - M
            d.rectangle(
                [x0, M + TITLE_H, x1, M + TITLE_H + HEAD_H],
                fill=HEAD[i],
                outline=INK,
                width=2,
            )
            d.text(
                (col_center(i), M + TITLE_H + HEAD_H / 2),
                HEAD_LABELS[i],
                font=F_HEAD,
                fill=INK,
                anchor="mm",
            )
            if i > 0:
                d.line([(x0, M + TITLE_H), (x0, H - M)], fill=INK, width=2)

    def add(self, key, kind, col, cy, text, w=304, h=76, size=150):
        cx = col_center(col)
        if kind == "oval":
            w, h = 170, 54
            x0, y0 = cx - w / 2, cy - h / 2
            self.draw.ellipse([x0, y0, x0 + w, y0 + h], fill=GREEN, outline=INK, width=2)
            self.draw.text((cx, cy), text, font=F_OVAL, fill=INK, anchor="mm")
        elif kind == "diamond":
            w = h = size
            pts = [
                (cx, cy - size / 2),
                (cx + size / 2, cy),
                (cx, cy + size / 2),
                (cx - size / 2, cy),
            ]
            self.draw.polygon(pts, fill=YELLOW)
            self.draw.line(pts + [pts[0]], fill=INK, width=2)
            text_block(self.draw, cx, cy, text, F_DIA, max_w=size * 0.62, line_h=16)
        else:
            x0, y0 = cx - w / 2, cy - h / 2
            self.draw.rounded_rectangle(
                [x0, y0, x0 + w, y0 + h], radius=10, fill=CYAN, outline=INK, width=2
            )
            text_block(self.draw, cx, cy, text, F_BOX, max_w=w - 22, line_h=18)
        self.nodes[key] = {
            "kind": kind,
            "col": col,
            "cx": cx,
            "cy": cy,
            "w": w,
            "h": h,
            "text": text,
            "n": (cx, cy - h / 2),
            "s": (cx, cy + h / 2),
            "wpt": (cx - w / 2, cy),
            "e": (cx + w / 2, cy),
        }

    def line(self, pts, label=None, label_at=None):
        self.polylines.append(([(float(x), float(y)) for x, y in pts], label, label_at))
        self.draw.line(pts, fill=INK, width=2)
        (x1, y1), (x2, y2) = pts[-2], pts[-1]
        arrowhead(self.draw, x2, y2, x2 - x1, y2 - y1)
        if label:
            if label_at:
                mx, my = label_at
            else:
                segs = list(zip(pts, pts[1:]))
                (p, q) = max(
                    segs, key=lambda s: abs(s[0][0] - s[1][0]) + abs(s[0][1] - s[1][1])
                )
                mx, my = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
            tw = self.draw.textlength(label, font=F_LAB) + 12
            self.draw.rounded_rectangle(
                [mx - tw / 2, my - 11, mx + tw / 2, my + 11],
                radius=4,
                fill=WHITE,
                outline=INK,
                width=1,
            )
            self.draw.text((mx, my), label, font=F_LAB, fill=INK, anchor="mm")

    def save(self):
        png = OUT / "gambar-alur-proses-pemenuhan-permintaan.png"
        self.img.save(png, optimize=True)
        svg = OUT / "gambar-alur-proses-pemenuhan-permintaan.svg"
        svg.write_text(self.to_svg(), encoding="utf-8")
        print("PNG", png, self.img.size)
        print("SVG", svg)

    def to_svg(self) -> str:
        def esc(s: str) -> str:
            return (
                s.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
            )

        parts = [
            '<?xml version="1.0" encoding="UTF-8"?>',
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">',
            "<defs>",
            '<marker id="arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto">',
            '<path d="M0,0 L8,3 L0,6 Z" fill="#141414"/>',
            "</marker>",
            "</defs>",
            f'<rect x="{M}" y="{M}" width="{W-2*M}" height="{H-2*M}" fill="#fff" stroke="#141414" stroke-width="3"/>',
            f'<rect x="{M}" y="{M}" width="{W-2*M}" height="{TITLE_H}" fill="#d6b3f0" stroke="#141414" stroke-width="3"/>',
            f'<text x="{W/2}" y="{M+TITLE_H/2+6}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="22" font-weight="700">Diagram Alur Proses Pemenuhan Permintaan Gilingan Plastik</text>',
        ]
        for i in range(COLS):
            x0 = col_line(i)
            x1 = col_line(i + 1) if i < COLS - 1 else W - M
            rgb = HEAD[i]
            parts.append(
                f'<rect x="{x0}" y="{M+TITLE_H}" width="{x1-x0}" height="{HEAD_H}" fill="rgb{rgb}" stroke="#141414" stroke-width="2"/>'
            )
            parts.append(
                f'<text x="{col_center(i)}" y="{M+TITLE_H+HEAD_H/2+5}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="15" font-weight="700">{esc(HEAD_LABELS[i])}</text>'
            )
            if i > 0:
                parts.append(
                    f'<line x1="{x0}" y1="{M+TITLE_H}" x2="{x0}" y2="{H-M}" stroke="#141414" stroke-width="2"/>'
                )

        for pts, label, label_at in self.polylines:
            d = " ".join(("M" if i == 0 else "L") + f"{x:.1f},{y:.1f}" for i, (x, y) in enumerate(pts))
            parts.append(
                f'<path d="{d}" fill="none" stroke="#141414" stroke-width="2" marker-end="url(#arrow)"/>'
            )
            if label:
                if label_at:
                    mx, my = label_at
                else:
                    segs = list(zip(pts, pts[1:]))
                    (p, q) = max(segs, key=lambda s: abs(s[0][0] - s[1][0]) + abs(s[0][1] - s[1][1]))
                    mx, my = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
                tw = 8 * len(label) + 16
                parts.append(
                    f'<rect x="{mx-tw/2}" y="{my-11}" width="{tw}" height="22" rx="4" fill="#fff" stroke="#141414"/>'
                )
                parts.append(
                    f'<text x="{mx}" y="{my+4}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="12" font-weight="700">{esc(label)}</text>'
                )

        dummy = ImageDraw.Draw(Image.new("RGB", (10, 10)))
        for n in self.nodes.values():
            cx, cy, w, h, kind, text = n["cx"], n["cy"], n["w"], n["h"], n["kind"], n["text"]
            x0, y0 = cx - w / 2, cy - h / 2
            if kind == "oval":
                parts.append(
                    f'<ellipse cx="{cx}" cy="{cy}" rx="{w/2}" ry="{h/2}" fill="rgb{GREEN}" stroke="#141414" stroke-width="2"/>'
                )
                parts.append(
                    f'<text x="{cx}" y="{cy+5}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="16" font-weight="700">{esc(text)}</text>'
                )
            elif kind == "diamond":
                parts.append(
                    f'<polygon points="{cx},{cy-h/2} {cx+w/2},{cy} {cx},{cy+h/2} {cx-w/2},{cy}" fill="rgb{YELLOW}" stroke="#141414" stroke-width="2"/>'
                )
                lines = wrap(dummy, text, F_DIA, w * 0.62)
                y = cy - 8 * len(lines) + 8
                for line in lines:
                    parts.append(
                        f'<text x="{cx}" y="{y}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="13" font-weight="700">{esc(line)}</text>'
                    )
                    y += 16
            else:
                parts.append(
                    f'<rect x="{x0}" y="{y0}" width="{w}" height="{h}" rx="10" fill="rgb{CYAN}" stroke="#141414" stroke-width="2"/>'
                )
                lines = wrap(dummy, text, F_BOX, w - 22)
                y = cy - 9 * len(lines) + 8
                for line in lines:
                    parts.append(
                        f'<text x="{cx}" y="{y}" text-anchor="middle" font-family="Segoe UI, Arial" font-size="14">{esc(line)}</text>'
                    )
                    y += 18
        parts.append("</svg>")
        return "\n".join(parts)


def main() -> None:
    r = Renderer()
    r.frame()
    r.add("start", "oval", 0, 162, "Mulai")
    r.add("inquiry", "box", 0, 255, "Terima inquiry & spesifikasi gilingan plastik dari pabrik manufaktur")
    r.add("cek", "box", 1, 255, "Pengecekan fisik dan verifikasi ketersediaan stok material di gudang")
    r.add("cukup", "diamond", 1, 400, "Stok mencukupi?")
    r.add("beli", "box", 2, 545, "Cari & beli material gilingan plastik ke grinding suppliers")
    r.add("qi", "box", 1, 685, "Quality Inspection: uji sampel & kelayakan material dari supplier")
    r.add("lolos", "diamond", 1, 840, "Lolos QI?")
    r.add("simpan", "box", 1, 995, "Barang disimpan di gudang (warehouse)")
    r.add("retur", "box", 2, 995, "Barang dikembalikan ke supplier (retur)")
    r.add("kirim", "box", 1, 1145, "Siapkan material dan lakukan pengiriman ke pabrik pelanggan")
    r.add("so", "box", 3, 1145, "Terbitkan Sales Order (SO) resmi dan proses pembayaran / penagihan")
    r.add("confirm", "box", 0, 1285, "Konfirmasi penerimaan material & penanganan feedback pelanggan")
    r.add("end", "oval", 0, 1385, "Selesai")

    n = r.nodes
    mid_simpan_kirim = (n["simpan"]["s"][1] + n["kirim"]["n"][1]) / 2
    ya_y = n["cukup"]["s"][1] + 12
    ya_x = n["so"]["cx"]

    r.line([n["start"]["s"], n["inquiry"]["n"]])
    r.line([n["inquiry"]["e"], n["cek"]["wpt"]])
    r.line([n["cek"]["s"], n["cukup"]["n"]])

    # Tidak: diamond → purchasing
    r.line(
        [n["cukup"]["e"], (n["beli"]["wpt"][0], n["cukup"]["cy"]), n["beli"]["wpt"]],
        label="Tidak",
    )
    # Purchasing → QI (keluar dari kiri, tidak bentrok dengan loop retur)
    r.line(
        [
            n["beli"]["wpt"],
            (n["qi"]["e"][0], n["beli"]["cy"]),
            n["qi"]["e"],
        ]
    )
    r.line([n["qi"]["s"], n["lolos"]["n"]])
    r.line(
        [n["lolos"]["e"], (n["retur"]["wpt"][0], n["lolos"]["cy"]), n["retur"]["wpt"]],
        label="Retur",
    )
    r.line([n["retur"]["n"], n["beli"]["s"]])
    r.line([n["lolos"]["s"], n["simpan"]["n"]], label="Lolos")

    # Simpan → SO (below simpan, across empty band, into SO top)
    r.line(
        [
            n["simpan"]["s"],
            (n["simpan"]["cx"], mid_simpan_kirim),
            (n["so"]["cx"], mid_simpan_kirim),
            n["so"]["n"],
        ]
    )

    # Ya: stok cukup → langsung ke SO lewat kolom Finance (lewati pengadaan)
    r.line(
        [
            n["cukup"]["s"],
            (n["cukup"]["cx"], ya_y),
            (ya_x, ya_y),
            n["so"]["n"],
        ],
        label="Ya",
        label_at=(ya_x, (ya_y + n["so"]["n"][1]) / 2),
    )

    r.line([n["so"]["wpt"], n["kirim"]["e"]])
    r.line(
        [
            n["kirim"]["wpt"],
            (n["confirm"]["e"][0], n["kirim"]["cy"]),
            n["confirm"]["e"],
        ]
    )
    r.line([n["confirm"]["s"], n["end"]["n"]])
    r.save()


if __name__ == "__main__":
    main()
