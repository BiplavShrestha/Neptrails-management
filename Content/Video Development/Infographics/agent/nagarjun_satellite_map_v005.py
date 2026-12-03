"""Full-screen Sentinel-2 map. Draw each excerpt in walking order along measured GPS."""
from bisect import bisect_right
from dataclasses import dataclass
from functools import lru_cache
import json
import math

from PIL import Image, ImageDraw

import nagarjun_terrain_map_v004 as gis


W,H=1080,1920
BASE=gis.field.ROOT/"assets/ui/nagarjun-satellite-v005"
CREAM,DARK,GOLD=gis.CREAM,gis.DARK,gis.GOLD
TRACK="#74BDB2"
NAMES={1:"Sitapaila Chowk",2:"Tergar",3:"NepTrails office",4:"Batase Dada",
       5:"White Gumba View Spot",6:"Monkey Trail"}


@dataclass(frozen=True)
class Leg:
    start:int
    end:int
    name:str
    tag:str
    lines:tuple


# Each tuple is an inclusive vertex range within one GeoPackage feature. Separate
# tuples remain separate strokes, including when one stops short of a waypoint.
LEGS=(
    Leg(1,3,"Meet at NepTrails","400 m from Sitapaila Chowk",((4,1,2),)),
    Leg(3,2,"Tergar Osel Ling","From the NepTrails office",((4,2,170),)),
    Leg(2,5,"White Gumba View Spot","From Tergar Osel Ling",((4,170,264),(5,81,17))),
    Leg(5,4,"Batase Dada","From White Gumba View Spot",((5,17,0),)),
    Leg(4,6,"Monkey Trail","From Batase Dada",((5,0,81),(2,0,84))),
    Leg(6,3,"Back to NepTrails","From Monkey Trail Junction",((2,84,225),)),
)


class RecordedSection:
    def __init__(self,points):
        self.points=points
        self.dist=[0.]
        for a,b in zip(points,points[1:]):
            self.dist.append(self.dist[-1]+math.dist(a,b))
        self.length=self.dist[-1]

    def through(self,metres):
        if metres>=self.length:return self.points
        i=max(0,bisect_right(self.dist,metres)-1)
        fraction=(metres-self.dist[i])/(self.dist[i+1]-self.dist[i])
        return self.points[:i+1]+[gis.blend(self.points[i],self.points[i+1],fraction)]


def ease(value):
    t=min(1,max(0,value))
    return t*t*(3-2*t)


def screen_label(value,selected):
    return cached_label(value,selected)


@lru_cache(maxsize=20)
def cached_label(value,selected):
    size=35 if selected else 29
    font=gis.font(size)
    width=math.ceil(font.getlength(value))+35
    img=Image.new("RGBA",(width,57),(0,0,0,0));d=ImageDraw.Draw(img)
    d.rounded_rectangle((0,0,width-1,56),radius=15,fill=GOLD if selected else DARK,
                        outline="#FFE3A2" if selected else "#A2BAAF",width=2)
    gis.text(img,(width//2,27),value,size,DARK if selected else CREAM,True,"mm")
    return img


class SatelliteRoute:
    def __init__(self):
        self.places,lines=gis.geometry()
        self.tracks=dict(lines)
        meta=json.loads((BASE/"satellite.json").read_text(encoding="utf-8"))
        assert meta["crs"]=="EPSG:32645"
        self.west,self.south,self.east,self.north=meta["bounds"]
        self.satellite=Image.open(BASE/"satellite.png").convert("RGB")
        self.rx=self.satellite.width/(self.east-self.west)
        self.ry=self.satellite.height/(self.north-self.south)
        self.sections=[]
        for leg in LEGS:
            parts=[]
            for fid,a,b in leg.lines:
                step=1 if a<b else -1
                parts.append(RecordedSection([self.tracks[fid][v] for v in range(a,b+step,step)]))
            self.sections.append(parts)
        self.cards=[self.overlay(i) for i in range(len(LEGS))]

    def overlay(self,index):
        leg=LEGS[index]
        img=Image.new("RGBA",(W,H));d=ImageDraw.Draw(img)
        for y in range(H):
            shade=round(max(0,1-y/540)*210+max(0,(y-1380)/540)*239)
            if shade:d.line((0,y,W,y),fill=(8,27,22,shade))
        d.rounded_rectangle((57,81,367,153),radius=35,fill=CREAM)
        logo=Image.open(gis.field.ROOT/"assets/brand/neptrails_logo.png").convert("RGBA")
        logo.thumbnail((260,50),Image.Resampling.LANCZOS)
        img.alpha_composite(logo,(83,97))
        gis.text(img,(1023,101),"FRI  /  04 DEC 2026",30,CREAM,True,"rt")
        gis.text(img,(56,235),"NAGARJUN DAY HIKE",32,"#FFDC85",True)
        gis.text(img,(54,308),leg.name,71 if len(leg.name)<20 else 65,CREAM,True)
        gis.text(img,(57,426),leg.tag,37,CREAM,False)
        d.rounded_rectangle((56,1542,1023,1792),radius=30,fill=(13,44,36,242),outline="#9BB9A6",width=2)
        subtitle=["10:00 AM   ·   Meet in Sitapaila","1,501 m   ·   Monastery waypoint",
                  "1,570 m   ·   Viewpoint waypoint","1,611 m   ·   Summit waypoint",
                  "1,404 m   ·   Monkey Trail Junction","Finish at the Sitapaila office"][index]
        gis.text(img,(91,1582),subtitle,38,CREAM,True)
        d.line((93,1682,153,1682),fill=GOLD,width=9)
        gis.text(img,(171,1668),"This leg",26,CREAM)
        d.line((359,1682,419,1682),fill=TRACK,width=7)
        gis.text(img,(439,1668),"Recorded GPS sections",26,CREAM)
        gis.text(img,(92,1733),"8.1 km recorded  /  approx. 11 km full hike",28,"#DCEBDC",False)
        gis.text(img,(57,1820),"Satellite: Copernicus Sentinel-2",25,CREAM,False)
        return img

    def camera(self,i,t):
        leg=LEGS[i];a=self.places[leg.start];b=self.places[leg.end]
        # Keep every camera inside the satellite extent as it follows the leg.
        zoom=[1630,1740,2300,1530,2120,1860][i]
        center=gis.blend(a,b,.13+.75*ease((t-.08)/.78))
        span=zoom+math.sin(math.pi*t)*160
        if i==0:
            opening=(329345,3067450)
            k=ease((t-.08)/.58)
            center=gis.blend(opening,center,k);span=3500+(span-3500)*k
        if i==5:
            k=ease((t-.77)/.23)
            center=gis.blend(center,(329345,3067450),k);span+=(3500-span)*k
        half_x,half_y=span/2,span*H/W/2
        x=max(self.west+half_x,min(self.east-half_x,center[0]))
        y=max(self.south+half_y,min(self.north-half_y,center[1]))
        return x,y,span

    def frame(self,i,n,count):
        t=n/max(1,count-1);leg=LEGS[i]
        cx,cy,width=self.camera(i,t);m=width/W
        extent_left=cx-width/2;extent_top=cy+m*H/2
        viewport=self.satellite.transform((W,H),Image.Transform.AFFINE,
            (m*self.rx,0,(extent_left-self.west)*self.rx,0,m*self.ry,(self.north-extent_top)*self.ry),
            Image.Resampling.BILINEAR)
        def p(point):return round((point[0]-extent_left)/m),round((extent_top-point[1])/m)
        d=ImageDraw.Draw(viewport)
        for line in self.tracks.values():
            pixels=[p(pos) for pos in line]
            d.line(pixels,fill="#17352F",width=11,joint="curve")
            d.line(pixels,fill=TRACK,width=5,joint="curve")
        progress=ease((t-(.31 if i==0 else .09))/(.58 if i==0 else .77))
        sections=self.sections[i]
        distance=progress*sum(s.length for s in sections)
        tip=None
        for section in sections:
            if distance<=0:break
            part=section.through(min(distance,section.length))
            pixels=[p(pos) for pos in part]
            if len(pixels)>1:
                d.line(pixels,fill="#49391A",width=17,joint="curve")
                d.line(pixels,fill=GOLD,width=10,joint="curve")
            tip=pixels[-1];distance-=section.length
        if tip:
            x,y=tip;r=12+round(3*math.sin(math.pi*t))
            d.ellipse((x-r,y-r,x+r,y+r),fill="#FFF5C6",outline="#9C7330",width=3)
        # Visible destination labels are placed away from other labels and the moving tip.
        show_all=(i==0 and t<.32) or (i==5 and t>.92)
        available=[leg.end,leg.start]+([j for j in range(1,7) if j not in (leg.end,leg.start)] if show_all else [])
        used=[]
        for j in available:
            x,y=p(self.places[j])
            if not(22<x<W-22 and 490<y<1498):continue
            hot=j==leg.end
            r=19 if hot else 13
            if hot:
                pulse=round(28+4*math.sin(2*math.pi*t*2));d.ellipse((x-pulse,y-pulse,x+pulse,y+pulse),outline="#FBD98A",width=3)
            d.ellipse((x-r,y-r,x+r,y+r),fill=GOLD if hot else CREAM,outline=DARK,width=4)
            tag=screen_label(NAMES[j],hot)
            dx=30 if x+tag.width+30<W-25 else -tag.width-30
            for oy in (-66,21,-110,65):
                lx=max(20,min(W-tag.width-20,x+dx));ly=y+oy
                box=(lx,ly,lx+tag.width,ly+tag.height)
                if ly<485 or box[3]>1507:continue
                if any(box[0]<v[2]+6 and box[2]>v[0]-6 and box[1]<v[3]+4 and box[3]>v[1]-4 for v in used):continue
                viewport.paste(tag,(lx,ly),tag);used.append(box);break
        overlay=self.cards[i]
        viewport.paste(overlay,(0,0),overlay)
        # Fixed north-up orientation and scale derived from this frame's camera span.
        d.rounded_rectangle((928,512,1018,578),radius=22,fill=DARK)
        gis.text(viewport,(973,533),"N ↑",27,CREAM,True,"mt")
        metres=500 if width>2550 else 250
        span=round(metres/m);x,y=67,1484
        d.rounded_rectangle((x-13,y-45,x+span+15,y+14),radius=8,fill=DARK)
        d.line((x,y,x+span,y),fill=CREAM,width=4)
        d.line((x,y-7,x,y+4),fill=CREAM,width=3);d.line((x+span,y-7,x+span,y+4),fill=CREAM,width=3)
        gis.text(viewport,(x,y-32),f"{metres} m",20,CREAM)
        return viewport
