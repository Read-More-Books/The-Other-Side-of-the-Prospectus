from PIL import Image, ImageDraw, ImageFont
F = r'D:\DMGAME\_fontwork\FlipsideDisplay-Regular.ttf'
img = Image.new('RGB', (1600, 1200), '#efe6d2')
d = ImageDraw.Draw(img)
def f(sz): return ImageFont.truetype(F, sz)
d.text((50, 20), '大学四年', font=f(260), fill='#1d1a13')
d.text((50, 340), '江州', font=f(260), fill='#1d1a13')
d.text((50, 660), 'FLIPSIDE', font=f(170), fill='#8d3c1d')
d.text((50, 880), '大学四年 · The Other Side of the Prospectus', font=f(76), fill='#1d1a13')
img.save(r'D:\DMGAME\_fontwork\preview-cjk.png')
print('ok')
