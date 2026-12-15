from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont
base = r'D:\DMGAME\_fontwork\package\files\noto-serif-sc-chinese-simplified-{}-normal.woff2'
for w in (400, 600):
    f = TTFont(base.format(w))
    f.flavor = None
    out = rf'D:\DMGAME\_fontwork\NotoSerifSC-{w}.ttf'
    f.save(out)
img = Image.new('RGB', (1500, 700), '#efe6d2')
d = ImageDraw.Draw(img)
txt = '你从县城考进江州大学。带着一个不算清楚的理想，\n和一笔不算宽裕的生活费。每周三个时间槽\nGPA 3.85 · 第 12 周 · 128 WEEKS'
for i, w in enumerate((400, 600)):
    font = ImageFont.truetype(rf'D:\DMGAME\_fontwork\NotoSerifSC-{w}.ttf', 40)
    d.text((50, 40 + i * 320), f'{w}', font=ImageFont.truetype(r'C:\Windows\Fonts\consola.ttf', 22), fill='#776d5b')
    d.text((50, 75 + i * 320), txt, font=font, fill='#1d1a13', spacing=18)
img.save(r'D:\DMGAME\_fontwork\preview-noto.png')
print('ok')
