const fs = require("node:fs");
const path = require("node:path");

const required = [
  "src/main/main.js",
  "src/main/preload.js",
  "src/main/storage.js",
  "src/main/local-ai.js",
  "src/renderer/index.html",
  "src/renderer/renderer.js",
  "src/renderer/styles.css"
];

let failed = false;

for (const file of required) {
  const fullPath = path.join(process.cwd(), file);
  if (!fs.existsSync(fullPath)) {
    console.error(`Missing ${file}`);
    failed = true;
  }
}

for (const file of required.filter((item) => item.endsWith(".js"))) {
  try {
    new Function(fs.readFileSync(path.join(process.cwd(), file), "utf8"));
  } catch (error) {
    console.error(`Syntax check failed for ${file}`);
    console.error(error.message);
    failed = true;
  }
}

if (failed) {
  process.exit(1);
}

console.log("Interview Assistant project checks passed.");
