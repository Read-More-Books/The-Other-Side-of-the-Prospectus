from fontTools.ttLib import TTFont
for w in (400,500,600,700):
    p=rf"D:\DMGAME\_fontwork\package\files\noto-serif-sc-chinese-simplified-{w}-normal.woff2"
    f=TTFont(p)
    print(w, 'name=',f['name'].getDebugName(1),'|',f['name'].getDebugName(2),'weightClass=',f['OS/2'].usWeightClass,'fvar=', 'fvar' in f)
