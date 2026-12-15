from PIL import Image, ImageDraw, ImageFont
F = r'D:\DMGAME\_fontwork\FlipsideDisplay-Regular.ttf'
img = Image.new('RGB', (1800, 1000), '#efe6d2')
d = ImageDraw.Draw(img)
chars = '大学四年江州'
for i, ch in enumerate(chars):
    x = 60 + (i % 3) * 580
    y = 40 + (i // 3) * 460
    d.rectangle((x, y, x + 460, y + 400), outline='#d6c9b1')
    d.line((x, y + 340, x + 460, y + 340), fill='#b4a488')
    d.text((x + 30, y + 10), ch, font=ImageFont.truetype(F, 340), fill='#1d1a13')
    d.text((x + 10, y + 410), ch, font=ImageFont.truetype(F, 30), fill='#776d5b')
img.save(r'D:\DMGAME\_fontwork\preview-cjk-grid.png')
print('ok')
