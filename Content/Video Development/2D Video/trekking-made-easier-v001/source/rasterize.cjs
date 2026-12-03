const fs = require("node:fs");
const path = require("node:path");
const { Resvg } = require(path.resolve(process.argv[2], "node_modules", "@resvg", "resvg-js"));
for (const svg of process.argv.slice(3)) {
  const image = new Resvg(fs.readFileSync(svg), { font: { loadSystemFonts: false } });
  fs.writeFileSync(svg.replace(/\.svg$/, ".png"), image.render().asPng());
}
