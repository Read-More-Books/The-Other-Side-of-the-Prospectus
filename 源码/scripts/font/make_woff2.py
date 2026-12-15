from fontTools.ttLib import TTFont
import os
for name in ('FlipsideDisplay-Regular','FlipsideDisplay-Heavy'):
    src=rf'D:\DMGAME\_fontwork\{name}.ttf'
    f=TTFont(src); f.flavor='woff2'; f.save(rf'D:\DMGAME\_fontwork\{name}.woff2')
    print(name, os.path.getsize(src), os.path.getsize(rf'D:\DMGAME\_fontwork\{name}.woff2'))
