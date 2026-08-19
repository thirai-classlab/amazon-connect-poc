/**
 * Lambda パッケージング(zip レイアウト)と Terraform 設定の整合テスト(node:test)
 *
 * 実行: node --test aws/lambda/packaging.test.mjs
 *
 * 背景: salesforce-auth.mjs の共通モジュール化(aws/lambda/shared/)により、
 * 各関数ディレクトリ単体を zip すると実行時 import "../shared/salesforce-auth.mjs" が
 * /var/task の外(/var/shared/)を指し ERR_MODULE_NOT_FOUND で INIT 失敗する。
 * 対策として zip ルートは lambda/ のディレクトリ構造(<function>/ + shared/)を保ち、
 * handler を "<function>/index.handler" にする。本テストはそのレイアウトを再現して
 *   1. 相対 import がすべて zip 内で解決できること(静的スキャン + 実 import)
 *   2. aws/terraform/lambda.tf が同じレイアウト前提(handler / shared 同梱 / timeout)であること
 * を検証し、パッケージングのリグレッションを CI で検知する。
 */
import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const LAMBDA_ROOT = dirname(fileURLToPath(import.meta.url));
const LAMBDA_TF_PATH = resolve(LAMBDA_ROOT, "../terraform/lambda.tf");
const FUNCTION_DIRS = ["mcp-server", "faq-sync", "demo-data-api"];
const SHARED_DIR = "shared";

const RELATIVE_IMPORT_PATTERN =
  /(?:from\s+|import\s+|import\(\s*)["'](\.\.?\/[^"']+)["']/g;

/** Terraform と同じ規則(<dir>/*.mjs から *.test.mjs を除外 + shared/*.mjs)で zip 対象を列挙する */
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

/** zip 展開後(/var/task)相当のディレクトリレイアウトを一時ディレクトリに再現する */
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

/** レイアウト内の全 .mjs の相対 import がレイアウト内で解決できることを検証する */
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
      assert.ok(
        existsSync(resolved),
        `${filePath} の import "${match[1]}" が zip レイアウト内で解決できない(${resolved})`,
      );
      assert.ok(
        resolved.startsWith(layoutRoot),
        `${filePath} の import "${match[1]}" が zip レイアウトの外を指す(${resolved})`,
      );
    }
  }
}

/** lambda.tf から指定ヘッダのブロック(次のトップレベルブロックまで)を取り出す */
function extractTfBlock(tfSource, header) {
  const start = tfSource.indexOf(header);
  assert.ok(start !== -1, `lambda.tf に ${header} が存在する`);
  const rest = tfSource.slice(start + header.length);
  const nextTopLevel = rest.search(/\n(?:resource|data|locals)\s/);
  return nextTopLevel === -1 ? rest : rest.slice(0, nextTopLevel);
}

after(() => {
  for (const root of layoutRoots) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("zip レイアウト: shared/ 同梱と import 解決", () => {
  for (const functionDir of FUNCTION_DIRS) {
    test(`${functionDir}: レイアウトに shared/salesforce-auth.mjs が含まれる`, () => {
      const files = Object.keys(packageFiles(functionDir));
      assert.ok(files.includes("shared/salesforce-auth.mjs"), `files=${files.join(", ")}`);
      assert.ok(files.includes(`${functionDir}/index.mjs`));
      assert.ok(!files.some((f) => f.endsWith(".test.mjs")), "テストファイルは同梱しない");
    });

    test(`${functionDir}: 相対 import がすべて zip レイアウト内で解決できる`, () => {
      assertRelativeImportsResolve(buildLayout(functionDir));
    });
  }

  test("mcp-server: zip レイアウトのエントリポイントを実際に import できる(ERR_MODULE_NOT_FOUND しない)", async () => {
    const layoutRoot = buildLayout("mcp-server");
    const entryUrl = pathToFileURL(join(layoutRoot, "mcp-server/index.mjs")).href;
    const module_ = await import(entryUrl);
    assert.equal(typeof module_.handler, "function");
  });
});

describe("aws/terraform/lambda.tf: パッケージングとの整合", () => {
  const tfSource = readFileSync(LAMBDA_TF_PATH, "utf8");

  test("archive はディレクトリ単体 zip(source_dir)を使わない", () => {
    assert.ok(!tfSource.includes("source_dir"), "source_dir 単体 zip は shared/ を含められない");
  });

  test("両 Lambda の zip マニフェストが shared/ を含み *.test.mjs を除外する", () => {
    assert.match(tfSource, /fileset\("\$\{local\.lambda_source_root\}\/shared"/);
    assert.match(tfSource, /endswith\(f, "\.test\.mjs"\)/);
  });

  test("handler は zip レイアウトどおり <function>/index.handler を指す", () => {
    const mcpServer = extractTfBlock(tfSource, 'resource "aws_lambda_function" "mcp_server"');
    const faqSync = extractTfBlock(tfSource, 'resource "aws_lambda_function" "faq_sync"');
    assert.match(mcpServer, /handler\s*=\s*"mcp-server\/index\.handler"/);
    assert.match(faqSync, /handler\s*=\s*"faq-sync\/index\.handler"/);
  });

  test("mcp_server の timeout は 25 秒(承認済み起案 rev.4 承認事項 4)", () => {
    const mcpServer = extractTfBlock(tfSource, 'resource "aws_lambda_function" "mcp_server"');
    assert.match(mcpServer, /timeout\s*=\s*25\b/);
  });

  test("mcp_server の description がヘルスチェックスタブのままになっていない", () => {
    const mcpServer = extractTfBlock(tfSource, 'resource "aws_lambda_function" "mcp_server"');
    assert.ok(!/health-check stub/.test(mcpServer), "description が実態(MCP ツール実装)と一致すること");
  });
});
