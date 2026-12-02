"use strict";

const { createInterface } = require("node:readline");
const sharp = require(process.argv[2]);
const width = Number(process.argv[3]);
const height = Number(process.argv[4]);
const density = Number(process.argv[5]);

sharp.concurrency(1);
sharp.cache(false);

async function render() {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of input) {
    const svg = Buffer.from(JSON.parse(line), "utf8");
    const pixels = await sharp(svg, { density })
      .resize(width, height, { fit: "fill", kernel: "lanczos3" })
      .flatten({ background: "#2b2232" })
      .removeAlpha()
      .raw()
      .toBuffer();
    await new Promise((resolve, reject) => {
      process.stdout.write(pixels, (error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
}

render().catch((error) => {
  process.stderr.write(`${error.stack}\n`);
  process.exitCode = 1;
  process.stdin.destroy();
});
