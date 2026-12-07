// "Multica PDCA": installs next to the official app, in its own folder, and
// never updates itself. Build: node fork/build-desktop.mjs
// Not `extends`: that merges lists, and would keep the multica:// handler.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const desktop = createRequire(import.meta.url);
const builder = createRequire(desktop.resolve("electron-builder/package.json"));
const { load } = createRequire(builder.resolve("app-builder-lib/package.json"))("js-yaml");

const base = load(readFileSync(new URL("../electron-builder.yml", import.meta.url), "utf8"));
const NAME = "Multica PDCA";

export default {
  ...base,
  appId: "app.multica-pdca.desktop",
  productName: NAME,
  extraMetadata: { name: "multica-pdca", productName: NAME, desktopName: "multica-pdca.desktop" },
  directories: { ...base.directories, output: "dist/fork" },
  files: [...base.files, "!electron.vite.fork.config.*"],
  protocols: undefined,
  linux: {
    ...base.linux,
    executableName: "multica-pdca",
    desktop: { entry: { Name: NAME, Comment: "Multica com a página PDCA", StartupWMClass: NAME } },
    target: ["deb"],
    artifactName: "multica-pdca-${version}-linux-${arch}.${ext}",
  },
  publish: null,
};
