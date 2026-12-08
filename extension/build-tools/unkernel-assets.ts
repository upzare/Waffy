import { parseSync, traverse, types as t } from "@babel/core";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import assets from "../src/lib/computer/boot-assets.json";

const packageUrl = new URL(import.meta.resolve("unkernel/package.json"));
const dist = new URL("dist/", packageUrl);
const cache = new URL("../.cache/unkernel/", import.meta.url);

async function digest(file: URL) {
  const hash = new Bun.CryptoHasher("sha256");
  for await (const chunk of Bun.file(file).stream()) hash.update(chunk);
  return hash.digest("hex");
}

async function prepareDebianImage() {
  const { file, size, sha256 } = assets.debian;
  const directory = new URL(`images/${sha256}/`, cache);
  const image = new URL(file, directory);
  const path = Bun.fileURLToPath(image);
  const cached = await stat(image).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (cached?.size === size && (await digest(image)) === sha256) return path;

  const temporary = new URL(`${image.href}.${crypto.randomUUID()}`);
  const release = `https://github.com/pithings/unkernel/releases/download/v${assets.release}/${file}`;
  try {
    await mkdir(directory, { recursive: true });
    const response = await fetch(release, { signal: AbortSignal.timeout(180_000) });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const writer = Bun.file(temporary).writer();
    try {
      for await (const chunk of response.body) await writer.write(chunk);
    } finally {
      await writer.end();
    }
    if ((await stat(temporary)).size !== size || (await digest(temporary)) !== sha256) {
      throw new Error("Debian image verification failed.");
    }
    await rename(temporary, image);
    return path;
  } catch (error) {
    throw new Error(
      `Could not package ${file} from ${release}. Expected a verified image at ${path}.`,
      { cause: error }
    );
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function prepareUnkernelAssets(): Promise<{ from: string; to: string }[]> {
  const prefix = "linux/unkernel/";
  const sdkPackage: { version: string } = await Bun.file(packageUrl).json();
  if (
    sdkPackage.version !== assets.release ||
    (await digest(new URL("unkernel.wasm", dist))) !== assets.kernelSha256
  ) {
    throw new Error("The installed Unkernel SDK or kernel does not match the pinned boot assets.");
  }
  const scriptsDirectory = new URL(`${assets.release}/`, cache);
  await mkdir(scriptsDirectory, { recursive: true });
  const source = await Bun.file(new URL("web.mjs", dist)).text();
  const generated = new Map<string, string>();
  generated.set("web.mjs", packageSdk(source, generated));
  for (const file of [
    "worker-web.mjs",
    "worker-webcpu.mjs",
    "worker-webwasi.mjs",
    "audio-playback.mjs",
    "audio-capture.mjs",
  ]) {
    if (!generated.has(file)) throw new Error(`Missing local Unkernel module ${file}.`);
  }

  const scripts = Promise.all(
    Array.from(generated, async ([file, contents]) => {
      const from = Bun.fileURLToPath(new URL(file, scriptsDirectory));
      await Bun.write(from, contents);
      return { from, to: prefix + file };
    })
  );
  const [debianImage, scriptFiles] = await Promise.all([prepareDebianImage(), scripts]);
  return [
    { from: debianImage, to: `${prefix}${assets.release}/${assets.debian.file}` },
    ...scriptFiles,
    ...[
      "unkernel.wasm",
      "virgl.mjs",
      "virgl.wasm",
      "kwvk-naga.wasm",
      "_chunks/core.mjs",
      "_chunks/client.mjs",
      "_chunks/vk-host.mjs",
      "_chunks/vk-shader.mjs",
      "_chunks/rolldown-runtime.mjs",
    ].map((file) => ({ from: Bun.fileURLToPath(new URL(file, dist)), to: prefix + file })),
    ...["LICENSE", "LICENSE-MIT", "THIRD-PARTY.md"].map((file) => ({
      from: Bun.fileURLToPath(new URL(file, packageUrl)),
      to: prefix + file,
    })),
  ];
}

type Edit = { start: number; end: number; output: string };

function packageSdk(source: string, files: Map<string, string>) {
  const ast = parseSync(source, { sourceType: "module", babelrc: false, configFile: false });
  if (!ast) throw new Error("Could not parse the pinned Unkernel SDK.");
  const edits: Edit[] = [];
  const worklets = {
    AUDIO_WORKLET: "audio-playback.mjs",
    CAPTURE_WORKLET: "audio-capture.mjs",
  } as const;
  const absoluteUrl = (file: string) => `new URL(${JSON.stringify("./" + file)}, import.meta.url)`;

  function edit(node: t.Node, output: string) {
    if (node.start == null || node.end == null)
      throw new Error("Unkernel source positions are unavailable.");
    edits.push({ start: node.start, end: node.end, output });
  }

  traverse(ast, {
    CallExpression(path) {
      const { node } = path;
      const first = node.arguments[0];
      if (node.arguments.length === 1 && t.isStringLiteral(first)) {
        const worker = /^\/\*unkernel-worker:([a-z]+)\*\//.exec(first.value);
        if (worker) {
          const name = `worker-${worker[1]}.mjs`;
          const module = packageSdk(first.value, files);
          const previous = files.get(name);
          if (previous !== undefined && previous !== module)
            throw new Error(`Conflicting Unkernel module ${name}.`);
          files.set(name, module);
          edit(node, absoluteUrl(name));
        }
      }
      if (
        !t.isMemberExpression(node.callee) ||
        !t.isIdentifier(node.callee.object, { name: "URL" }) ||
        !t.isIdentifier(node.callee.property, { name: "createObjectURL" }) ||
        !t.isNewExpression(first) ||
        !t.isIdentifier(first.callee, { name: "Blob" })
      )
        return;
      const parts = first.arguments[0];
      const script = t.isArrayExpression(parts) ? parts.elements[0] : undefined;
      if (t.isIdentifier(script) && Object.hasOwn(worklets, script.name)) edit(node, script.name);
    },
    VariableDeclarator(path) {
      const { id, init } = path.node;
      if (!t.isIdentifier(id) || !Object.hasOwn(worklets, id.name) || !t.isTemplateLiteral(init))
        return;
      const file = worklets[id.name as keyof typeof worklets];
      const script = init.quasis
        .map((part, index) => {
          const expression = init.expressions[index];
          if (!expression) return part.value.cooked ?? part.value.raw;
          if (!t.isIdentifier(expression))
            throw new Error(`Unexpected expression in Unkernel ${file}.`);
          const binding = path.scope.getBinding(expression.name)?.path.node;
          if (!t.isVariableDeclarator(binding) || !t.isNumericLiteral(binding.init)) {
            throw new Error(`Unresolved Unkernel worklet constant ${expression.name}.`);
          }
          return (part.value.cooked ?? part.value.raw) + binding.init.value;
        })
        .join("");
      files.set(file, script);
      edit(init, absoluteUrl(file) + ".href");
    },
    FunctionDeclaration({ node }) {
      if (node.id?.name !== "mayStart" || node.body.start == null) return;
      const cursor = node.body.start + 1;
      // Only the extension's hidden host starts audio without a visible user gesture.
      edits.push({
        start: cursor,
        end: cursor,
        output:
          "if (location.protocol === 'chrome-extension:' && location.pathname === '/vm-host.html') return true;",
      });
    },
  });

  let cursor = source.length;
  let output = "";
  for (const change of edits.sort((a, b) => b.start - a.start)) {
    if (change.end > cursor) throw new Error("Overlapping Unkernel packaging edits.");
    output = change.output + source.slice(change.end, cursor) + output;
    cursor = change.start;
  }
  return source.slice(0, cursor) + output;
}
