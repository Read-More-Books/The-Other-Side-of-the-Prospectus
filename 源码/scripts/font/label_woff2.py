from fontTools.ttLib import TTFont
import os
f=TTFont(r'D:\DMGAME\_fontwork\FlipsideDisplay-Label.ttf'); f.flavor='woff2'; f.save(r'D:\DMGAME\_fontwork\FlipsideDisplay-Label.woff2')
print('label', os.path.getsize(r'D:\DMGAME\_fontwork\FlipsideDisplay-Label.ttf'), os.path.getsize(r'D:\DMGAME\_fontwork\FlipsideDisplay-Label.woff2'))
