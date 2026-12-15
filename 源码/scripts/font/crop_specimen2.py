from PIL import Image
img=Image.open(r'D:\DMGAME\大学四年游戏设计文档\30_美术与视听\font-integration\FLIPSIDE_TYPE_SPECIMEN.png')
img.crop((0,820,1280,1250)).save(r'D:\DMGAME\_fontwork\specimen-charset2.png')
