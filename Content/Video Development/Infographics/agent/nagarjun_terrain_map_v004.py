"""Animate the surveyed Nagarjun route over the georeferenced Copernicus relief."""
from functools import lru_cache
import json
import math
from pathlib import Path
import shutil
import sqlite3
import struct
import subprocess

from PIL import Image, ImageDraw, ImageFont

import render_nagarjun_dec04_v003 as field


W, HEADER, LAND, FOOT, TOTAL = 1080, 108, 968, 60, 1256
TERRAIN = field.ROOT / "assets/ui/nagarjun-terrain-v004"
CREAM, DARK, GOLD, AQUA = "#FAF6E8", "#102F28", "#FFCA48", "#6CE6EC"


@lru_cache(maxsize=None)
def font(size,bold=True):
    return ImageFont.truetype(str(field.studio.FONTS/("segoeuib.ttf" if bold else "segoeui.ttf")),size)


def text(img,xy,value,size=29,fill=CREAM,bold=True,anchor="lt"):
    ImageDraw.Draw(img).text(xy,value,font=font(size,bold),fill=fill,anchor=anchor)


def read_geo(blob):
    """Decode the GeoPackage header and the source's PointZ and (Multi)LineStringZ."""
    floats={0:0,1:4,2:6,3:6,4:8}[(blob[3]>>1)&7]
    def unpack(offset):
        order="<" if blob[offset] else ">"
        kind=struct.unpack_from(order+"I",blob,offset+1)[0]
        dims=3 if kind//1000==1 else 2
        offset+=5
        def point(pos):return struct.unpack_from(order+"d"*dims,blob,pos)[:2]
        if kind%1000==1:
            return [point(offset)],offset+8*dims
        count=struct.unpack_from(order+"I",blob,offset)[0];offset+=4
        if kind%1000==2:
            return [[point(offset+8*dims*i) for i in range(count)]],offset+8*dims*count
        if kind%1000==5:
            parts=[]
            for _ in range(count):
                sub,offset=unpack(offset);parts.extend(sub)
            return parts,offset
        raise ValueError(f"Unexpected source geometry {kind}")
    parts,end=unpack(8+floats*8)
    assert end==len(blob)
    return parts


def project(points):
    tool=shutil.which("gdaltransform")
    if not tool:
        installed=sorted(Path("C:/Program Files").glob("QGIS*/bin/gdaltransform.exe"))
        if not installed:raise RuntimeError("GDAL gdaltransform is required to project the source GPS.")
        tool=str(installed[-1])
    data="".join(f"{lon:.12f} {lat:.12f}\n" for lon,lat in points)
    result=subprocess.run([tool,"-s_srs","EPSG:4326","-t_srs","EPSG:32645"],input=data,
                          capture_output=True,text=True,check=True)
    coords=[tuple(map(float,row.split()[:2])) for row in result.stdout.splitlines() if row.strip()]
    assert len(coords)==len(points)
    return coords


def geometry():
    source=(field.FIELD/"Trip_week2.gpkg").resolve().as_uri()+"?mode=ro&immutable=1"
    with sqlite3.connect(source,uri=True) as db:
        lines=[(fid,part) for fid,geom in db.execute("select fid, geom from ntline order by fid")
               for part in read_geo(geom) if len(part)>1]
        points={fid:read_geo(geom)[0] for fid,geom in db.execute("select fid, geom from waypoints_nagarjun__waypoints order by fid")}
    # The newer survey poster supplies the lower Ring Road landmark.
    points[1]=(85.2826885979,27.707712283)
    gps=json.loads((field.FIELD/"media-analysis-v001/video-captures-and-waypoints.geojson").read_text(encoding="utf-8"))
    points[7]=next(f["geometry"]["coordinates"][:2] for f in gps["features"] if f["id"]=="NG-M03")
    cloud=list(points.values())+[p for _,line in lines for p in line]
    transformed=iter(project(cloud))
    points={key:next(transformed) for key in points}
    segments=[(fid,[next(transformed) for _ in line]) for fid,line in lines]
    assert [fid for fid,_ in segments]==[2,4,5]
    return points,segments


def blend(a,b,t):
    return tuple(v+(w-v)*t for v,w in zip(a,b))


class TerrainMap:
    def __init__(self):
        self.p,self.lines=geometry()
        meta=json.loads((TERRAIN/"terrain.json").read_text(encoding="utf-8"))
        self.left,self.bottom,self.right,self.top=meta["bounds"]
        if meta["crs"]!="EPSG:32645":raise ValueError("Terrain projection differs from track.")
        self.relief=Image.open(TERRAIN/"terrain.png").convert("RGB")
        self.fx=self.relief.width/(self.right-self.left)
        self.fy=self.relief.height/(self.top-self.bottom)
        for x,y in list(self.p.values())+[p for _,line in self.lines for p in line]:
            assert self.left<x<self.right and self.bottom<y<self.top
        approach=blend(self.p[1],self.p[3],.5)
        glimpse=blend(self.p[5],self.p[7],.52)
        near_return=blend(self.p[3],self.p[6],.48)
        overview=(329312,3067250,4240)
        # One continuous camera. Intermediate moves join vantage points, never track geometries.
        self.keys=[(0,overview),(76,overview),(178,(*approach,1930)),(222,(*approach,1740)),
                   (285,(*self.p[3],1600)),(309,(*self.p[3],1600)),(358,(*self.p[2],1740)),
                   (410,(*self.p[2],1620)),(475,(*self.p[5],1860)),(517,(*self.p[5],1740)),
                   (558,(*glimpse,1900)),(603,(*glimpse,1800)),(655,(*self.p[4],1750)),
                   (716,(*self.p[4],1640)),(783,(*self.p[6],2200)),(838,(*self.p[6],1930)),
                   (883,(*near_return,2300)),(923,(*self.p[3],2100)),(997,overview),(1118,overview)]
        self.header=Image.new("RGB",(W,HEADER),DARK)
        hd=ImageDraw.Draw(self.header)
        hd.rounded_rectangle((45,21,351,87),32,fill=CREAM)
        lg=Image.open(field.ROOT/"assets/brand/neptrails_logo.png").convert("RGBA")
        lg.thumbnail((259,49),Image.Resampling.LANCZOS)
        self.header.paste(lg,(67,36),lg)
        text(self.header,(1028,22),"NAGARJUN HIKING ROUTE",31,CREAM,True,"rt")
        text(self.header,(1028,65),"FRIDAY  /  04 DECEMBER 2026",21,"#E9CC80",True,"rt")
        self.foot=Image.new("RGB",(W,FOOT),DARK)
        d=ImageDraw.Draw(self.foot)
        d.line((46,29,98,29),fill=GOLD,width=6)
        text(self.foot,(115,16),"8.1 km recorded GPS",25)
        text(self.foot,(1028,17),"Relief: Copernicus DEM",23,"#DBE7D9",False,"rt")

    def camera(self,frame):
        for (f,a),(g,b) in zip(self.keys,self.keys[1:]):
            if frame<=g:
                t=max(0,(frame-f)/(g-f))
                return blend(a,b,t*t*(3-2*t))
        return self.keys[-1][1]

    def stage(self,frame):
        if frame<76:return -1,None
        if frame<193:return 0,1
        if frame<318:return 0,3
        if frame<438:return 1,2
        if frame<625:return 2,5
        if frame<747:return 3,4
        if frame<904:return 4,6
        return 5,3

    def rail(self,stage):
        return rail(stage)

    def image(self,frame):
        cx,cy,metres=self.camera(frame)
        metresperpx=metres/W
        west=cx-metres/2;north=cy+LAND*metresperpx/2
        terrain=self.relief.transform((W,LAND),Image.Transform.AFFINE,
                  (metresperpx*self.fx,0,(west-self.left)*self.fx,0,metresperpx*self.fy,(self.top-north)*self.fy),
                  Image.Resampling.BILINEAR)
        d=ImageDraw.Draw(terrain)
        def screen(p):return (round((p[0]-west)/metresperpx),round((north-p[1])/metresperpx))
        for _,line in self.lines:
            pixels=[screen(p) for p in line]
            d.line(pixels,fill="#1B261B",width=14,joint="curve")
            d.line(pixels,fill=GOLD,width=6,joint="curve")
        stage,active=self.stage(frame)
        phase=(1+math.sin(2*math.pi*frame/47))/2
        places={1:"Sitapaila Chowk",2:"Tergar",3:"NepTrails · meet / finish",
                4:"Batase Dada",5:"White Gumba View Spot",6:"Monkey Trail"}
        # Only visible point labels are drawn; label offsets keep the overview legible.
        offsets={1:(-13,25,"right"),2:(21,-46,"left"),3:(-18,-51,"right"),
                 4:(16,-48,"left"),5:(17,19,"left"),6:(-21,14,"right")}
        marker_numbers={1:"S",3:"1",2:"2",5:"3",4:"4",6:"5"}
        visible=[]
        for k in (1,2,3,4,5,6):
            x,y=screen(self.p[k])
            if -12<x<W+12 and -12<y<LAND+12:
                visible.append((k,x,y))
        for k,x,y in visible:
            if k==active:
                r=round(26+8*phase);d.ellipse((x-r,y-r,x+r,y+r),outline="#FFE7A1",width=3)
            sz=19 if k==active else 15
            d.ellipse((x-sz,y-sz,x+sz,y+sz),fill=GOLD if k==active else CREAM,outline=DARK,width=3)
            text(terrain,(x,y),marker_numbers[k],19 if k==active else 16,DARK,True,"mm")
        for k,x,y in visible:
            dx,dy,side=offsets[k]
            tag=label(places[k],k==active)
            xx=x+dx-(tag.width if side=="right" else 0);yy=y+dy
            # Avoid detached labels when a stop is beyond the camera edge.
            if xx+tag.width<60 or xx>W-60 or yy<8 or yy+tag.height>LAND-59:
                continue
            xx=max(12,min(W-tag.width-12,xx))
            terrain.paste(tag,(xx,yy),tag)
        if 535<=frame<625:
            x,y=screen(self.p[7]);r=13
            d.polygon([(x,y-r),(x+r,y),(x,y+r),(x-r,y)],fill=AQUA,outline=DARK,width=3)
            tag=label("Hillside camera",False,True);xx=max(14,min(W-tag.width-14,x+18))
            terrain.paste(tag,(xx,y+10),tag)
        # North and scale depend on the live viewport. No invented links cross the track gaps.
        d.rounded_rectangle((W-110,24,W-36,85),radius=20,fill=DARK)
        text(terrain,(W-73,41),"N ↑",24,CREAM,True,"mt")
        length_m=500 if metres>2700 else 250
        length=round(length_m/metresperpx)
        x,y=50,LAND-38
        d.rounded_rectangle((x-16,y-42,x+length+17,y+22),radius=10,fill=DARK)
        d.line((x,y,x+length,y),fill=CREAM,width=4)
        d.line((x,y-8,x,y+5),fill=CREAM,width=3)
        d.line((x+length,y-8,x+length,y+5),fill=CREAM,width=3)
        text(terrain,(x,y-33),f"{length_m} m",20,CREAM,True)
        out=Image.new("RGB",(W,TOTAL),DARK)
        out.paste(self.header,(0,0));out.paste(terrain,(0,HEADER))
        out.paste(self.foot,(0,HEADER+LAND))
        out.paste(self.rail(stage),(0,HEADER+LAND+FOOT))
        return out


@lru_cache(maxsize=20)
def label(value,hot,cyan=False):
    ft=font(29 if hot else 24)
    w=math.ceil(ft.getlength(value))+22
    tag=Image.new("RGBA",(w,42),(0,0,0,0))
    d=ImageDraw.Draw(tag)
    d.rounded_rectangle((0,0,w-1,41),radius=10,fill=GOLD if hot else DARK,
                        outline=AQUA if cyan else ("#F9DE80" if hot else "#769485"),width=2)
    text(tag,(w/2,20),value,29 if hot else 24,DARK if hot else (AQUA if cyan else CREAM),True,"mm")
    return tag


@lru_cache(maxsize=8)
def rail(stage):
    h=TOTAL-HEADER-LAND-FOOT
    rail=Image.new("RGB",(W,h),"#EDECDD");d=ImageDraw.Draw(rail)
    labels=["Meet","Tergar","View spot","Batase","Monkey","Finish"]
    xs=[67,246,443,627,803,1000];y=33
    for i,x in enumerate(xs[:-1]):
        x2=xs[i+1]
        color="#438369" if i<stage else "#A9B5A4"
        d.line((x,y,x2,y),fill=color,width=4)
        mid=(x+x2)//2
        d.polygon(((mid-2,y-5),(mid+7,y),(mid-2,y+5)),fill=color)
    for i,(x,name) in enumerate(zip(xs,labels)):
        color=GOLD if i==stage else (DARK if i<stage else "#F8F5EA")
        d.ellipse((x-13,y-13,x+13,y+13),fill=color,outline=DARK,width=3)
        if i==stage:d.ellipse((x-20,y-20,x+20,y+20),outline=DARK,width=2)
        text(rail,(x,65),name,26,DARK if i<=stage else "#485E4F",i==stage,"mt")
    return rail


def encode(tmp,frames):
    terrain=TerrainMap()
    lengths={str(fid):round(sum(math.dist(a,b) for a,b in zip(line,line[1:])),2) for fid,line in terrain.lines}
    evidence={"map_crs":"EPSG:32645","segment_vertex_counts":{str(i):len(line) for i,line in terrain.lines},
              "utm_lengths_metres":lengths,"route_line_total_metres":round(sum(lengths.values()),2),
              "camera_commands_frame_easting_northing_width_m":[[frame,*values] for frame,values in terrain.keys],
              "hill_camera_to_white_gumba_waypoint_metres":round(math.dist(terrain.p[7],terrain.p[5]),1),
              "terrain_sha256":field.hashlib.sha256((TERRAIN/"terrain.png").read_bytes()).hexdigest()}
    dest=tmp/"terrain-map.mp4"
    args=[field.FF,"-v","error","-y","-f","rawvideo","-pixel_format","rgb24","-video_size",f"{W}x{TOTAL}",
          "-framerate","30","-i","pipe:0","-an","-c:v","libx264","-threads","4","-crf","18","-preset","veryfast",
          "-pix_fmt","yuv420p","-video_track_timescale","30000",str(dest)]
    proc=subprocess.Popen(args,stdin=subprocess.PIPE)
    try:
        for i in range(frames):
            proc.stdin.write(terrain.image(i).tobytes())
    finally:
        proc.stdin.close()
    if proc.wait()!=0:raise RuntimeError("Terrain animation encoding failed")
    return dest,evidence
