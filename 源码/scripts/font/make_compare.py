from PIL import Image, ImageDraw, ImageFont
import os
base=r'D:\DMGAME\大学四年游戏设计文档\30_美术与视听\font-integration'
before=os.path.join(base,'before'); after=os.path.join(base,'after'); comp=os.path.join(base,'compare')
os.makedirs(after,exist_ok=True); os.makedirs(comp,exist_ok=True)
for name in ('1x-title.png','1x-plan.png','1x-report.png'):
    src=os.path.join(r'D:\DMGAME\大学四年游戏设计文档\90_项目\release\captures',name)
    Image.open(src).save(os.path.join(after,name))
try: f=ImageFont.truetype(r'C:\Windows\Fonts\msyh.ttc',22)
except Exception: f=ImageFont.load_default()
for key in ('title','plan','report'):
    b=Image.open(os.path.join(before,f'1x-{key}.png')).convert('RGB')
    a=Image.open(os.path.join(after,f'1x-{key}.png')).convert('RGB')
    w,h=b.size
    out=Image.new('RGB',(w*2+24,h+52),'#efe6d2'); out.paste(b,(0,52)); out.paste(a,(w+24,52))
    d=ImageDraw.Draw(out); d.text((16,14),'BEFORE  接入前',font=f,fill='#776d5b'); d.text((w+40,14),'AFTER  接入后',font=f,fill='#8d3c1d'); d.line((w+11,52,w+11,h+52),fill='#b4a488',width=2)
    out.save(os.path.join(comp,f'compare-{key}.png'))
print('compare refreshed')
