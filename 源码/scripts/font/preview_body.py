from PIL import Image, ImageDraw, ImageFont
img=Image.new('RGB',(1500,850),'#efe6d2'); d=ImageDraw.Draw(img)
txt='你从县城考进江州大学。带着一个不算清楚的理想，\n和一笔不算宽裕的生活费。每周三个时间槽，两个计划由你决定。\nGPA 3.85 · 第 12 周 · 128 WEEKS · 江州大学'
for i,style in enumerate(('Regular','Medium','SemiBold')):
    f=ImageFont.truetype(rf'D:\DMGAME\_fontwork\FlipsideTextSC-{style}.ttf', 38)
    d.text((40,30+i*270), style, font=ImageFont.truetype(r'C:\Windows\Fonts\consola.ttf',20), fill='#776d5b')
    d.text((40,60+i*270), txt, font=f, fill='#1d1a13', spacing=16)
img.save(r'D:\DMGAME\_fontwork\preview-body.png')
print('ok')
