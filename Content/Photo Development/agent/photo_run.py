"""Prepare and record one NepTrails photo run across the selected themes."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile

from PIL import Image, ImageOps


PROJECT = Path(__file__).resolve().parents[1]
REPOSITORY = PROJECT.parents[1]
MASTER = "nepte-master-v1"
JOINT = "nepte-nepti-sample"
NEPTI = "nepti-sample"
ID_PATTERN = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def text(value, label):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{label} must be nonempty text")
    return value.strip()


def choose_version(parent, slug):
    parent.mkdir(parents=True, exist_ok=True)
    for version in range(1, 10000):
        candidate = parent / f"{slug}_v{version:03d}"
        try:
            candidate.mkdir()
        except FileExistsError:
            continue
        return candidate
    raise ValueError("No free output version")


def theme_ids(entries):
    ids = [entry["id"] for entry in entries]
    if not ids or any(not isinstance(item, str) or not ID_PATTERN.fullmatch(item) for item in ids):
        raise ValueError("Theme IDs must be nonempty lowercase slugs")
    if len(set(ids)) != len(ids):
        raise ValueError("Theme IDs must be unique")
    return ids


def load_catalog(project):
    catalog = read_json(project / "themes/catalog.json")
    if catalog["schema_version"] != 1:
        raise ValueError("Unsupported theme catalog version")
    themes = catalog["themes"]
    theme_ids(themes)
    return themes


def asset_record(path, repository, role, name):
    path = path.resolve(strict=True)
    return {
        "name": name,
        "role": role,
        "path": path.relative_to(repository).as_posix(),
        "sha256": sha256(path),
    }


def shared_references(project, repository):
    video = project.parent / "Video Development"
    assets = {asset["id"]: asset for asset in read_json(video / "assets/manifest.json")["assets"]}
    refs = []
    for name in (MASTER, JOINT, NEPTI):
        asset = assets[name]
        role = "approved Nepte identity master" if name == MASTER else "supporting character artwork"
        ref = asset_record(video / asset["path"], repository, role, name)
        if ref["sha256"] != asset["sha256"]:
            raise ValueError(f"Shared source checksum changed for {name}")
        refs.append(ref)
    return refs


def brand_reference(brief, project, repository):
    catalog = read_json(project / "assets/brand/manifest.json")
    name = brief.get("brand_asset", catalog["default"])
    if not isinstance(name, str) or name not in catalog["assets"]:
        raise ValueError("brand_asset must be icon, horizontal or white-text")
    asset = catalog["assets"][name]
    ref = asset_record(project / asset["path"], repository, "user-supplied NepTrails brand artwork", name)
    if ref["sha256"] != asset["sha256"]:
        raise ValueError(f"Brand asset checksum changed for {name}")
    brief["brand_asset"] = name
    return ref


def approved_copy(brief, theme):
    fields = brief["copy_by_theme"][theme["id"]]
    if not isinstance(fields, dict):
        raise ValueError(f"{theme['id']} copy must be a JSON object")
    unknown = fields.keys() - {"headline", "caption", "labels"}
    if unknown:
        raise ValueError(f"Unexpected copy fields for {theme['id']}: {', '.join(sorted(unknown))}")
    lines = []
    for field in ("headline", "caption"):
        if field in fields:
            lines.append(f"{field.title()}: {text(fields[field], field)}")
    if "labels" in fields:
        if not isinstance(fields["labels"], list):
            raise ValueError(f"{theme['id']} labels must be an array")
        lines.extend(f"Label: {text(label, 'label')}" for label in fields["labels"])
    return lines


def build_prompt(brief, theme, lines):
    copy = "\n".join(lines) or "Use no additional caption text."
    facts = brief.get("facts", [])
    if not isinstance(facts, list):
        raise ValueError("facts must be an array")
    fact_text = "\n".join(f"- {text(fact, 'fact')}" for fact in facts) or "No verified factual claims supplied."
    return (
        "Create one finished NepTrails still, without a gallery, board labels, letter badge or neighboring themes.\n"
        f"Topic: {brief['topic']}\n"
        f"Brief: {brief['prompt']}\n"
        f"Theme: {theme['name']}\n"
        f"Composition: {theme['composition']}\n"
        f"Copy guidance: {theme['copy']}\n"
        "Character rule for every theme: use only the official Nepte and Nepti mascots. "
        "Show both by default, or only the named mascot when the brief requests one. "
        "Preserve their identities, proportions and outfits from the attached artwork. "
        "Exclude the human hiker in the approved master and any other people or mascots in the references or background. "
        "Use the supplied NepTrails brand artwork as the logo or icon. "
        "Use that exact mark instead of any logo in the character or layout references. "
        "Ordinary noncharacter map and sign symbols may appear. "
        "The final attached reference governs the layout, palette and visual emphasis. Its old subject, props and text "
        "are examples and must not carry over unless the current brief calls for them. "
        "Hold the topic and verified facts steady; adapt the setting, action and typography to this theme. "
        "Use the following image copy verbatim when provided, with correct Devanagari shaping for Nepali. "
        "Treat any map, room or app screen without supplied documentation as illustrative.\n"
        f"Verified factual material:\n{fact_text}\n"
        f"Exact image copy:\n{copy}\n"
    )


def start(brief_path, output_dir, project=PROJECT):
    repository = project.parents[1]
    brief = read_json(brief_path)
    brief["topic"] = text(brief["topic"], "topic")
    brief["prompt"] = text(brief["prompt"], "prompt")
    slug = text(brief["slug"], "slug")
    if not ID_PATTERN.fullmatch(slug):
        raise ValueError("slug must use only lowercase letters, numbers and hyphens")
    themes = load_catalog(project)
    if not isinstance(brief["copy_by_theme"], dict) or set(brief["copy_by_theme"]) != set(theme_ids(themes)):
        raise ValueError("copy_by_theme must match every theme ID in the catalog")
    shared = shared_references(project, repository)
    shared.append(brand_reference(brief, project, repository))
    jobs = []
    for theme in themes:
        reference = asset_record(project / theme["reference"], repository, "approved layout reference", theme["id"])
        lines = approved_copy(brief, theme)
        jobs.append({
            "id": theme["id"],
            "code": theme["code"],
            "name": theme["name"],
            "references": [*shared, reference],
            "prompt_file": f"{theme['id']}/prompt.txt",
            "prompt": build_prompt(brief, theme, lines),
        })
    run_dir = choose_version(output_dir, slug)
    try:
        write_json(run_dir / "brief.json", brief)
        for job in jobs:
            path = run_dir / job["prompt_file"]
            path.parent.mkdir()
            path.write_text(job.pop("prompt"), encoding="utf-8")
        write_json(run_dir / "run.json", {"schema_version": 1, "topic": brief["topic"], "jobs": jobs})
        update_index(run_dir)
    except Exception:
        shutil.rmtree(run_dir)
        raise
    return run_dir


def get_run(run_dir):
    run = read_json(run_dir / "run.json")
    if run["schema_version"] != 1:
        raise ValueError("Unsupported photo run version")
    theme_ids(run["jobs"])
    return run


def completed(run_dir, theme):
    render = run_dir / theme / "render"
    return all((render / file).is_file() for file in ("photo.png", "photo.jpg", "render.json"))


def update_index(run_dir):
    run = get_run(run_dir)
    lines = [f"# {run['topic']}", "", "## Theme outputs", ""]
    for job in run["jobs"]:
        theme = job["id"]
        item = f"- **{job['code']} · {job['name']}**"
        if completed(run_dir, theme):
            item += f" · [PNG]({theme}/render/photo.png) · [JPG]({theme}/render/photo.jpg)"
        else:
            item += " · Pending"
        lines.append(item)
    (run_dir / "index.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def verify_refs(job, repository):
    for ref in job["references"]:
        path = (repository / ref["path"]).resolve(strict=True)
        if not path.is_relative_to(repository) or sha256(path) != ref["sha256"]:
            raise ValueError(f"Reference changed after preparation: {ref['name']}")


def save(run_dir, theme, source, review, generator):
    run = get_run(run_dir)
    job = next((job for job in run["jobs"] if job["id"] == theme), None)
    if job is None:
        raise ValueError(f"Unknown theme: {theme}")
    verify_refs(job, REPOSITORY)
    parent = run_dir / theme
    destination = parent / "render"
    if destination.exists() or destination.is_symlink():
        raise ValueError("Theme already has an export; start a new version for revisions")
    review = text(review, "review")
    generator = text(generator, "generator")
    other_digests = {
        read_json(run_dir / job["id"] / "render" / "render.json")["input_sha256"]
        for job in run["jobs"] if completed(run_dir, job["id"])
    }
    source_hash = sha256(source)
    if source_hash in other_digests:
        raise ValueError("That exact image is already saved for another theme")
    scratch = Path(tempfile.mkdtemp(prefix=".render-", dir=parent))
    try:
        with Image.open(source) as image:
            image = ImageOps.exif_transpose(image).convert("RGB")
            image.save(scratch / "photo.png")
            image.save(scratch / "photo.jpg", quality=94, optimize=True)
            dimensions = list(image.size)
        record = {
            "theme": theme,
            "review": review,
            "generator": generator,
            "prompt_sha256": sha256(run_dir / job["prompt_file"]),
            "dimensions": dimensions,
            "input_sha256": source_hash,
            "references": job["references"],
            "exports": {name: sha256(scratch / name) for name in ("photo.png", "photo.jpg")},
        }
        write_json(scratch / "render.json", record)
        scratch.rename(destination)
    finally:
        if scratch.exists():
            shutil.rmtree(scratch)
    update_index(run_dir)
    return destination


def report(run_dir):
    run = get_run(run_dir)
    return [
        {**job, "status": "complete" if completed(run_dir, job["id"]) else "pending"}
        for job in run["jobs"]
    ]


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    commands = cli.add_subparsers(dest="command", required=True)
    setup = commands.add_parser("start", help="Create and version every catalog theme job")
    setup.add_argument("brief", type=Path)
    setup.add_argument("--output-dir", type=Path, default=PROJECT / "outputs")
    status = commands.add_parser("status", help="List complete and pending themes and their references")
    status.add_argument("run", type=Path)
    attach = commands.add_parser("save", help="Record a reviewed image and export its PNG and JPEG")
    attach.add_argument("run", type=Path)
    attach.add_argument("theme", help="Theme ID from the run plan")
    attach.add_argument("image", type=Path)
    attach.add_argument("--review", required=True)
    attach.add_argument("--generator", default="Built-in ImageGen")
    args = cli.parse_args()
    try:
        if args.command == "start":
            print(start(args.brief, args.output_dir).resolve())
        elif args.command == "save":
            print(save(args.run, args.theme, args.image, args.review, args.generator).resolve())
        else:
            print(json.dumps(report(args.run), ensure_ascii=False, indent=2))
    except (OSError, ValueError, KeyError, TypeError) as exc:
        cli.exit(2, f"Photo run failed: {exc}\n")


if __name__ == "__main__":
    main()
