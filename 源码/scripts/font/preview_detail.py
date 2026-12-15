from PIL import Image, ImageDraw, ImageFont
F = r'D:\DMGAME\_fontwork\FlipsideDisplay-Regular.ttf'
img = Image.new('RGB', (1600, 1000), '#efe6d2')
d = ImageDraw.Draw(img)
def f(sz): return ImageFont.truetype(F, sz)
d.text((40, 20), 'C G S  e s g  a', font=f(190), fill='#1d1a13')
d.text((40, 250), '0 2 3 5 6 8 9', font=f(220), fill='#1d1a13')
d.text((40, 540), '() [] {} & @ # % ¥ $ €', font=f(120), fill='#1d1a13')
d.text((40, 740), 'The Other Side of the Prospectus', font=f(80), fill='#1d1a13')
img.save(r'D:\DMGAME\_fontwork\preview-detail.png')
print('ok')
