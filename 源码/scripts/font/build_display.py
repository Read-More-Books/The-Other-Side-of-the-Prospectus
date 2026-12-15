# -*- coding: utf-8 -*-
"""Build the Flipside Display typeface (woodcut / letterpress display).
All glyphs are original vector constructions; no third-party outline data.
"""
import math
import random
import pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UPM = 1000
CAP = 700
XH = 500
ASC = 760
DESC = -220
OVER = 10

# ---------------------------------------------------------------- primitives
def poly(pts):
    p = pathops.Path()
    p.moveTo(*pts[0])
    for q in pts[1:]:
        p.lineTo(*q)
    p.close()
    return p

def rect(x0, y0, x1, y1):
    if x1 < x0:
        x0, x1 = x1, x0
    if y1 < y0:
        y0, y1 = y1, y0
    return poly([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])

def uni(*paths):
    if not paths:
        return pathops.Path()
    acc = paths[0]
    for p in paths[1:]:
        acc = pathops.op(acc, p, pathops.PathOp.UNION)
    return acc

def diff(a, *paths):
    for p in paths:
        a = pathops.op(a, p, pathops.PathOp.DIFFERENCE)
    return a

def diag(p0, p1, w0, w1=None, cap=0.0):
    """Tapered diagonal stroke; widths measured perpendicular to the axis."""
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    L = math.hypot(dx, dy) or 1.0
    ux, uy = dx / L, dy / L
    nx, ny = -uy, ux
    if w1 is None:
        w1 = w0
    # extend caps slightly along the axis
    ax, ay = ux * cap, uy * cap
    a0 = (x0 - ax, y0 - ay)
    a1 = (x1 + ax, y1 + ay)
    h0, h1 = w0 / 2, w1 / 2
    return poly([
        (a0[0] + nx * h0, a0[1] + ny * h0),
        (a1[0] + nx * h1, a1[1] + ny * h1),
        (a1[0] - nx * h1, a1[1] - ny * h1),
        (a0[0] - nx * h0, a0[1] - ny * h0),
    ])

def oct_pts(cx, cy, rx, ry, cut):
    return [
        (cx - rx + cut, cy + ry), (cx + rx - cut, cy + ry),
        (cx + rx, cy + ry - cut), (cx + rx, cy - ry + cut),
        (cx + rx - cut, cy - ry), (cx - rx + cut, cy - ry),
        (cx - rx, cy - ry + cut), (cx - rx, cy + ry - cut),
    ]

def ring_oct(cx, cy, rx, ry, stem, hair, cut_ratio=0.30):
    outer_cut = min(rx, ry) * cut_ratio
    inner_rx = rx - stem
    inner_ry = ry - hair
    inner_cut = min(inner_rx, inner_ry) * cut_ratio
    outer = poly(oct_pts(cx, cy, rx, ry, outer_cut))
    inner = poly(oct_pts(cx, cy, inner_rx, inner_ry, inner_cut))
    return diff(outer, inner)

def arch_shape(x0, x1, y0, y1, s, h, c=56):
    """n / h shoulder: closed top, open bottom."""
    return poly([
        (x0, y0), (x0, y1 - c), (x0 + c, y1), (x1 - c, y1), (x1, y1 - c), (x1, y0),
        (x1 - s, y0), (x1 - s, y1 - h), (x0 + s, y1 - h), (x0 + s, y0),
    ])

def u_shape(x0, x1, y0, y1, s, h, c=56):
    """u / U: open top, closed bottom."""
    return poly([
        (x0, y1), (x0, y0 + c), (x0 + c, y0), (x1 - c, y0), (x1, y0 + c), (x1, y1),
        (x1 - s, y1), (x1 - s, y0 + h + c * 0.6), (x1 - c * 0.6, y0 + h),
        (x0 + c * 0.6, y0 + h), (x0 + s, y0 + h + c * 0.6), (x0 + s, y1),
    ])

def ellipse_pt(cx, cy, rx, ry, deg):
    a = math.radians(deg)
    return (cx + rx * math.cos(a), cy + ry * math.sin(a))

def oval_ring(cx, cy, rx, ry, stem, hair, step=12):
    outer, inner = [], []
    n = max(12, int(360 / step))
    for i in range(n):
        a = 360.0 * i / n
        outer.append(ellipse_pt(cx, cy, rx, ry, a))
        inner.append(ellipse_pt(cx, cy, rx - stem, ry - hair, a))
    return diff(poly(outer), poly(inner))

def arc_band(cx, cy, rx, ry, stem, hair, a0, a1, step=12):
    """Anisotropic ring segment: thick at the sides, thin at top/bottom."""
    sweep = a1 - a0
    n = max(3, int(abs(sweep) / step))
    outer, inner = [], []
    for i in range(n + 1):
        a = a0 + sweep * i / n
        outer.append(ellipse_pt(cx, cy, rx, ry, a))
        inner.append(ellipse_pt(cx, cy, rx - stem, ry - hair, a))
    return poly(outer + inner[::-1])

def brush_curve(p0, p1, p2, p3, stem, hair, samples=40):
    """Anisotropic stroke along a cubic: horizontal runs are thin, vertical runs thick."""
    pts = []
    for i in range(samples + 1):
        t = i / samples
        mt = 1 - t
        x = mt**3 * p0[0] + 3 * mt**2 * t * p1[0] + 3 * mt * t**2 * p2[0] + t**3 * p3[0]
        y = mt**3 * p0[1] + 3 * mt**2 * t * p1[1] + 3 * mt * t**2 * p2[1] + t**3 * p3[1]
        dx = 3 * mt**2 * (p1[0] - p0[0]) + 6 * mt * t * (p2[0] - p1[0]) + 3 * t**2 * (p3[0] - p2[0])
        dy = 3 * mt**2 * (p1[1] - p0[1]) + 6 * mt * t * (p2[1] - p1[1]) + 3 * t**2 * (p3[1] - p2[1])
        L = math.hypot(dx, dy) or 1.0
        nx, ny = -dy / L, dx / L
        w = abs(nx) * stem + abs(ny) * hair
        pts.append((x, y, nx, ny, w / 2))
    left = [(x + nx * hw, y + ny * hw) for x, y, nx, ny, hw in pts]
    right = [(x - nx * hw, y - ny * hw) for x, y, nx, ny, hw in pts]
    return pathops.simplify(poly(left + right[::-1]))

def bevel_cut(p, corners, size):
    """Cut 45-degree chamfers at the given corner boxes: (x, y, dx, dy)."""
    for (x, y, dx, dy) in corners:
        p = diff(p, poly([(x, y), (x + dx * size, y), (x, y + dy * size)]))
    return p

# ---------------------------------------------------------------- glyph set
class G:
    def __init__(self, width):
        self.width = width
        self.pos = []
        self.neg = []
        self.char = None

    def add(self, *paths):
        self.pos.extend(paths)

    def cut(self, *paths):
        self.neg.extend(paths)

    def build(self):
        p = uni(*self.pos)
        if self.neg:
            p = diff(p, *self.neg)
        return p

def serif_foot(g, x, y=0, w=110, h=26):
    g.add(rect(x - w / 2, y, x + w / 2, y + h))

def serif_head(g, x, y=CAP, w=100, h=24):
    g.add(rect(x - w / 2, y - h, x + w / 2, y))

def build_latin(weight):
    heavy = weight == 'Heavy'
    label = weight == 'Label'
    S = 104 if label else (118 if not heavy else 146)   # vertical stem
    H = 56 if label else (40 if not heavy else 48)      # hairline
    D = 76 if label else (80 if not heavy else 96)      # diagonal
    SB = 50
    glyphs = {}

    def nw(name, extra=0.0):
        return dict(A=660, B=650, C=680, D=690, E=610, F=580, G=710, H=700, I=340,
                    J=520, K=660, L=590, M=850, N=720, O=720, P=640, Q=720, R=670,
                    S=630, T=650, U=710, V=670, W=940, X=670, Y=650, Z=630,
                    a=560, b=600, c=550, d=600, e=570, f=400, g=590, h=610, i=320,
                    j=360, k=580, l=320, m=880, n=610, o=600, p=600, q=600, r=450,
                    s=540, t=420, u=610, v=560, w=800, x=560, y=560, z=530)[name] + extra

    # ---------------- uppercase
    for name in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ':
        W = nw(name)
        x0, x1 = SB, W - SB
        g = G(W)
        if name == 'A':
            g.add(diag((x0 + 20, 0), (W / 2, CAP), D), diag((x1 - 20, 0), (W / 2, CAP), D))
            g.add(rect(x0 + 105, 240, x1 - 105, 240 + H))
            g.add(rect(x0 + 4, 0, x0 + 124, 24), rect(x1 - 124, 0, x1 - 4, 24))
        elif name == 'B':
            g.add(rect(x0, 0, x0 + S, CAP))
            g.add(oval_ring((x0 + x1) / 2 + 20, 525, (x1 - x0) / 2 - 10, 165, S, H))
            g.add(oval_ring((x0 + x1) / 2 + 30, 175, (x1 - x0) / 2 + 0, 165, S, H))
            g.add(rect(x0 - 18, 0, x0 + 38, 22), rect(x0 - 18, CAP - 22, x0 + 38, CAP))
        elif name == 'C':
            cx, cy, rx, ry = (x0 + x1) / 2, CAP / 2, (x1 - x0) / 2, CAP / 2
            g.add(arc_band(cx, cy, rx, ry, S, H, 38, 322))
            g.add(rect(cx + rx - S - 10, cy + 150, cx + rx + 20, cy + 174),
                  rect(cx + rx - S - 10, cy - 174, cx + rx + 20, cy - 150))
        elif name == 'D':
            g.add(rect(x0, 0, x0 + S, CAP))
            g.add(oval_ring((x0 + x1) / 2 + 25, CAP / 2, (x1 - x0) / 2 - 5, CAP / 2 - 8, S, H))
            g.add(rect(x0 - 18, 0, x0 + 38, 22), rect(x0 - 18, CAP - 22, x0 + 38, CAP))
        elif name == 'E':
            g.add(rect(x0, 0, x0 + S, CAP))
            g.add(rect(x0, CAP - H, x1, CAP))
            g.add(rect(x0, CAP / 2 - H / 2, x1 - 24, CAP / 2 + H / 2))
            g.add(rect(x0, 0, x1, H))
            g.add(rect(x1 - 28, CAP - 34, x1, CAP), rect(x1 - 28, 0, x1, 34))
        elif name == 'F':
            g.add(rect(x0, 0, x0 + S, CAP))
            g.add(rect(x0, CAP - H, x1, CAP))
            g.add(rect(x0, CAP / 2 - H / 2, x1 - 28, CAP / 2 + H / 2))
            g.add(rect(x1 - 28, CAP - 34, x1, CAP))
        elif name == 'G':
            cx, cy, rx, ry = (x0 + x1) / 2, CAP / 2, (x1 - x0) / 2, CAP / 2
            g.add(arc_band(cx, cy, rx, ry, S, H, 38, 322))
            g.add(rect(cx - 10, cy - 92, cx + rx - 20, cy - 92 + H))
            g.add(rect(cx + rx - S, cy - 92, cx + rx, cy + 26))
            g.add(rect(cx + rx - S - 10, cy + 150, cx + rx + 20, cy + 174),
                  rect(cx + rx - S - 10, cy - 174, cx + rx + 20, cy - 150))
        elif name == 'H':
            g.add(rect(x0, 0, x0 + S, CAP), rect(x1 - S, 0, x1, CAP))
            g.add(rect(x0, CAP / 2 - H / 2, x1, CAP / 2 + H / 2))
            g.add(rect(x0 - 18, 0, x0 + 38, 22), rect(x0 - 18, CAP - 22, x0 + 38, CAP))
            g.add(rect(x1 - 38, 0, x1 + 18, 22), rect(x1 - 38, CAP - 22, x1 + 18, CAP))
        elif name == 'I':
            g.add(rect(W / 2 - S / 2, 0, W / 2 + S / 2, CAP))
            g.add(rect(W / 2 - 70, CAP - 26, W / 2 + 70, CAP),
                  rect(W / 2 - 70, 0, W / 2 + 70, 26))
        elif name == 'J':
            g.add(rect(x1 - S - 20, 120, x1 - 20, CAP))
            g.add(rect(x0 + 20, 0, x1 - 20, H))
            g.add(diag((x0 + 20, 0), (x0 + 20, 120), S, cap=0))
            g.add(rect(x1 - S - 50, CAP - 26, x1 + 20, CAP))
        elif name == 'K':
            g.add(rect(x0, 0, x0 + S, CAP))
            g.add(diag((x0 + S - 20, CAP / 2), (x1 - 10, CAP), D))
            g.add(diag((x0 + S - 20, CAP / 2), (x1 - 10, 0), D))
            g.add(rect(x1 - 50, CAP - 24, x1 + 12, CAP), rect(x1 - 50, 0, x1 + 12, 24))
        elif name == 'L':
            g.add(rect(x0, 0, x0 + S, CAP))
            g.add(rect(x0, 0, x1, H))
            g.add(rect(x1 - 30, 0, x1, 36))
        elif name == 'M':
            g.add(rect(x0, 0, x0 + S, CAP), rect(x1 - S, 0, x1, CAP))
            g.add(diag((x0 + S / 2, CAP), (W / 2, 250), D))
            g.add(diag((x1 - S / 2, CAP), (W / 2, 250), D))
            g.add(rect(x0 - 16, CAP - 26, x0 + 44, CAP), rect(x1 - 44, CAP - 26, x1 + 16, CAP))
        elif name == 'N':
            g.add(rect(x0, 0, x0 + S, CAP), rect(x1 - S, 0, x1, CAP))
            g.add(diag((x0 + S / 2, CAP - 10), (x1 - S / 2, 10), D))
            g.add(rect(x0 - 16, CAP - 26, x0 + 44, CAP), rect(x1 - 44, CAP - 26, x1 + 16, CAP))
            g.add(rect(x0 - 16, 0, x0 + 44, 26), rect(x1 - 44, 0, x1 + 16, 26))
        elif name == 'O':
            cx, cy, rx, ry = (x0 + x1) / 2, CAP / 2, (x1 - x0) / 2, CAP / 2
            g.add(oval_ring(cx, cy, rx, ry, S, H))
        elif name == 'P':
            g.add(rect(x0, 0, x0 + S, CAP))
            g.add(oval_ring((x0 + x1) / 2 + 15, 525, (x1 - x0) / 2 - 10, 165, S, H))
            g.add(rect(x0 - 18, 0, x0 + 38, 22), rect(x0 - 18, CAP - 22, x0 + 38, CAP))
        elif name == 'Q':
            cx, cy, rx, ry = (x0 + x1) / 2, CAP / 2, (x1 - x0) / 2, CAP / 2
            g.add(oval_ring(cx, cy, rx, ry, S, H))
            g.add(diag((cx + 60, 190), (cx + rx + 20, -50), 70, 20))
        elif name == 'R':
            g.add(rect(x0, 0, x0 + S, CAP))
            g.add(oval_ring((x0 + x1) / 2 + 10, 525, (x1 - x0) / 2 - 20, 165, S, H))
            g.add(diag((x0 + S + 10, 360), (x1 - 5, 0), D))
            g.add(rect(x0 - 18, 0, x0 + 38, 22), rect(x0 - 18, CAP - 22, x0 + 38, CAP))
        elif name == 'S':
            g.add(brush_curve((x1 - 30, CAP - 6), (x0 + 10, CAP - 6),
                              (x1 - 10, 6), (x0 + 30, 6), S, H))
            g.add(rect(x1 - 46, CAP - 30, x1 + 6, CAP), rect(x0 - 6, 0, x0 + 46, 30))
        elif name == 'T':
            g.add(rect(x0, CAP - H, x1, CAP))
            g.add(rect(W / 2 - S / 2, 0, W / 2 + S / 2, CAP - H))
            g.add(rect(W / 2 - 80, 0, W / 2 + 80, 24))
        elif name == 'U':
            g.add(u_shape(x0, x1, 0, CAP, S, H))
            g.add(rect(x0 - 18, CAP - 26, x0 + 38, CAP), rect(x1 - 38, CAP - 26, x1 + 18, CAP))
        elif name == 'V':
            g.add(diag((x0 + 20, CAP), (W / 2, -4), D), diag((x1 - 20, CAP), (W / 2, -4), D))
            g.add(rect(x0 + 2, CAP - 26, x0 + 118, CAP), rect(x1 - 118, CAP - 26, x1 - 2, CAP))
        elif name == 'W':
            g.add(diag((x0 + 20, CAP), (W * 0.27, -4), D))
            g.add(diag((W * 0.27, -4), (W * 0.5, 300), D))
            g.add(diag((W * 0.5, 300), (W * 0.73, -4), D))
            g.add(diag((W * 0.73, -4), (x1 - 20, CAP), D))
            g.add(rect(x0 + 2, CAP - 26, x0 + 118, CAP), rect(x1 - 118, CAP - 26, x1 - 2, CAP))
        elif name == 'X':
            g.add(diag((x0 + 15, CAP), (x1 - 15, 0), D))
            g.add(diag((x1 - 15, CAP), (x0 + 15, 0), D))
        elif name == 'Y':
            g.add(diag((x0 + 15, CAP), (W / 2, 300), D))
            g.add(diag((x1 - 15, CAP), (W / 2, 300), D))
            g.add(rect(W / 2 - S / 2, 0, W / 2 + S / 2, 320))
            g.add(rect(W / 2 - 80, 0, W / 2 + 80, 24))
        elif name == 'Z':
            g.add(rect(x0, CAP - H, x1, CAP))
            g.add(rect(x0, 0, x1, H))
            g.add(diag((x1 - 30, CAP - H), (x0 + 30, H), D))
            g.add(rect(x0, CAP - 34, x0 + 30, CAP), rect(x1 - 30, 0, x1, 34))
        glyphs[name] = g

    # ---------------- lowercase
    for name in 'abcdefghijklmnopqrstuvwxyz':
        W = nw(name)
        x0, x1 = SB, W - SB
        g = G(W)
        if name == 'a':
            g.add(oval_ring((x0 + x1) / 2 - 10, XH / 2, (x1 - x0) / 2 - 10, XH / 2, S, H))
            g.add(rect(x1 - S, 0, x1, XH))
            g.add(rect(x1 - S, XH - 20, x1, XH))
        elif name == 'b':
            g.add(rect(x0, 0, x0 + S, ASC))
            g.add(oval_ring((x0 + x1) / 2 + 10, XH / 2, (x1 - x0) / 2 - 10, XH / 2, S, H))
            g.add(rect(x0 - 16, 0, x0 + 40, 22))
        elif name == 'c':
            cx, cy, rx, ry = (x0 + x1) / 2, XH / 2, (x1 - x0) / 2, XH / 2
            g.add(arc_band(cx, cy, rx, ry, S, H, 38, 322))
            g.add(rect(cx + rx - S - 8, cy + 95, cx + rx + 16, cy + 115),
                  rect(cx + rx - S - 8, cy - 115, cx + rx + 16, cy - 95))
        elif name == 'd':
            g.add(rect(x1 - S, 0, x1, ASC))
            g.add(oval_ring((x0 + x1) / 2 - 10, XH / 2, (x1 - x0) / 2 - 10, XH / 2, S, H))
            g.add(rect(x1 - 40, 0, x1 + 16, 22))
        elif name == 'e':
            cx, cy, rx, ry = (x0 + x1) / 2, XH / 2, (x1 - x0) / 2, XH / 2
            g.add(arc_band(cx, cy, rx, ry, S, H, 0, 315))
            g.add(rect(x0, cy - H / 2, cx + rx, cy + H / 2))
            g.add(rect(cx + rx - S - 6, cy - 14, cx + rx + 14, cy + 14))
            g.add(rect(cx + rx - S - 8, cy - 125, cx + rx + 14, cy - 100))
        elif name == 'f':
            g.add(rect(x0 + 20, 0, x0 + 20 + S, ASC))
            g.add(rect(x0 + 20, ASC - H, x1 - 40, ASC))
            g.add(rect(x1 - 40 - S, ASC - 180, x1 - 40, ASC))
            g.add(rect(x0 - 10, XH - H / 2, x1 - 20, XH + H / 2))
            g.add(rect(x0 - 10, 0, x0 + 70, 22))
        elif name == 'g':
            g.add(oval_ring((x0 + x1) / 2 - 10, XH / 2, (x1 - x0) / 2 - 10, XH / 2, S, H))
            g.add(rect(x1 - S, DESC + 60, x1, XH))
            g.add(rect(x0 + 30, DESC + 60, x1, DESC + 60 + H))
            g.add(rect(x0 + 30, DESC + 60, x0 + 30 + S, -20))
        elif name == 'h':
            g.add(rect(x0, 0, x0 + S, ASC))
            g.add(arch_shape(x0, x1, 0, XH, S, H))
            g.add(rect(x0 - 16, 0, x0 + 40, 22))
            g.add(rect(x1 - 38, 0, x1 + 18, 22))
        elif name == 'i':
            g.add(rect(W / 2 - S / 2, 0, W / 2 + S / 2, XH))
            g.add(rect(W / 2 - S / 2 - 20, 0, W / 2 + S / 2 + 20, 24))
            g.add(rect(W / 2 - 42, 610, W / 2 + 42, 694))
        elif name == 'j':
            g.add(rect(x1 - S - 20, DESC + 60, x1 - 20, XH))
            g.add(rect(x0 + 30, DESC + 60, x1 - 20, DESC + 60 + H))
            g.add(rect(x1 - S - 20, DESC + 60, x1 - S - 20 + S, -20))
            g.add(rect(x1 - 80, 610, x1 + 4, 694))
        elif name == 'k':
            g.add(rect(x0, 0, x0 + S, ASC))
            g.add(diag((x0 + S - 10, XH / 2), (x1 - 5, XH), D))
            g.add(diag((x0 + S - 10, XH / 2), (x1 - 5, 0), D))
        elif name == 'l':
            g.add(rect(W / 2 - S / 2, 0, W / 2 + S / 2, ASC))
            g.add(rect(W / 2 - 70, 0, W / 2 + 70, 24))
            g.add(rect(W / 2 - 60, ASC - 24, W / 2 + 60, ASC))
        elif name == 'm':
            g.add(arch_shape(x0, x0 + (x1 - x0) * 0.54, 0, XH, S, H))
            g.add(arch_shape(x1 - (x1 - x0) * 0.54, x1, 0, XH, S, H))
            g.add(rect(x0 - 16, 0, x0 + 40, 22))
            g.add(rect(x1 - 40, 0, x1 + 16, 22))
        elif name == 'n':
            g.add(arch_shape(x0, x1, 0, XH, S, H))
            g.add(rect(x0 - 16, 0, x0 + 40, 22), rect(x1 - 40, 0, x1 + 16, 22))
        elif name == 'o':
            cx, cy, rx, ry = (x0 + x1) / 2, XH / 2, (x1 - x0) / 2, XH / 2
            g.add(oval_ring(cx, cy, rx, ry, S, H))
        elif name == 'p':
            g.add(rect(x0, DESC, x0 + S, XH))
            g.add(oval_ring((x0 + x1) / 2 + 10, XH / 2, (x1 - x0) / 2 - 10, XH / 2, S, H))
            g.add(rect(x0 - 16, DESC, x0 + 40, DESC + 22))
        elif name == 'q':
            g.add(rect(x1 - S, DESC, x1, XH))
            g.add(oval_ring((x0 + x1) / 2 - 10, XH / 2, (x1 - x0) / 2 - 10, XH / 2, S, H))
            g.add(rect(x1 - 40, DESC, x1 + 16, DESC + 22))
        elif name == 'r':
            g.add(rect(x0, 0, x0 + S, XH))
            g.add(rect(x0, XH - H, x1, XH))
            g.add(rect(x1 - S, XH - 170, x1, XH - H))
            g.add(rect(x0 - 16, 0, x0 + 40, 22))
        elif name == 's':
            g.add(brush_curve((x1 - 20, XH - 4), (x0 + 10, XH - 4),
                              (x1 - 10, 4), (x0 + 20, 4), S, H))
            g.add(rect(x1 - 36, XH - 24, x1 + 4, XH), rect(x0 - 4, 0, x0 + 36, 24))
        elif name == 't':
            g.add(rect(W / 2 - S / 2, 0, W / 2 + S / 2, 640))
            g.add(rect(x0 - 10, XH - H / 2, x1 - 40, XH + H / 2))
            g.add(rect(W / 2 - S / 2, 0, x1 - 20, H))
            g.add(rect(x1 - 20 - S, 0, x1 - 20, 120))
            g.add(rect(W / 2 - 60, 640, W / 2 + 60, 664))
        elif name == 'u':
            g.add(u_shape(x0, x1, 0, XH, S, H))
            g.add(rect(x0 - 16, 0, x0 + 40, 22), rect(x1 - 40, 0, x1 + 16, 22))
        elif name == 'v':
            g.add(diag((x0 + 15, XH), (W / 2, -2), D), diag((x1 - 15, XH), (W / 2, -2), D))
        elif name == 'w':
            g.add(diag((x0 + 15, XH), (W * 0.27, -2), D))
            g.add(diag((W * 0.27, -2), (W * 0.5, 220), D))
            g.add(diag((W * 0.5, 220), (W * 0.73, -2), D))
            g.add(diag((W * 0.73, -2), (x1 - 15, XH), D))
        elif name == 'x':
            g.add(diag((x0 + 10, XH), (x1 - 10, 0), D))
            g.add(diag((x1 - 10, XH), (x0 + 10, 0), D))
        elif name == 'y':
            g.add(diag((x0 + 10, XH), (W / 2, DESC + 60), D))
            g.add(diag((x1 - 10, XH), (W / 2, DESC + 60), D))
            g.add(rect(W / 2 - S / 2, DESC + 60, W / 2 + S / 2, 100))
        elif name == 'z':
            g.add(rect(x0, XH - H, x1, XH))
            g.add(rect(x0, 0, x1, H))
            g.add(diag((x1 - 20, XH - H), (x0 + 20, H), D))
        glyphs[name] = g

    # ---------------- digits (tabular, all 580)
    DW = 580
    for name in '0123456789':
        x0, x1 = 50, DW - 50
        g = G(DW)
        if name == '0':
            g.add(oval_ring(DW / 2, CAP / 2, (DW - 100) / 2, CAP / 2, S, H))
        elif name == '1':
            cx = DW / 2
            g.add(rect(cx - S / 2 - 20, 0, cx + S / 2 - 20, CAP))
            g.add(diag((cx - S / 2 - 20, CAP), (cx - 200, 540), 92))
            g.add(rect(cx - 160, 0, cx + 140, max(H, 36)))
            g.add(rect(cx - S / 2 - 20, CAP - 26, cx + S / 2 + 20, CAP))
        elif name == '2':
            cx = DW / 2
            rx = (DW - 100) / 2
            g.add(arc_band(cx, 350, rx, 350, S, H, 20, 160))
            g.add(diag((cx + rx * 0.94, 469), (x0 + 95, H), D))
            g.add(rect(x0, 0, x1, H))
            g.add(rect(x0 - 6, 430, x0 + 62, 500))
        elif name == '3':
            cx = DW / 2
            rx = (DW - 110) / 2
            g.add(arc_band(cx, 525, rx, 175, S, H, -90, 90))
            g.add(arc_band(cx, 175, rx, 175, S, H, -90, 90))
            g.add(rect(x0 + 60, CAP - H, cx, CAP))
            g.add(rect(x0 + 60, 0, cx, H))
            g.add(rect(x0, 350 - H / 2, x1, 350 + H / 2))
            g.add(rect(x0 - 6, CAP - 32, x0 + 62, CAP), rect(x0 - 6, 0, x0 + 62, 32))
        elif name == '4':
            g.add(diag((x0 + 80, CAP), (x0 + 10, 280), D))
            g.add(rect(x0, 260, x1, 260 + H))
            g.add(rect(x1 - S, 0, x1, CAP))
        elif name == '5':
            cx = DW / 2
            rx = (DW - 110) / 2
            g.add(rect(x0, CAP - H, x1, CAP))
            g.add(rect(x0, 350, x0 + S, CAP))
            g.add(rect(x0, 350 - H / 2, x1, 350 + H / 2))
            g.add(arc_band(cx, 175, rx, 175, S, H, -90, 90))
            g.add(rect(x0 + 80, 0, x1, H))
            g.add(rect(x0 - 6, CAP - 32, x0 + 62, CAP))
        elif name == '6':
            g.add(rect(x0, 280, x0 + S, CAP))
            g.add(rect(x0, CAP - H, x1, CAP))
            g.add(oval_ring(DW / 2, 190, (DW - 120) / 2, 190, S, H))
        elif name == '7':
            g.add(rect(x0, CAP - H, x1, CAP))
            g.add(diag((x1 - 40, CAP - H), (x0 + 110, 0), D))
        elif name == '8':
            g.add(oval_ring(DW / 2, 525, (DW - 140) / 2, 175, S, H))
            g.add(oval_ring(DW / 2, 175, (DW - 120) / 2, 175, S, H))
        elif name == '9':
            g.add(oval_ring(DW / 2, 525, (DW - 140) / 2, 175, S, H))
            g.add(rect(x1 - S, 0, x1, 525))
            g.add(rect(x0 + 40, 0, x1, H))
        glyphs[name] = g

    # ---------------- punctuation / symbols
    PUNCT = {
        'space': 280, '.': 280, ',': 280, ':': 280, ';': 320, '!': 320, '?': 560,
        "'": 220, '"': 380, '-': 420, '\u2013': 560, '\u2014': 1000,
        '(': 360, ')': 360, '[': 360, ']': 360, '{': 400, '}': 400,
        '/': 500, '\\': 500, '&': 720, '@': 780, '#': 640, '%': 680,
        '+': 580, '=': 580, '<': 580, '>': 580, '*': 460, '_': 580,
        '\u00b7': 280, '\u00d7': 580, '\u2192': 780, '\u00a5': 580,
        '$': 580, '\u20ac': 580, '\u00a9': 720, '\u00b0': 320, '\u2026': 820,
    }
    for name, W in PUNCT.items():
        if name in glyphs:
            continue
        x0, x1 = 50, W - 50
        g = G(W)
        c = W / 2
        if name == 'space':
            pass
        elif name == '.':
            g.add(rect(c - 55, 0, c + 55, 100))
        elif name == ',':
            g.add(poly([(c - 50, 90), (c + 50, 90), (c + 10, -110), (c - 55, -110)]))
        elif name == ':':
            g.add(rect(c - 52, 110, c + 52, 210), rect(c - 52, 390, c + 52, 490))
        elif name == ';':
            g.add(rect(c - 52, 390, c + 52, 490))
            g.add(poly([(c - 50, 170), (c + 50, 170), (c + 10, -80), (c - 55, -80)]))
        elif name == '!':
            g.add(rect(c - 50, 180, c + 50, 700))
            g.add(rect(c - 52, 0, c + 52, 100))
        elif name == '?':
            g.add(rect(x0, 700 - H, x1, 700))
            g.add(rect(x1 - S, 400, x1, 700 - H))
            g.add(rect(x0 + 40, 400, x1, 400 + H))
            g.add(rect(c - S / 2 + 20, 260, c + S / 2 + 20, 420))
            g.add(rect(c - 52, 0, c + 52, 100))
        elif name == "'":
            g.add(poly([(c - 45, 700), (c + 45, 700), (c + 20, 520), (c - 30, 520)]))
        elif name == '"':
            g.add(poly([(x0 + 30, 700), (x0 + 110, 700), (x0 + 85, 520), (x0 + 35, 520)]))
            g.add(poly([(x1 - 110, 700), (x1 - 30, 700), (x1 - 55, 520), (x1 - 105, 520)]))
        elif name in ('-', '\u2013', '\u2014'):
            y = 330
            g.add(rect(x0, y, x1, y + H))
        elif name in ('(', ')', '[', ']', '{', '}'):
            left = name in ('(', '[', '{')
            top, bot = 720, -20
            if name in ('(', ')'):
                if left:
                    g.add(arc_band(x0 + 40 + 500, 350, 500, 404, 46, 46, 113.6, 246.4, step=6))
                else:
                    g.add(arc_band(x1 - 40 - 500, 350, 500, 404, 46, 46, -66.4, 66.4, step=6))
            else:
                xx = (x0 + 40) if left else (x1 - 40)
                arm = 70 if left else -70
                g.add(rect(xx - 22, bot, xx + 22, top))
                g.add(rect(xx, top - 40, xx + arm, top))
                g.add(rect(xx, bot, xx + arm, bot + 40))
        elif name == '/':
            g.add(diag((x0 + 40, -30), (x1 - 40, 730), 56))
        elif name == '\\':
            g.add(diag((x1 - 40, -30), (x0 + 40, 730), 56))
        elif name == '&':
            g.add(ring_oct(c - 40, 540, 130, 160, S * 0.8, H))
            g.add(ring_oct(c + 30, 230, 180, 230, S * 0.8, H))
            g.add(diag((x1 - 60, 120), (x1 - 120, 700), 70))
        elif name == '@':
            g.add(ring_oct(c, 350, 270, 350, 70, 40))
            g.add(ring_oct(c, 330, 110, 130, 54, 28))
            g.add(rect(c + 60, 220, c + 100, 430))
        elif name == '#':
            g.add(rect(x0 + 80, 0, x0 + 120, 700), rect(x1 - 120, 0, x1 - 80, 700))
            g.add(rect(x0, 230, x1, 230 + H), rect(x0, 450, x1, 450 + H))
        elif name == '%':
            g.add(ring_oct(x0 + 110, 560, 90, 110, 50, 26))
            g.add(ring_oct(x1 - 110, 140, 90, 110, 50, 26))
            g.add(diag((x0 + 70, -20), (x1 - 70, 720), 44))
        elif name == '+':
            g.add(rect(x0 + 40, 300, x1 - 40, 300 + H))
            g.add(rect(c - H / 2, 180, c + H / 2, 460))
        elif name == '=':
            g.add(rect(x0 + 40, 390, x1 - 40, 390 + H), rect(x0 + 40, 230, x1 - 40, 230 + H))
        elif name == '<':
            g.add(poly([(x1 - 60, 470), (x0 + 50, 330), (x1 - 60, 190), (x1 - 60, 260),
                        (x0 + 150, 330), (x1 - 60, 400)]))
        elif name == '>':
            g.add(poly([(x0 + 60, 470), (x1 - 50, 330), (x0 + 60, 190), (x0 + 60, 260),
                        (x1 - 150, 330), (x0 + 60, 400)]))
        elif name == '*':
            g.add(diag((c, 430), (c, 660), 36))
            g.add(diag((c - 110, 500), (c + 110, 590), 36))
            g.add(diag((c + 110, 500), (c - 110, 590), 36))
        elif name == '_':
            g.add(rect(x0, -80, x1, -80 + H))
        elif name == '\u00b7':
            g.add(rect(c - 45, 300, c + 45, 390))
        elif name == '\u00d7':
            g.add(diag((x0 + 40, 180), (x1 - 40, 480), 50))
            g.add(diag((x1 - 40, 180), (x0 + 40, 480), 50))
        elif name == '\u2192':
            g.add(rect(x0 + 20, 330, x1 - 70, 330 + H))
            g.add(diag((x1 - 150, 450), (x1 - 30, 345), 50))
            g.add(diag((x1 - 150, 240), (x1 - 30, 345), 50))
        elif name == '\u00a5':
            g.add(diag((x0 + 40, CAP), (c, 420), D * 0.8))
            g.add(diag((x1 - 40, CAP), (c, 420), D * 0.8))
            g.add(rect(c - 42, 0, c + 42, 470))
            g.add(rect(x0 + 30, 230, x1 - 30, 230 + H))
            g.add(rect(x0 + 30, 360, x1 - 30, 360 + H))
        elif name == '$':
            g.add(brush_curve((x1 - 40, CAP - 8), (x0 + 20, CAP - 8),
                              (x1 - 20, 8), (x0 + 40, 8), S * 0.8, H * 0.8))
            g.add(rect(c - 26, -50, c + 26, CAP + 50))
        elif name == '\u20ac':
            g.add(arc_band(c + 40, 350, 180, 350, S * 0.8, H, 38, 322))
            g.add(rect(x0 + 20, 220, x1 - 20, 220 + H))
            g.add(rect(x0 + 20, 360, x1 - 20, 360 + H))
        elif name == '\u00a9':
            g.add(ring_oct(c, 350, 300, 300, 60, 40))
            g.add(ring_oct(c, 350, 130, 130, 50, 30))
        elif name == '\u00b0':
            g.add(ring_oct(c, 560, 100, 100, 44, 26))
        elif name == '\u2026':
            g.add(rect(x0 + 10, 0, x0 + 90, 90))
            g.add(rect(c - 40, 0, c + 40, 90))
            g.add(rect(x1 - 90, 0, x1 - 10, 90))
        glyphs[name] = g

    return glyphs


# ---------------------------------------------------------------- CJK title glyphs
def build_cjk(weight):
    heavy = weight == 'Heavy'
    label = weight == 'Label'
    V = 104 if label else (118 if not heavy else 146)  # vertical
    H = 56 if label else (40 if not heavy else 48)     # horizontal
    D = 76 if label else (72 if not heavy else 88)     # diagonal
    ink0, ink1 = 70, 930
    top, bot = 790, -50

    def h(x0, x1, y, w=H, rise=0):
        p = poly([(x0, y - w / 2), (x1, y + rise - w / 2),
                  (x1, y + rise + w / 2), (x0, y + w / 2)])
        p = uni(p, rect(x0 - 8, y - w * 0.92, x0 + 26, y + w * 0.92))
        p = uni(p, poly([(x1 - 10, y + rise - w / 2), (x1 + 18, y + rise - w * 0.12),
                         (x1 + 18, y + rise + w * 0.12), (x1 - 10, y + rise + w / 2)]))
        return p

    def v(x, y0, y1, w=V):
        p = rect(x - w / 2, y0, x + w / 2, y1)
        p = uni(p, rect(x - w / 2 - 7, y1 - 28, x + w / 2, y1))
        p = uni(p, rect(x - w / 2, y0, x + w / 2 + 9, y0 + 20))
        return p

    def dot(cx, cy, w, hh, ang=0):
        a = math.radians(ang)
        ca, sa = math.cos(a), math.sin(a)
        pts = []
        for dx, dy in [(-w / 2, -hh / 2), (w / 2, -hh / 2), (w / 2, hh / 2), (-w / 2, hh / 2)]:
            pts.append((cx + dx * ca - dy * sa, cy + dx * sa + dy * ca))
        return poly(pts)

    def pia(p0, p1, w0, w1):
        return diag(p0, p1, w0, w1, cap=6)

    def na(p0, p1, w0, w1):
        return diag(p0, p1, w0, w1, cap=6)

    glyphs = {}

    # 大
    g = G(1000)
    g.add(h(115, 885, 535, H, rise=10))
    g.add(pia((505, 765), (410, 420), 92, 64))
    g.add(pia((410, 420), (160, 20), 64, 10))
    g.add(na((515, 640), (660, 320), 18, 72))
    g.add(na((660, 320), (875, 10), 72, 10))
    glyphs['大'] = g

    # 学
    g = G(1000)
    g.add(dot(300, 770, 80, 112, -28))
    g.add(dot(660, 770, 80, 112, 28))
    g.add(h(100, 900, 700, H, rise=4))
    g.add(v(125, 620, 700, 64))
    g.add(v(875, 620, 700, 64))
    g.add(h(180, 800, 570, H, rise=8))
    g.add(diag((800, 575), (560, 420), 56, 82, cap=6))
    g.add(v(500, 655, 115, V))
    g.add(diag((500, 115), (370, 52), 82, 58, cap=6))
    g.add(diag((370, 52), (415, 105), 58, 42, cap=4))
    g.add(h(150, 850, 385, H, rise=6))
    glyphs['学'] = g

    # 四
    g = G(1000)
    g.add(v(130, 120, 730, 70))
    g.add(v(870, 120, 730, 70))
    g.add(h(130, 870, 725, H, rise=2))
    g.add(h(130, 870, 120, H, rise=0))
    g.add(diag((375, 660), (300, 220), 68, 34, cap=6))
    g.add(v(655, 655, 250, 66))
    g.add(diag((655, 250), (785, 190), 66, 58, cap=6))
    g.add(diag((785, 190), (745, 245), 54, 38, cap=4))
    glyphs['四'] = g

    # 年
    g = G(1000)
    g.add(pia((520, 795), (315, 630), 64, 16))
    g.add(h(280, 720, 640, H, rise=4))
    g.add(h(180, 820, 520, H, rise=4))
    g.add(h(140, 860, 400, H, rise=4))
    g.add(v(500, 655, 35, V))
    glyphs['年'] = g

    # 江
    g = G(1000)
    g.add(dot(300, 700, 74, 108, -22))
    g.add(dot(270, 500, 74, 108, -22))
    g.add(dot(270, 300, 66, 84, 16))
    g.add(diag((285, 305), (390, 370), 72, 30, cap=4))
    g.add(h(430, 860, 655, H, rise=6))
    g.add(v(645, 655, 200, V))
    g.add(h(390, 900, 180, H, rise=2))
    glyphs['江'] = g

    # 州
    g = G(1000)
    g.add(pia((340, 770), (250, 560), 62, 18))
    g.add(v(380, 680, 110, 90))
    g.add(v(540, 765, 45, V))
    g.add(v(700, 680, 110, 90))
    g.add(dot(280, 520, 62, 92, -18))
    g.add(dot(460, 610, 58, 88, -16))
    g.add(dot(620, 610, 58, 88, -16))
    glyphs['州'] = g

    return glyphs


SAFE_NAMES = {
    '\u2013': 'endash', '\u2014': 'emdash', '\u00b7': 'periodcentered',
    '\u00d7': 'multiply', '\u2192': 'arrowright', '\u00a5': 'yen',
    '\u20ac': 'euro', '\u00a9': 'copyright', '\u00b0': 'degree',
    '\u2026': 'ellipsis', "'": 'quoteright', '"': 'quotedbl',
}


def safe_glyph_name(ch):
    if ch == 'space':
        return 'space'
    if ch in SAFE_NAMES:
        return SAFE_NAMES[ch]
    if len(ch) == 1 and ord(ch) < 128 and (ch.isalnum() or ch in '._'):
        return ch
    return 'u%04X' % ord(ch)

# ---------------------------------------------------------------- jitter
def jitter_path(path, seed, amp=2.2):
    rnd = random.Random(seed)
    out = pathops.Path()
    for verb, pts in path.segments:
        if verb == 'moveTo':
            out.moveTo(pts[0][0] + rnd.uniform(-amp, amp), pts[0][1] + rnd.uniform(-amp, amp))
        elif verb == 'lineTo':
            out.lineTo(pts[0][0] + rnd.uniform(-amp, amp), pts[0][1] + rnd.uniform(-amp, amp))
        elif verb == 'closePath':
            out.close()
        elif verb == 'curveTo':
            out.curveTo(*pts)
    return out

# ---------------------------------------------------------------- assembly
def to_tt(path):
    pen = TTGlyphPen(None)
    for verb, pts in path.segments:
        if verb == 'moveTo':
            pen.moveTo(pts[0])
        elif verb == 'lineTo':
            pen.lineTo(pts[0])
        elif verb == 'curveTo':
            pen.curveTo(*pts)
        elif verb == 'closePath':
            pen.closePath()
    return pen.glyph()

def save_font(glyphs, path, family, style, psname, weight_class, bold=False):
    named = {}
    for key, g in glyphs.items():
        g.char = ' ' if key == 'space' else key
        named[safe_glyph_name(key)] = g
    glyphs = named
    order = ['.notdef', 'space'] + [n for n in glyphs if n != 'space']
    cmap = {32: 'space'}
    for name, g in glyphs.items():
        if g.char and g.char != ' ':
            cmap[ord(g.char)] = name
    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    glyf = {'.notdef': TTGlyphPen(None).glyph(), 'space': TTGlyphPen(None).glyph()}
    metrics = {'.notdef': (600, 0), 'space': (280, 0)}
    for name, g in glyphs.items():
        p = g.build() if isinstance(g, G) else g
        p = jitter_path(p, (sum(ord(ch) for ch in name) * 977 + 13) & 0xFFFF)
        glyf[name] = to_tt(p)
        metrics[name] = (int(round(g.width if isinstance(g, G) else 580)), 40)
    fb.setupGlyf(glyf)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=820, descent=-220)
    fb.setupNameTable({
        'familyName': family,
        'styleName': style,
        'uniqueFontIdentifier': f'{family} {style} 1.000',
        'fullName': f'{family} {style}',
        'psName': psname,
        'version': 'Version 1.000',
        'copyright': 'Copyright (c) 2026 DMGAME. All rights reserved. Original typeface created for Flipside (The Other Side of the Prospectus).',
        'licenseDescription': 'Proprietary typeface owned by the Flipside project. Redistribution requires permission.',
    })
    fs = 0x20 if bold else 0x40
    fb.setupOS2(sTypoAscender=820, sTypoDescender=-220, usWinAscent=880, usWinDescent=240,
                sxHeight=XH, sCapHeight=CAP, usWeightClass=weight_class, fsSelection=fs)
    if bold:
        fb.font['head'].macStyle |= 0x1
    fb.setupPost()
    fb.setupMaxp()
    fb.save(path)
    print('saved', path, 'glyphs', len(order))

if __name__ == '__main__':
    import sys
    weight = sys.argv[1] if len(sys.argv) > 1 else 'Regular'
    out = sys.argv[2] if len(sys.argv) > 2 else r'D:\DMGAME\_fontwork\FlipsideDisplay.ttf'
    glyphs = build_latin(weight)
    glyphs.update(build_cjk(weight))
    save_font(glyphs, out, 'Flipside Display', weight,
              'FlipsideDisplay-' + weight,
              500 if weight == 'Label' else (800 if weight == 'Heavy' else 600),
              bold=(weight == 'Heavy'))
