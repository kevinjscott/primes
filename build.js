import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { join } from "path";

const ROOT = import.meta.dir;
const DIST = join(ROOT, "dist");

rmSync(DIST, { recursive: true, force: true });
mkdirSync(join(DIST, "vendor/three/build"), { recursive: true });
mkdirSync(join(DIST, "vendor/three/examples/jsm/controls"), { recursive: true });

// Copy only the 3 Three.js ESM files used by the app
cpSync(
  join(ROOT, "node_modules/three/build/three.module.js"),
  join(DIST, "vendor/three/build/three.module.js")
);
cpSync(
  join(ROOT, "node_modules/three/build/three.core.js"),
  join(DIST, "vendor/three/build/three.core.js")
);
cpSync(
  join(ROOT, "node_modules/three/examples/jsm/controls/OrbitControls.js"),
  join(DIST, "vendor/three/examples/jsm/controls/OrbitControls.js")
);

// Copy app assets & source
cpSync(join(ROOT, "styles.css"), join(DIST, "styles.css"));
cpSync(join(ROOT, "src"), join(DIST, "src"), { recursive: true });

// Rewrite importmap in index.html to point to ./vendor/three/...
const html = readFileSync(join(ROOT, "index.html"), "utf8").replaceAll(
  "./node_modules/three/",
  "./vendor/three/"
);
writeFileSync(join(DIST, "index.html"), html, "utf8");

console.log("Built static bundle into dist/");
