from PIL import Image, ImageDraw, ImageFont
F=r'D:\DMGAME\_fontwork\FlipsideDisplay-Label.ttf'
img=Image.new('RGB',(900,500),'#efe6d2'); d=ImageDraw.Draw(img)
small=ImageFont.truetype(F,13)
d.text((30,30),'01 02 03 04 05 06 07 08 09',font=small,fill='#1d1a13')
big=ImageFont.truetype(F,70)
d.text((30,80),'0123456789',font=big,fill='#1d1a13')
# upscale small region
crop=img.crop((0,0,520,70)).resize((1560,210),Image.NEAREST)
out=Image.new('RGB',(1560,600),'#efe6d2'); out.paste(crop,(0,0)); out.paste(img.crop((0,80,900,220)).resize((1350,210),Image.LANCZOS),(0,250))
out.save(r'D:\DMGAME\_fontwork\preview-digits.png')
print('ok')
