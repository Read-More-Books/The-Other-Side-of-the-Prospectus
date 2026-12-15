from PIL import Image, ImageDraw, ImageFont
F=r'D:\DMGAME\_fontwork\FlipsideDisplay-Regular.ttf'
img=Image.new('RGB',(1200,500),'#efe6d2'); d=ImageDraw.Draw(img)
d.text((30,20),'15 25 35 45 55 65 75 85 95',font=ImageFont.truetype(F,70),fill='#1d1a13')
d.text((30,120),'15 25 35 45 55 65 75 85 95',font=ImageFont.truetype(F,26),fill='#1d1a13')
d.text((30,180),'0123456789',font=ImageFont.truetype(F,70),fill='#1d1a13')
img.save(r'D:\DMGAME\_fontwork\preview-five.png')
print('ok')
