import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, chmodSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { parseSalesHandover } from "./sales-handover-data";

// Copy only the image references in the reviewed handover, never its private text.
function main() {
  const args = process.argv.slice(2);
  if (args.length !== 3 || args[0] !== "--source" || !["--dry-run", "--apply"].includes(args[2]!)) {
    throw new Error("Use --source /absolute/path/to/Sales/Discovery_finalpoint_list.md --dry-run or --apply.");
  }
  const source = realpathSync(args[1]!);
  const sourceRoot = path.dirname(source);
  const destination = path.resolve("storage/sales");
  const records = parseSalesHandover(readFileSync(source, "utf8"), (ref) => existsSync(path.join(sourceRoot, ref)));
  const refs = [...new Set(records.flatMap((record) => [...record.photos, ...record.discoveryListingImages, ...record.informationImages]))];
  const files = refs.map((ref) => {
    const from = realpathSync(path.join(sourceRoot, ref));
    const to = path.join(destination, ref);
    if (!from.startsWith(sourceRoot + path.sep)) throw new Error("Source image escapes the Sales folder.");
    const hash = checksum(from);
    if (existsSync(to) && checksum(to) !== hash) throw new Error("A destination image conflicts with the source. No images were overwritten.");
    return { from, to, hash };
  });
  const missing = files.filter(({ to }) => !existsSync(to));
  console.log(`Validated ${files.length} unique images; ${missing.length} need copying.`);
  if (args[2] === "--dry-run") return;
  for (const { from, to, hash } of missing) {
    mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
    copyFileSync(from, to, constants.COPYFILE_EXCL);
    chmodSync(to, 0o600);
    if (checksum(to) !== hash) throw new Error("Image copy verification failed.");
  }
  console.log(`Verified ${files.length} private image copies in storage/sales. Original files were preserved.`);
}

function checksum(filename: string) { return createHash("sha256").update(readFileSync(filename)).digest("hex"); }
try { main(); } catch { console.error("Image copy failed. Check the source, destination permissions, and conflicting files. No original source files were changed."); process.exitCode = 1; }
