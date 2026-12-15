from PIL import Image, ImageDraw, ImageFont

F = r'D:\DMGAME\_fontwork\FlipsideDisplay-Regular.ttf'
W, H = 1500, 2000
img = Image.new('RGB', (W, H), '#efe6d2')
d = ImageDraw.Draw(img)

def f(sz):
    return ImageFont.truetype(F, sz)

def text(xy, s, sz, fill='#1d1a13', spacing=0):
    d.text(xy, s, font=f(sz), fill=fill)

# header
text((60, 40), 'FLIPSIDE', 150)
text((64, 220), 'The Other Side of the Prospectus', 54, '#8d3c1d')
d.line((60, 300, 1440, 300), fill='#b4a488', width=2)

y = 330
for label, s, sz in [
    ('UPPER', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 74),
    ('LOWER', 'abcdefghijklmnopqrstuvwxyz', 74),
    ('DIGITS', '0123456789', 84),
    ('PUNCT', '.,:;!?  \'\" - – — ( ) [ ] { } / \\ … · × → + = < > * _ # % @ & ¥ $ € ° ©', 60),
]:
    d.text((60, y), label, font=f(22), fill='#776d5b')
    d.text((60, y + 30), s, font=f(sz), fill='#1d1a13')
    y += sz + 90

# sizes
y += 10
d.text((60, y), 'SIZE LADDER', font=f(22), fill='#776d5b')
y += 36
for sz in (96, 72, 48, 32, 24, 18, 14, 12):
    d.text((60, y), f'The Other Side of the Prospectus · 2026', font=f(sz), fill='#1d1a13')
    y += sz + 22

# tabular numbers
y += 20
d.text((60, y), 'TABULAR FIGURES', font=f(22), fill='#776d5b')
y += 36
rows = [('WEEK', '04', '128', '3.42'), ('GPA', '3.85', '21', '088'), ('RANK', '12', '46', '2026')]
for r in rows:
    d.text((60, y), r[0], font=f(18), fill='#776d5b')
    d.text((220, y), r[1], font=f(46), fill='#1d1a13')
    d.text((420, y), r[2], font=f(46), fill='#1d1a13')
    d.text((620, y), r[3], font=f(46), fill='#1d1a13')
    y += 60

img.save(r'D:\DMGAME\_fontwork\preview-latin.png')
print('ok')
