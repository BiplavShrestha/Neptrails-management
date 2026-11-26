#!/usr/bin/env python3
"""Build transparent, articulated puppets from original reference pixels.

Pillow only. Hand-traced, antialiased masks keep poster text and scenery out of
the scene. Original files remain immutable. Coordinates are in each source crop.
"""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter
from prepare_review import ROOT, digest, local_path, verify_assets


NEPTE = {
    "name": "nepte", "asset_id": "nepte-master-v1", "crop": [310, 567, 808, 1067],
    "silhouettes": [
        [(120,103),(120,83),(128,68),(143,58),(164,51),(190,49),(210,51),
         (232,32),(252,18),(276,10),(301,11),(325,17),(346,26),(365,41),
         (377,62),(382,89),(384,119),(408,143),(420,162),(423,175),
         (420,185),(409,194),(385,198),(364,195),(353,204),(365,200),
         (376,205),(379,224),(400,214),(430,200),(442,195),(449,196),
         (453,201),(452,208),(443,216),(432,223),(440,233),(442,242),
         (439,252),(431,260),(420,262),(409,258),(383,267),(348,277),
         (332,281),(340,291),(346,307),(346,320),(339,337),(318,348),
         (288,352),(289,378),(298,378),(301,391),(300,408),(313,429),
         (328,435),(339,448),(345,461),(345,473),(336,480),(317,484),
         (281,482),(247,478),(218,475),(214,468),(217,438),(217,401),
         (226,385),(228,354),(215,350),(210,373),(201,393),(204,417),
         (195,443),(193,464),(189,480),(180,487),(145,490),(115,485),
         (104,477),(109,457),(124,437),(132,410),(136,390),(142,378),
         (151,371),(153,350),(161,324),(166,304),(151,300),(124,310),
         (101,320),(83,316),(75,307),(70,286),(96,273),(119,258)],
        [(15,114),(166,101),(186,270),(35,287)],
        [(27,223),(40,222),(49,228),(51,239),(46,245),(51,252),
         (53,263),(48,274),(38,284),(23,283),(12,275),(7,264),
         (8,249),(12,238),(15,230)],
        [(135,278),(152,281),(142,315),(140,330),(134,337),(98,458),
         (95,473),(90,481),(78,477),(82,462),(86,456),(123,334),
         (117,329),(119,317)],
    ],
    "holes": [],
    "parts": [
        {"name":"left_leg", "pivot":[198,329], "polygon":[(159,315),(224,333),(215,360),(204,393),(210,430),(200,500),(97,500),(99,449),(129,392),(149,370)], "rest_degrees":0, "length_scale":1},
        {"name":"right_leg", "pivot":[258,335], "polygon":[(224,322),(288,321),(294,378),(310,420),(354,444),(357,500),(208,500),(210,404),(224,377)], "rest_degrees":0, "length_scale":1},
        {"name":"arm", "pivot":[320,253], "polygon":[(316,230),(373,226),(443,188),(464,192),(466,254),(418,275),(316,289)], "rest_degrees":0, "length_scale":1},
    ],
    "body_keep": [[(151,304),(287,304),(287,345),(252,355),(211,355),(153,343)]],
    "anchor":[250,484], "nominal_height":480,
}

NEPTI = {
    "name": "nepti", "asset_id": "nepte-nepti-sample", "crop": [620,410,1040,1040],
    "silhouettes": [
        [(4,153),(12,137),(27,122),(48,112),(69,104),(78,79),(94,58),
         (115,41),(135,30),(155,26),(181,25),(207,28),(232,38),
         (250,52),(265,77),(274,103),(300,111),(326,124),(344,141),
         (350,155),(350,173),(341,188),(324,198),(307,205),
         (305,226),(299,241),(282,253),(290,263),(295,279),
         (294,290),(308,279),(323,267),(327,240),(331,225),(337,222),
         (343,226),(346,237),(355,222),(365,215),(373,214),(379,219),
         (378,229),(386,224),(393,226),(397,233),(396,243),
         (397,249),(396,257),(388,266),(376,276),(363,286),(348,295),
         (329,309),(307,323),(282,335),(279,351),(282,369),
         (298,380),(300,393),(299,407),(283,412),(296,426),
         (307,440),(314,458),(317,478),(319,487),(320,499),
         (339,509),(351,522),(358,535),(361,547),(359,554),(345,559),
         (313,562),(274,562),(240,560),(237,553),(238,527),(239,504),
         (240,483),(236,469),(218,463),(202,453),(195,477),
         (187,500),(186,517),(185,532),(189,556),(197,580),
         (197,597),(191,607),(174,612),(147,611),(126,608),(111,603),
         (105,594),(107,579),(111,564),(113,548),(114,524),
         (116,510),(116,496),(112,483),(113,462),(117,442),
         (92,445),(67,440),(52,431),(47,414),(40,408),(35,394),
         (34,365),(37,346),(38,329),(45,317),(49,300),(64,287),
         (62,278),(53,264),(45,249),(39,238),(44,218),(47,203),
         (30,198),(15,189),(7,178),(4,165)],
        [(115,327),(142,331),(139,342),(126,346),(119,380),(107,425),
         (101,449),(89,497),(78,551),(79,563),(73,575),(68,595),
         (53,592),(58,573),(60,562),(62,551),(68,542),(81,482),
         (92,433),(100,393),(105,348),(109,339)],
    ],
    "holes": [],
    "parts": [
        {"name":"left_leg", "pivot":[164,407], "polygon":[(131,395),(211,398),(204,449),(191,506),(189,535),(203,576),(207,626),(98,626),(100,559),(109,509),(108,471)], "rest_degrees":0, "length_scale":1},
        {"name":"right_leg", "pivot":[231,411], "polygon":[(205,397),(271,398),(301,419),(327,465),(330,499),(370,522),(373,568),(230,570),(230,479),(199,454)], "rest_degrees":8, "length_scale":1.28},
        {"name":"arm", "pivot":[275,311], "polygon":[(269,289),(311,280),(325,215),(379,205),(409,223),(408,272),(358,309),(307,338),(271,345)], "rest_degrees":0, "length_scale":1},
    ],
    "body_keep": [[(116,388),(279,388),(279,413),(216,425),(157,423),(114,411)]],
    "anchor":[210,607], "nominal_height":585,
}


def mask(size, polygons):
    scale=4
    result=Image.new("L",(size[0]*scale,size[1]*scale))
    draw=ImageDraw.Draw(result)
    for points in polygons:
        draw.polygon([(round(x*scale),round(y*scale)) for x,y in points], fill=255)
    return result.resize(size,Image.Resampling.LANCZOS)


def build(output):
    originals=verify_assets(ROOT)
    registry={a["id"]:a for a in originals["assets"]}
    output.mkdir(parents=True,exist_ok=True)
    rigs=[]
    for spec in (NEPTE,NEPTI):
        source=registry[spec["asset_id"]]
        rgb=Image.open(local_path(ROOT,source["path"])).convert("RGB").crop(spec["crop"])
        alpha=mask(rgb.size,spec["silhouettes"])
        alpha=ImageChops.subtract(alpha,mask(rgb.size,spec["holes"]))
        # Remove a one-pixel poster-colour fringe before softening the silhouette.
        alpha=alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(.28))
        whole=rgb.convert("RGBA"); whole.putalpha(alpha)
        whole.save(output/(spec["name"]+"-cutout.png"))
        body_alpha=alpha.copy()
        parts=[]
        for p in spec["parts"]:
            region=mask(rgb.size,[p["polygon"]])
            part_alpha=ImageChops.multiply(alpha,region)
            body_alpha=ImageChops.subtract(body_alpha,region)
            part=rgb.convert("RGBA");part.putalpha(part_alpha)
            filename=spec["name"]+"-"+p["name"]+".png"
            part.save(output/filename)
            parts.append({k:v for k,v in p.items() if k!="polygon"}|{"path":str(output/filename)})
        # Restore a small overlap at the hips, so the original belly/vest covers
        # moving leg roots. No generated skin, outfit, face or accessory pixels.
        body_alpha=ImageChops.lighter(body_alpha,ImageChops.multiply(alpha,mask(rgb.size,spec["body_keep"])))
        body=rgb.convert("RGBA");body.putalpha(body_alpha)
        body_path=output/(spec["name"]+"-body.png");body.save(body_path)
        preview=Image.new("RGBA",rgb.size,(219,235,226,255));preview.alpha_composite(whole)
        preview.convert("RGB").save(output/(spec["name"]+"-matte-preview.png"))
        rigs.append({"name":spec["name"],"width":rgb.width,"height":rgb.height,
                     "anchor":spec["anchor"],"nominal_height":spec["nominal_height"],
                     "body":str(body_path),"parts":parts,"source_asset_id":source["id"],
                     "source_path":source["path"],"source_sha256":source["sha256"],
                     "source_crop":spec["crop"]})
    manifest={"method":"Original reference pixels, hand-traced antialiased cutouts and separate limb layers",
              "master_asset_id":"nepte-master-v1", "paid_services_used":False,
              "rigs":rigs,"builder_sha256":digest(Path(__file__))}
    (output/"rigs.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print("Prepared two articulated reference-image puppets in "+str(output))
    return manifest


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir",default="assets/rigs/character-travel-v001")
    args=parser.parse_args()
    build(local_path(ROOT,args.output_dir))
