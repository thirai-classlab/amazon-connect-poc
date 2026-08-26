/**
 * LINE Lambda パッケージング(zip レイアウト)と Terraform 設定の整合テスト(node:test)
 *
 * 実行: node --test aws/lambda/line-packaging.test.mjs
 *
 * line-webhook / line-relay は共通モジュール aws/lambda/line-shared/ に依存する。
 * 関数ディレクトリ単体を zip すると実行時 import "../line-shared/*.mjs" が /var/task の外を
 * 指し ERR_MODULE_NOT_FOUND になる。対策として zip ルートは lambda/ のディレクトリ構造
 * (<function>/ + line-shared/)を保ち、handler を "<function>/index.handler" にする。
 * 本テストはそのレイアウトを再現して import 解決と Terraform 設定の整合を検証する。
 */
import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const LAMBDA_ROOT = dirname(fileURLToPath(import.meta.url));
const LINE_TF_PATH = resolve(LAMBDA_ROOT, "../terraform/line.tf");
const FUNCTION_DIRS = ["line-webhook", "line-relay"];
const SHARED_DIR = "line-shared";

const RELATIVE_IMPORT_PATTERN = /(?:from\s+|import\s+|import\(\s*)["'](\.\.?\/[^"']+)["']/g;

/** Terraform と同じ規則(<dir>/*.mjs から *.test.mjs を除外 + line-shared/*.mjs)で zip 対象を列挙する */
function packageFiles(functionDir) {
  const entries = {};
  for (const dir of [functionDir, SHARED_DIR]) {
    for (const name of readdirSync(join(LAMBDA_ROOT, dir))) {
      if (name.endsWith(".mjs") && !name.endsWith(".test.mjs")) {
        entries[`${dir}/${name}`] = join(LAMBDA_ROOT, dir, name);
      }
    }
  }
  return entries;
}

const layoutRoots = [];

function buildLayout(functionDir) {
  const root = mkdtempSync(join(tmpdir(), `lambda-zip-${functionDir}-`));
  layoutRoots.push(root);
  for (const [relativePath, sourcePath] of Object.entries(packageFiles(functionDir))) {
    const destination = join(root, relativePath);
    mkdirSync(dirname(destination), { recursive: true });
    cpSync(sourcePath, destination);
  }
  return root;
}

function assertRelativeImportsResolve(layoutRoot) {
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const fullPath = join(dir, entry.name);
      return entry.isDirectory() ? walk(fullPath) : [fullPath];
    });
  for (const filePath of walk(layoutRoot).filter((p) => p.endsWith(".mjs"))) {
    const source = readFileSync(filePath, "utf8");
    for (const match of source.matchAll(RELATIVE_IMPORT_PATTERN)) {
      const resolved = resolve(dirname(filePath), match[1]);
      assert.ok(existsSync(resolved), `${filePath} の import "${match[1]}" が zip レイアウト内で解決できない(${resolved})`);
      assert.ok(resolved.startsWith(layoutRoot), `${filePath} の import "${match[1]}" が zip レイアウトの外を指す(${resolved})`);
    }
  }
}

function extractTfBlock(tfSource, header) {
  const start = tfSource.indexOf(header);
  assert.ok(start !== -1, `line.tf に ${header} が存在する`);
  const rest = tfSource.slice(start + header.length);
  const nextTopLevel = rest.search(/\n(?:resource|data|locals)\s/);
  return nextTopLevel === -1 ? rest : rest.slice(0, nextTopLevel);
}

after(() => {
  for (const root of layoutRoots) rmSync(root, { recursive: true, force: true });
});

describe("zip レイアウト: line-shared/ 同梱と import 解決", () => {
  for (const functionDir of FUNCTION_DIRS) {
    test(`${functionDir}: レイアウトに line-shared/ が含まれ index.mjs を持つ`, () => {
      const files = Object.keys(packageFiles(functionDir));
      assert.ok(files.some((f) => f.startsWith("line-shared/")), `files=${files.join(", ")}`);
      assert.ok(files.includes(`${functionDir}/index.mjs`));
      assert.ok(!files.some((f) => f.endsWith(".test.mjs")), "テストファイルは同梱しない");
    });

    test(`${functionDir}: 相対 import がすべて zip レイアウト内で解決できる`, () => {
      assertRelativeImportsResolve(buildLayout(functionDir));
    });

    test(`${functionDir}: zip レイアウトのエントリポイントを実際に import できる`, async () => {
      const layoutRoot = buildLayout(functionDir);
      const entryUrl = pathToFileURL(join(layoutRoot, `${functionDir}/index.mjs`)).href;
      const module_ = await import(entryUrl);
      assert.equal(typeof module_.handler, "function");
    });
  }
});

describe("aws/terraform/line.tf: パッケージングとの整合", () => {
  const tfSource = readFileSync(LINE_TF_PATH, "utf8");

  test("archive はディレクトリ単体 zip(source_dir)を使わない", () => {
    assert.ok(!tfSource.includes("source_dir"), "source_dir 単体 zip は line-shared/ を含められない");
  });

  test("両 Lambda の zip マニフェストが line-shared/ を含み *.test.mjs を除外する", () => {
    assert.match(tfSource, /fileset\("\$\{local\.lambda_source_root\}\/line-shared"/);
    assert.match(tfSource, /endswith\(f, "\.test\.mjs"\)/);
  });

  test("handler は zip レイアウトどおり <function>/index.handler を指す", () => {
    const webhook = extractTfBlock(tfSource, 'resource "aws_lambda_function" "line_webhook"');
    const relay = extractTfBlock(tfSource, 'resource "aws_lambda_function" "line_relay"');
    assert.match(webhook, /handler\s*=\s*"line-webhook\/index\.handler"/);
    assert.match(relay, /handler\s*=\s*"line-relay\/index\.handler"/);
  });
});
