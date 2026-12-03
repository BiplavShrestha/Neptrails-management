"""Recompose the fourteen clean-source December posts with verified custom fonts."""

from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
import tempfile

bundle = Path(__file__).resolve().parent
outputs = bundle.parent
repo = outputs.parents[2]
project = outputs.parent
fonts = project / "assets/fonts/december-typography-v001"
logo = project / "assets/brand/neptrails_logo.png"

topic_lines = {
    "05": ("बुकिङको सोधपुछ", "सिधै WhatsApp मा"),
    "07": ("हाइकमा निस्कनुअघि", "नक्सा तयार छ?"),
    "09": ("बुकिङको पहिलो", "जवाफमा के लेख्ने?"),
    "11": ("नक्सामा हाइक सुरु हुने", "ठाउँ कहाँ छ?"),
    "13": ("मिति, पाहुना र कोठा —", "एकै सन्देशमा"),
    "15": ("बाटोको चिन्ह नक्सासँग", "कसरी मिलाउने?"),
    "17": ("पाहुनालाई पुग्ने बाटो", "कसरी पठाउने?"),
    "19": ("आधा दिनमा कति", "टाढा हिँड्ने?"),
    "21": ("कोठा खाली छ?", "स्पष्ट जवाफ दिऔँ"),
    "23": ("ट्रेल र क्याम्पसाइट", "एउटै यात्रामा"),
    "25": ("पाहुनाले बुकिङअघि", "कुन फोटो हेर्न चाहन्छन्?"),
    "27": ("सिग्नल हराउनुअघि", "नक्सा जाँचौँ"),
    "29": ("बुकिङ पक्का गर्दा", "के लेख्ने?"),
    "31": ("अर्को हाइकका लागि", "कुन ट्रेल हेर्ने?"),
}


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def read_json(path):
    return json.loads(path.read_text())


def save_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def relative(path):
    return str(path.relative_to(repo))


def typography_reference(name, file):
    path = fonts / file
    return {"name":name, "role":"exact font file used by CoreText", "path":relative(path), "sha256":digest(path)}


def revise_compositor(original):
    original = original.replace("KohinoorDevanagari-Bold", "Poppins-Bold")
    original = original.replace('"AvenirNext-DemiBold"', '"Cabin"')
    original = original.replace('owner ? "KohinoorDevanagari-Semibold" : "Cabin"', '"Cabin"')
    glyph_decision = (
        "        let ink = CTLineGetBoundsWithOptions(line, .useGlyphPathBounds)\n"
        "        let left = (canvasWidth-ink.width)/2-ink.minX\n"
        "        let baseline = canvasHeight-top-ink.maxY\n"
        "        let inkBox = CGRect(x:left+ink.minX,y:top,width:ink.width,height:ink.height)\n"
        "        exactTypography.inspect(line, role: fontRole, text: value, inkBox: inkBox)\n"
        "        context.textPosition = CGPoint(x:left, y:baseline)"
    )
    if "baselineFont = " in original:
        original = original.replace(
            "CTFontCreateWithName(fontName as CFString, sizeToUse, nil)",
            "exactTypography.font(role: fontName, size: sizeToUse)",
        )
        original = original.replace(
            "        context.textPosition = CGPoint(x: (size.width - width) / 2, y: size.height - top - CTFontGetAscent(baselineFont))",
            glyph_decision.replace("canvasWidth", "size.width").replace("canvasHeight", "size.height").replace("fontRole", "fontName"),
        )
    else:
        original = original.replace(
            "CTFontCreateWithName(face as CFString, pointSize, nil)",
            "exactTypography.font(role: face, size: pointSize)",
        )
        original = original.replace(
            "        context.textPosition = CGPoint(x: (width-lineWidth)/2, y: height-top-CTFontGetAscent(font))",
            glyph_decision.replace("canvasWidth", "width").replace("canvasHeight", "height").replace("fontRole", "face"),
        )
        original = original.replace("guard a.count == 8", "guard a.count == 9")
    assert "exactTypography.inspect" in original and "CTFontCreateWithName" not in original
    return (bundle / "typography.swift").read_text() + "\n" + original


def compose_variant(day, stage, compositor):
    pair_name = "december-owner-whatsapp" if day == "05" else f"december-trial-202612{day}"
    old = outputs / (pair_name + "_v001")
    new = outputs / (pair_name + "_v002")
    if new.exists():
        raise FileExistsError(new)
    destination = stage / new.name
    destination.mkdir()

    brief = read_json(old / "brief.json")
    run = read_json(old / "run.json")
    line1, line2 = topic_lines[day]
    headline = " ".join(topic_lines[day])
    for copy in brief["copy_by_theme"].values():
        assert copy["headline"] == headline and copy["labels"] == ["neptrails.com"]
    source = destination / "source"
    source.mkdir()
    (source / "compose.swift").write_text(compositor["source"])
    if (old / "hero.png").is_file():
        previous_art, art = old / "hero.png", destination / "hero.png"
    else:
        previous_art, art = old / "source/illustration.png", destination / "source/illustration.png"
    shutil.copyfile(previous_art, art)
    art_sha = digest(art)
    assert art_sha == digest(previous_art)
    for source_file in ("illustration-prompt.txt", "imagegen.json"):
        existing = old / "source" / source_file
        if existing.is_file():
            shutil.copyfile(existing, source / source_file)

    typography_files = [
        typography_reference("poppins-bold", "Poppins-Bold.ttf"),
        typography_reference("cabin", "Cabin.ttf"),
    ]
    reused_art = {
        "name":"original-illustration", "role":"original v001 hero reused byte for byte",
        "path":relative(previous_art), "sha256":art_sha,
    }
    brief["previous_version"] = relative(old)
    brief["typography"] = typography_files
    save_json(destination / "brief.json", brief)
    run["previous_version"] = relative(old)
    run["typography"] = typography_files
    evidence_rows = []
    read_width = 1080
    for job in run["jobs"]:
        style = job["id"]
        height = {"feed":1350, "story":1920}[style]
        render = destination / style / "render"
        render.mkdir(parents=True)
        prompt_file = destination / style / "prompt.txt"
        prompt_file.write_text(f"{style.title()} frame preserving the source illustration and {old.name} hierarchy.\n"
                               f"Headline: {headline}\nPoppins-Bold for the headline, Cabin for neptrails.com.\n")
        output = str(render / "photo")
        exe = str(compositor["binary"])
        if compositor["kind"] == "poster":
            command = [exe, str(art), str(logo), style, output, line1, line2, "", "neptrails.com", str(fonts)]
        else:
            command = [exe, str(art), str(logo), day, style, output, line1, line2, str(fonts)]
        out = subprocess.run(command, check=True, capture_output=True, text=True).stdout
        checked = [json.loads(line) for line in out.splitlines()]
        assert [(x["text"],x["role"]) for x in checked] == [(line1,"Poppins-Bold"),(line2,"Poppins-Bold"),("neptrails.com","Cabin")]
        for row in checked:
            x,y,w,h = row["ink_box_xywh"]
            assert x >= 0 and y >= 0 and x+w <= read_width and y+h <= height
        png = render / "photo.png"
        with png.open("rb") as file:
            header = file.read(24)
        dimensions = list(struct.unpack(">II", header[16:24]))
        assert dimensions == [read_width,height]
        job["prompt_file"] = f"{style}/prompt.txt"
        job["references"] = job.get("references", []) + [reused_art] + typography_files
        previous_meta = read_json(old / style / "render/render.json")
        meta = {
            **previous_meta,
            "generator":"CoreText and CoreGraphics typography rebuild from the original illustration",
            "review":"Exact fonts verified from every drawn glyph run; the original illustration, headline wording and supplied logo are preserved.",
            "references":job["references"],
            "prompt_sha256":digest(prompt_file),
            "dimensions":dimensions,
            "input_sha256":art_sha,
            "illustration_sha256":art_sha,
            "exports":{n:digest(render/n) for n in ("photo.png","photo.jpg")},
            "font_evidence":checked,
        }
        save_json(render / "render.json", meta)
        evidence_rows.append({
            "format":style,
            "source_version":relative(old),
            "image":relative(new / style / "render/photo.png"),
            "image_sha256":meta["exports"]["photo.png"],
            "dimensions":dimensions,
            "original_illustration_sha256":art_sha,
            "font_evidence":checked,
        })
    save_json(destination / "run.json", run)
    (destination / "index.md").write_text(
        f"# {headline}\n\n"
        "This revision uses the original illustration and logo. Exact Poppins Bold and Cabin fonts "
        "were checked against all glyph runs in both placements.\n\n"
        "- [Feed image](feed/render/photo.png) · [Render and font record](feed/render/render.json)\n"
        "- [Story image](story/render/photo.png) · [Render and font record](story/render/render.json)\n\n"
        "[Campaign attachment manifest](run.json) · [Source and approved copy](brief.json)\n"
    )
    return destination, new, {"day":day, "headline":headline, "run":relative(new / "run.json"), "release_previews":evidence_rows}


def main():
    selected = sys.argv[1:] or list(topic_lines)
    for day in selected:
        assert day in topic_lines
    for name in ("Poppins-Bold.ttf", "Cabin.ttf"):
        assert (fonts / name).is_file()
    with tempfile.TemporaryDirectory(prefix="weekday-typography-", dir="/private/tmp") as working:
        stage = Path(working)
        variants = {}
        by_day = {}
        for day in selected:
            pair = "december-owner-whatsapp" if day == "05" else f"december-trial-202612{day}"
            old = outputs/(pair+"_v001")
            original = (old/"source/compose.swift").read_text()
            src = revise_compositor(original)
            key = sha256(src.encode()).hexdigest()[:12]
            by_day[day] = key
            if key in variants:
                continue
            file = stage / f"compose-{key}.swift"
            file.write_text(src)
            binary = stage / f"compose-{key}"
            variants[key] = {"binary":binary,"source":src,"file":file,"kind":"poster" if "baselineFont = " in src else "design"}
        for variant in variants.values():
            subprocess.run(
                ["swiftc","-module-cache-path",str(stage/"module-cache"),str(variant["file"]),"-o",str(variant["binary"])],
                check=True,
            )
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(lambda day:compose_variant(day,stage,variants[by_day[day]]),selected))
        evidence = []
        for temporary, destination, record in results:
            shutil.move(str(temporary), str(destination))
            evidence.append(record)
            print(record["day"], record["run"], flush=True)
        evidence_path = bundle / "font-evidence.json"
        current = read_json(evidence_path) if evidence_path.exists() else []
        known = {r["day"]:r for r in current + evidence}
        save_json(evidence_path, [known[d] for d in sorted(known)])


if __name__ == "__main__":
    main()
