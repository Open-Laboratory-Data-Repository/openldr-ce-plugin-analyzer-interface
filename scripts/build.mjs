import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  realpathSync,
  mkdirSync,
  copyFileSync,
} from "node:fs";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const studio = resolve(root, "../openldr_ce/apps/studio");
const dependencies = createRequire(join(studio, "package.json"));
const tailwind = createRequire(
  realpathSync(join(studio, "node_modules/@tailwindcss/vite/package.json")),
);
const { compile } = tailwind("@tailwindcss/node");
const { Scanner } = tailwind("@tailwindcss/oxide");
const { build } = createRequire(dependencies.resolve("vite"))("esbuild");
const read = (file) => readFileSync(join(root, file), "utf8");
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
execFileSync(
  "cargo",
  ["build", "--lib", "--locked", "--release", "--target", "wasm32-wasip1"],
  { cwd: root, stdio: "inherit" },
);
const out = join(root, "dist");
mkdirSync(out, { recursive: true });
const wasm = join(out, "plugin.wasm");
copyFileSync(join(root, "target/wasm32-wasip1/release/analyzer_interface.wasm"), wasm);
const components = join(studio, "src/components/ui");
const paths = [
  join(root, "ui"),
  components,
  join(studio, "src/components/data-table"),
];
const scanner = new Scanner({
  sources: paths.map((base) => ({
    base,
    pattern: "**/*.{tsx,jsx}",
    negated: false,
  })),
});
const compiler = await compile(read("ui/style.css"), {
  base: studio,
  onDependency() {},
});
const css = compiler.build(scanner.scan());
const js = await build({
  entryPoints: [join(root, "ui/main.jsx")],
  bundle: true,
  minify: true,
  loader: { ".hl7": "text", ".txt": "text" },
  jsx: "automatic",
  format: "iife",
  target: "es2020",
  write: false,
  alias: { "@": join(studio, "src") },
  nodePaths: [join(studio, "node_modules")],
  define: { "process.env.NODE_ENV": '"production"' },
});
const html =
  "<style>" +
  css +
  '</style><div id="analyzer"></div><script>' +
  js.outputFiles[0].text.replace(/<\/script/gi, "<\\/script") +
  "</script>";
writeFileSync(join(out, "ui.html"), html);
const manifest = JSON.parse(read("manifest.template.json"));
manifest.version = read("Cargo.toml").match(/^version\s*=\s*"([^"]+)"/m)[1];
const { PUBLISHER_ID: id, PUBLISHER_NAME: name } = process.env;
if (Boolean(id) !== Boolean(name))
  throw Error("Set both publisher variables together");
if (id) manifest.publisher = { id, name, keyFingerprint: "0".repeat(64) };
manifest.payload.ui.sha256 = digest(html);
manifest.payload.wasmSha256 = digest(readFileSync(wasm));
writeFileSync(
  join(out, "manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);

await build({
  entryPoints: ["receiver", "simulator"].map(name => join(root, "transport", name + ".mjs")),
  platform: "node", format: "esm", target: "node24", bundle: true,
  outdir: join(root, "companion"), outExtension: { ".js": ".mjs" },
});
console.log("Built " + manifest.id + " " + manifest.version);
