from fontTools.ttLib import TTFont
import os, hashlib, json
files=[
 r'D:\DMGAME\_fontwork\FlipsideDisplay-Label.ttf',
 r'D:\DMGAME\_fontwork\FlipsideDisplay-Regular.ttf',
 r'D:\DMGAME\_fontwork\FlipsideDisplay-Heavy.ttf',
 r'D:\DMGAME\_fontwork\FlipsideTextSC-Regular.ttf',
 r'D:\DMGAME\_fontwork\FlipsideTextSC-Medium.ttf',
 r'D:\DMGAME\_fontwork\FlipsideTextSC-SemiBold.ttf',
]
for p in files:
    f=TTFont(p)
    h=hashlib.sha256(open(p,'rb').read()).hexdigest()[:16]
    print(os.path.basename(p), os.path.getsize(p), 'glyphs', f['maxp'].numGlyphs, 'cmap', len(f.getBestCmap()), 'sha', h)
text=open(r'D:\DMGAME\_fontwork\body-text.txt',encoding='utf-8').read()
cjk=sum(1 for c in text if 0x4E00<=ord(c)<=0x9FFF)
print('body chars',len(text),'cjk',cjk)
