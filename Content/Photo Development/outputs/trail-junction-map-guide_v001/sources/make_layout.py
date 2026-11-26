from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps

src=Path(__file__).parent
canvas=Image.new('RGB',(1080,1920),'#F7F7F0')
d=ImageDraw.Draw(canvas)
fore='#163A32'; muted='#4B645B'; green='#216347'; gold='#EABC5F'
def font(name,size):
    return ImageFont.truetype('/System/Library/Fonts/Supplemental/'+name+'.ttf',size)
def t(x,y,text,size,ink=fore,family='Arial',anchor='lt'):
    d.text((x,y),text,font=font(family,size),fill=ink,anchor=anchor)
def pill(x,y,w,h,label,bg,fg):
    d.rounded_rectangle((x,y,x+w,y+h),radius=h//2,fill=bg)
    t(x+w//2,y+h//2,label,28,fg,'Arial Bold','mm')

d.rectangle((0,0,1080,270),fill=fore)
t(70,53,'NEPTRAILS  /  MAP BASICS',31,gold,'Arial Bold')
t(70,116,'When the trail splits',74,'#FFFFFF','Georgia Bold')
t(73,213,'Find the branch that matches your planned route.',32,'#DFEDE3')

with Image.open(src/'trail.jpg') as opened:
    hero=ImageOps.fit(opened.convert('RGB'),(1080,438),centering=(0.6,0.56),method=Image.Resampling.LANCZOS)
canvas.paste(hero,(0,270))
pill(68,304,252,53,'ON THE TRAIL',fore,'#FFFFFF')

d.rounded_rectangle((60,741,1020,1292),radius=30,fill='#E9F0E6')
t(99,782,'READ THE JUNCTION',34,fore,'Arial Bold')
t(981,787,'EXAMPLE MAP',26,muted,'Arial Bold','rt')
hub=(542,1085)
d.line([(542,1202),hub],fill='#88A797',width=16)
for y in [944, 980, 1016, 1052]:
    d.line(((542,y),(542,y+22)),fill='#82988B',width=12)
for a,b in [((518,1061),(478,1025)),((461,1011),(426,981)),((409,966),(374,934)),((356,917),(332,896))]:
    d.line((a,b),fill='#82988B',width=12)
d.line([hub,(650,1018),(723,977),(774,948)],fill=green,width=18,joint='curve')
d.polygon([(810,928),(784,965),(764,931)],fill=green)
d.ellipse((521,1064,563,1106),fill=gold,outline=fore,width=5)
pill(422,1120,242,53,'YOU ARE HERE',fore,'#FFFFFF')
t(240,855,'Other trails',32,muted,'Arial Bold')
t(819,869,'Planned route',32,green,'Arial Bold','mt')
t(542,1224,'Trail you came from',32,muted,'Arial','mt')

for i,(title,body) in enumerate([
    ('Stop at the junction','Keep your group together while you check.'),
    ('Match the sign to your map','Find your position on a paper or offline map.'),
    ('Follow the marked branch','Check the next marker against your route.'),
]):
    y=1330+i*143
    d.ellipse((67,y,126,y+59),fill=fore)
    t(96,y+29,str(i+1),33,'#FFFFFF','Arial Bold','mm')
    t(152,y+1,title,42,fore,'Arial Bold')
    t(153,y+57,body,32,muted)
    if i<2:
        d.line((152,y+115,1000,y+115),fill='#D2DED5',width=3)

d.rounded_rectangle((64,1765,1016,1854),radius=25,fill='#F1E4BD')
t(96,1786,'Unsure? Pause and recheck before taking a branch.',34,fore,'Arial Bold')
t(67,1881,'Example map for learning  ·  Photo by Abdul Kayum / Unsplash',23,muted)

canvas.save(src/'background.png')
