import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import webpack from "webpack";
import CopyWebpackPlugin from "copy-webpack-plugin";
import HtmlWebpackPlugin from "html-webpack-plugin";
import TerserPlugin from "terser-webpack-plugin";
import { CleanWebpackPlugin } from "clean-webpack-plugin";
import ReactRefreshWebpackPlugin from "@pmmmwh/react-refresh-webpack-plugin";
import Dotenv from "dotenv-webpack";
import ZipPlugin from "zip-webpack-plugin";
import LicensePlugin from "webpack-license-plugin";
import ReactRefreshTypeScript from "react-refresh-typescript";
import { defineReactCompilerLoaderOption, reactCompilerLoader } from "react-compiler-webpack";
import { prepareMemoryModelAssets } from "./build-tools/memory-model-assets.ts";
import { prepareUnkernelAssets } from "./build-tools/unkernel-assets.ts";

const EXTENSION_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(EXTENSION_DIR, "..");
const SRC_DIR = path.join(EXTENSION_DIR, "src");
const PANEL_DIR = path.join(SRC_DIR, "panel");
const COMPUTER_PAGES = ["vm-host", "console", "commands", "display", "preview"];
const ONNX_DIST = path.dirname(fileURLToPath(import.meta.resolve("onnxruntime-web")));
const ONNX_WASM_FILES = [
  "ort-wasm-simd-threaded.asyncify.mjs",
  "ort-wasm-simd-threaded.asyncify.wasm",
];

const MANIFEST = JSON.parse(
  fs.readFileSync(path.join(EXTENSION_DIR, "public", "manifest.json"), "utf8")
);

const PUBLIC_PATH = "/";

const alias = {
  "@": path.resolve(EXTENSION_DIR, "src"),
};

const fileExtensions = ["jpg", "jpeg", "png", "gif", "eot", "otf", "svg", "ttf", "woff", "woff2"];

const isDevelopment = process.env.NODE_ENV !== "production";

const tsLoader = {
  loader: "ts-loader",
  options: {
    getCustomTransformers: () => ({
      before: [isDevelopment && ReactRefreshTypeScript()].filter(Boolean),
    }),
    transpileOnly: true,
  },
};

const config: webpack.Configuration = {
  mode: process.env.NODE_ENV === "production" ? "production" : "development",

  entry: {
    background: path.join(EXTENSION_DIR, "src", "lib", "background.ts"),
    content: path.join(EXTENSION_DIR, "src", "lib", "content.ts"),
    settings: path.join(EXTENSION_DIR, "src", "settings", "index.tsx"),
    setup: path.join(EXTENSION_DIR, "src", "setup", "index.tsx"),
    release: path.join(EXTENSION_DIR, "src", "release", "index.tsx"),
    main: path.join(PANEL_DIR, "index.tsx"),
    ...Object.fromEntries(
      COMPUTER_PAGES.map((page) => [
        page,
        path.join(SRC_DIR, `computer-${page}`, page === "vm-host" ? "index.ts" : "index.tsx"),
      ])
    ),
  },

  output: {
    filename: "[name].bundle.js",
    path: path.resolve(ROOT_DIR, "build"),
    clean: true,
    publicPath: PUBLIC_PATH,
  },

  module: {
    rules: [
      {
        // Drop the unused provider factory call and its embedding-only MediaPipe import.
        test: /[\\/]@browser-ai[\\/]core[\\/]dist[\\/]index\.mjs$/,
        parser: { pureFunctions: ["createBrowserAI"] },
        resolve: { alias: { "@mediapipe/tasks-text$": false } },
      },
      {
        test: /\.css$/i,
        oneOf: [
          { resourceQuery: /\braw\b/, type: "asset/source" },
          { use: ["style-loader", "css-loader", "@tailwindcss/webpack"] },
        ],
      },
      {
        test: /\.woff2?$/,
        include: /[\\/]node_modules[\\/]@fontsource[\\/]/,
        oneOf: [
          { resourceQuery: /\bbytes\b/, type: "asset/bytes" },
          { type: "asset/resource", generator: { filename: "fonts/[name][ext]" } },
        ],
      },
      {
        test: new RegExp(`\\.(${fileExtensions.join("|")})$`, "i"),
        exclude: /node_modules/,
        oneOf: [
          { test: /\.svg$/i, resourceQuery: /\braw\b/, type: "asset/source" },
          { type: "asset/resource", generator: { filename: "[path][name][ext]" } },
        ],
      },
      {
        test: /\.html$/,
        loader: "html-loader",
        exclude: /node_modules/,
      },
      {
        test: /\.tsx$/,
        exclude: /node_modules/,
        use: [
          tsLoader,
          {
            loader: reactCompilerLoader,
            options: defineReactCompilerLoaderOption({}),
          },
        ],
      },
      {
        test: /\.ts$/,
        exclude: /node_modules/,
        use: [tsLoader],
      },
      {
        test: /\.(js|jsx)$/,
        exclude: /node_modules/,
        use: [
          {
            loader: "source-map-loader",
          },
          {
            loader: "babel-loader",
            options: {
              presets: [["@babel/preset-env"], ["@babel/preset-react"]],
              plugins: [
                "babel-plugin-react-compiler",
                !isDevelopment && ["@babel/plugin-transform-react-jsx", { runtime: "automatic" }],
                isDevelopment && [
                  "@babel/plugin-transform-react-jsx-development",
                  { runtime: "automatic" },
                ],
                isDevelopment && ["react-refresh/babel"],
              ].filter(Boolean),
            },
          },
        ],
      },
    ],
  },
  resolve: {
    alias: alias,
    extensions: fileExtensions
      .map((extension) => "." + extension)
      .concat([".js", ".jsx", ".ts", ".tsx", ".css"]),
  },
  plugins: [
    isDevelopment && new ReactRefreshWebpackPlugin(),
    new CleanWebpackPlugin({ verbose: false }),
    new webpack.ProgressPlugin(),
    new webpack.EnvironmentPlugin(["NODE_ENV"]),
    new Dotenv({
      prefix: "import.meta.env.",
      systemvars: true,
    }),
    new ZipPlugin({
      filename: `${MANIFEST.name}-${MANIFEST.version}.zip`,
      path: path.join(ROOT_DIR, ".output"),
    }) as any,
    new LicensePlugin({
      outputFilename: "licenses.json",
    }),
    ...COMPUTER_PAGES.map(
      (page) =>
        new HtmlWebpackPlugin({
          template: path.join(SRC_DIR, `computer-${page}`, `${page}.html`),
          filename: `${page}.html`,
          chunks: [page],
          cache: false,
        })
    ),
    new HtmlWebpackPlugin({
      template: path.join(PANEL_DIR, "panel.html"),
      filename: "panel.html",
      chunks: ["main"],
      cache: false,
    }),
    new HtmlWebpackPlugin({
      template: path.join(EXTENSION_DIR, "src", "settings", "settings.html"),
      filename: "settings.html",
      chunks: ["settings"],
      cache: false,
    }),
    new HtmlWebpackPlugin({
      template: path.join(EXTENSION_DIR, "src", "setup", "setup.html"),
      filename: "setup.html",
      chunks: ["setup"],
      cache: false,
    }),
    new HtmlWebpackPlugin({
      template: path.join(EXTENSION_DIR, "src", "release", "release.html"),
      filename: "release.html",
      chunks: ["release"],
      cache: false,
    }),
  ].filter(Boolean),
  infrastructureLogging: {
    level: "info",
  },
  performance: {
    hints: isDevelopment && false,
  },
};

if (process.env.NODE_ENV === "development") {
  config.devtool = "source-map";
} else {
  config.optimization = {
    minimize: true,
    minimizer: [
      new TerserPlugin({
        extractComments: false,
      }),
    ],
    splitChunks: {
      chunks: "async",
      minSize: 20000,
      minRemainingSize: 0,
      minChunks: 1,
      maxAsyncRequests: 30,
      maxInitialRequests: 30,
      enforceSizeThreshold: 50000,
      cacheGroups: {
        core: {
          test: /[\\/]node_modules[\\/](@babel|@ungap|property-information|trough|css-loader|style-to|react[/])/,
          name: "core",
          chunks: "all",
        },
        default: {
          minChunks: 2,
          priority: -20,
          reuseExistingChunk: true,
        },
      },
    },
  };
}

export default async function configure(): Promise<webpack.Configuration> {
  const [memoryModelAssets, unkernelAssets] = await Promise.all([
    prepareMemoryModelAssets(),
    prepareUnkernelAssets(),
  ]);

  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      new CopyWebpackPlugin({
        patterns: [
          {
            from: path.resolve(EXTENSION_DIR, "public"),
            force: true,
            globOptions: { ignore: ["**/.DS_Store"] },
          },
          { from: path.resolve(ROOT_DIR, "LICENSE"), to: "LICENSE", toType: "file" },
          ...ONNX_WASM_FILES.map((file) => ({
            from: path.join(ONNX_DIST, file),
            to: `ort/${file}`,
          })),
          ...[...memoryModelAssets, ...unkernelAssets].map((asset) => ({
            ...asset,
            toType: "file" as const,
          })),
        ],
      }),
    ],
  };
}
