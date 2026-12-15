from PIL import Image, ImageDraw, ImageFont
img=Image.new('RGB',(1000,400),'#efe6d2'); d=ImageDraw.Draw(img)
f=ImageFont.truetype(r'D:\DMGAME\_fontwork\minimal.ttf', 220)
d.text((60,40),'AO',font=f,fill='#1d1a13')
img.save(r'D:\DMGAME\_fontwork\minimal.png')
print('rendered')
