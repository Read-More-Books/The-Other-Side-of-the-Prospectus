from PIL import Image
img=Image.open(r'D:\DMGAME\大学四年游戏设计文档\90_项目\release\captures\1x-report.png')
print(img.size)
# crop table area (based on 1280x720; screenshot shown 1024x576 scale 0.8)
crop=img.crop((40,160,990,500)).resize((1900,680),Image.LANCZOS)
crop.save(r'D:\DMGAME\_fontwork\report-crop.png')
