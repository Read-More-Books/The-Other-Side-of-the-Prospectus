import pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

def poly(pts):
    p = pathops.Path()
    p.moveTo(*pts[0])
    for q in pts[1:]:
        p.lineTo(*q)
    p.close()
    return p

def rect(x0, y0, x1, y1):
    return poly([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])

# A letter A: two diagonals + crossbar, unioned
def diag(p0, p1, w):
    x0, y0 = p0; x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    L = (dx * dx + dy * dy) ** 0.5
    nx, ny = -dy / L * w / 2, dx / L * w / 2
    return poly([
        (x0 + nx, y0 + ny), (x1 + nx, y1 + ny),
        (x1 - nx, y1 - ny), (x0 - nx, y0 - ny)
    ])

a = pathops.op(diag((40, 0), (300, 700), 78), diag((560, 0), (300, 700), 78), pathops.PathOp.UNION)
a = pathops.op(a, rect(150, 240, 450, 270), pathops.PathOp.UNION)
o_out = poly([(80, 0), (580, 0), (640, 60), (640, 640), (580, 700), (80, 700), (20, 640), (20, 60)])
o_in = poly([(170, 120), (490, 120), (520, 150), (520, 550), (490, 580), (170, 580), (140, 550), (140, 150)])
o = pathops.op(o_out, o_in, pathops.PathOp.DIFFERENCE)

glyphs = {'A': (a, 640), 'O': (o, 660)}
order = ['.notdef', 'space'] + list(glyphs.keys())
fb = FontBuilder(1000, isTTF=True)
fb.setupGlyphOrder(order)
fb.setupCharacterMap({32: 'space', 65: 'A', 79: 'O'})

def to_tt(path):
    pen = TTGlyphPen(None)
    for verb, pts in path.segments:
        if verb == 'moveTo':
            pen.moveTo(pts[0])
        elif verb == 'lineTo':
            pen.lineTo(pts[0])
        elif verb == 'curveTo':
            pen.curveTo(*pts)
        elif verb == 'qCurveTo':
            pen.qCurveTo(*pts)
        elif verb == 'closePath':
            pen.closePath()
    return pen.glyph()

glyf = {'.notdef': TTGlyphPen(None).glyph(), 'space': TTGlyphPen(None).glyph()}
metrics = {'.notdef': (600, 0), 'space': (260, 0)}
for name, (path, adv) in glyphs.items():
    glyf[name] = to_tt(path)
    metrics[name] = (adv, 40)
fb.setupGlyf(glyf)
fb.setupHorizontalMetrics(metrics)
fb.setupHorizontalHeader(ascent=820, descent=-220)
fb.setupNameTable({
    'familyName': 'Minimal Test', 'styleName': 'Regular',
    'uniqueFontIdentifier': 'Minimal Test Regular 1.0',
    'fullName': 'Minimal Test Regular', 'psName': 'MinimalTest-Regular',
    'version': 'Version 1.000'
})
fb.setupOS2(sTypoAscender=820, sTypoDescender=-220, usWinAscent=880, usWinDescent=240,
            sxHeight=500, sCapHeight=700, usWeightClass=600)
fb.setupPost()
fb.setupMaxp()
fb.save(r'D:\DMGAME\_fontwork\minimal.ttf')
print('saved', len(glyf))
