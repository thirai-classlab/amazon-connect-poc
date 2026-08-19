/**
 * tools.mjs の単体テスト(node:test)
 *
 * 実行: node --test aws/lambda/mcp-server/tools.test.mjs
 *
 * - extractToolName: AgentCore Gateway の "target___tool" 形式からのツール名抽出
 * - tool-schema.json: ToolDefinition とディスパッチ表の整合
 * - dispatchTool: 引数検証(純関数)・Apex REST 呼び出しペイロード・エラーマッピング
 * Salesforce 呼び出しは callBotApi をモックして検証する。
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  extractToolName,
  extractSessionHints,
  dispatchTool,
  TOOL_NAMES,
  ToolInputError,
  E164_PATTERN,
  CREATE_CASE_FETCH_TIMEOUT_MS,
  READ_FETCH_TIMEOUT_MS,
} from "./tools.mjs";

const toolSchema = JSON.parse(
  readFileSync(new URL("./tool-schema.json", import.meta.url), "utf8"),
);

const APEX_CLASSES_DIR = new URL(
  "../../../salesforce/force-app/main/default/classes/",
  import.meta.url,
);

/** AgentCore Gateway(bedrock-agentcore-control)の SchemaDefinition が受け付けるフィールド */
const GATEWAY_SCHEMA_KEYWORDS = ["type", "properties", "required", "items", "description"];

/** Apex BotCaseService の CHANNEL_ALIASES が受け付ける英語キー(スキーマ description と同期) */
const CHANNEL_VALUES = ["voice", "phone", "chat", "sms", "other"];

function findToolDef(name) {
  const def = toolSchema.find((d) => d.name === name);
  assert.ok(def, `tool-schema.json に ${name} が存在する`);
  return def;
}

const SUCCESS_RESULT = {
  status: 200,
  envelope: { success: true, data: { found: true }, error: null },
};

function createCallBotApiMock(result = SUCCESS_RESULT) {
  const calls = [];
  const fn = async (action, payload, options) => {
    // options 未指定の呼び出しは従来形 { action, payload } のまま記録する(既存 deepEqual を保つ)
    calls.push(options === undefined ? { action, payload } : { action, payload, options });
    return result;
  };
  return { fn, calls };
}

function contextWithToolName(toolName) {
  return { clientContext: { custom: { bedrockAgentCoreToolName: toolName } } };
}

describe("extractToolName", () => {
  test("target___tool 形式から ___ 以降のツール名を取り出す", () => {
    // Arrange
    const context = contextWithToolName("connect-poc-tools___identify");

    // Act
    const name = extractToolName(context);

    // Assert
    assert.equal(name, "identify");
  });

  test("ハイフンを含むツール名も正しく取り出す", () => {
    const name = extractToolName(contextWithToolName("connect-poc-tools___unit-availability"));
    assert.equal(name, "unit-availability");
  });

  test("___ が複数ある場合は最後の ___ 以降を採用する", () => {
    const name = extractToolName(contextWithToolName("a___b___create-case"));
    assert.equal(name, "create-case");
  });

  test("区切りが無い場合は文字列全体をツール名として返す", () => {
    const name = extractToolName(contextWithToolName("identify"));
    assert.equal(name, "identify");
  });

  test("clientContext が無い場合は ToolInputError を投げる", () => {
    assert.throws(() => extractToolName({}), ToolInputError);
    assert.throws(() => extractToolName(undefined), ToolInputError);
    assert.throws(() => extractToolName({ clientContext: { custom: {} } }), ToolInputError);
  });
});

describe("tool-schema.json とディスパッチ表の整合", () => {
  test("スキーマのツール名とディスパッチ表のツール名が完全一致する(11 ツール)", () => {
    const schemaNames = toolSchema.map((def) => def.name).sort();
    const dispatchNames = [...TOOL_NAMES].sort();
    assert.equal(schemaNames.length, 11);
    assert.deepEqual(schemaNames, dispatchNames);
  });

  test("各 ToolDefinition は name / description / inputSchema(object)を持つ", () => {
    for (const def of toolSchema) {
      assert.equal(typeof def.name, "string", `${def.name}: name`);
      assert.equal(typeof def.description, "string", `${def.name}: description`);
      assert.ok(def.description.length >= 20, `${def.name}: description は AI agent 向けに十分な説明を持つ`);
      assert.equal(def.inputSchema?.type, "object", `${def.name}: inputSchema.type`);
      assert.equal(typeof def.inputSchema.properties, "object", `${def.name}: properties`);
      const propertyKeys = Object.keys(def.inputSchema.properties);
      for (const requiredKey of def.inputSchema.required ?? []) {
        assert.ok(propertyKeys.includes(requiredKey), `${def.name}: required ${requiredKey} が properties に存在`);
      }
    }
  });

  test("各ツールの required がサービス仕様と一致する", () => {
    const requiredByName = Object.fromEntries(
      toolSchema.map((def) => [def.name, [...(def.inputSchema.required ?? [])].sort()]),
    );
    assert.deepEqual(requiredByName["identify"], ["phoneE164"]);
    assert.deepEqual(requiredByName["unit-availability"], ["propertyName"]);
    // connectContactId は Lambda 側でセッション解決するため必須から外す(LLM 入力はヒント扱い)
    assert.deepEqual(requiredByName["create-case"], ["recordType", "subject"]);
    assert.deepEqual(requiredByName["send-doc"], []);
    assert.deepEqual(requiredByName["sms-otp"], ["phoneE164"]);
    assert.deepEqual(requiredByName["faq-search"], ["query"]);
    // rent-status は identify で特定済みの顧客専用(contactId 必須 — 設計 §3-2 個人情報保護)
    assert.deepEqual(requiredByName["rent-status"], ["contactId"]);
    // property-rule は propertyId / contactId のどちらか(相関必須は Lambda ビルダーで検証)
    assert.deepEqual(requiredByName["property-rule"], []);
    // viewing-slots は unitId / propertyId / propertyName のいずれか(相関必須は Lambda ビルダーで検証)
    assert.deepEqual(requiredByName["viewing-slots"], []);
    // create-viewing の connectContactId はセッション解決するため必須から外す(create-case と同方式)
    assert.deepEqual(requiredByName["create-viewing"], ["startAt", "unitId"]);
  });
});

describe("tool-schema.json: rent-status(Phase 1.5・特定済み顧客専用)", () => {
  test("description は『特定済みの顧客のみ・contactId は identify の結果を使う』を明記する", () => {
    const def = toolSchema.find((d) => d.name === "rent-status");
    assert.ok(def, "rent-status がスキーマに存在する");
    assert.match(def.description, /特定済み/);
    assert.match(def.description, /identify/);
    assert.match(def.description, /照会のみ|変更.*できない/);
  });

  test("billingMonth の description は YYYY-MM 形式を明記する", () => {
    const def = toolSchema.find((d) => d.name === "rent-status");
    assert.match(def.inputSchema.properties.billingMonth.description, /YYYY-MM/);
  });
});

describe("tool-schema.json: property-rule(Phase 1.5)", () => {
  test("description は propertyId / contactId の指定方法とルール種別を含む", () => {
    const def = toolSchema.find((d) => d.name === "property-rule");
    assert.ok(def, "property-rule がスキーマに存在する");
    assert.match(def.description, /propertyId/);
    assert.match(def.description, /contactId/);
    assert.match(def.description, /ゴミ出し/);
  });
});

describe("tool-schema.json: faq-search(FAQ 検索の根本対策)", () => {
  test("description は FAQ 検索・結果のみに基づく回答・空なら Escalate を明記する", () => {
    const description = findToolDef("faq-search").description;
    assert.match(description, /FAQ/);
    assert.match(description, /のみに基づき/);
    assert.match(description, /Escalate/);
  });

  test("query の description がある", () => {
    const query = findToolDef("faq-search").inputSchema.properties.query;
    assert.equal(query.type, "string");
    assert.ok(query.description.length >= 10);
  });
});

describe("tool-schema.json: create-case connectContactId のヒント格下げ", () => {
  test("description は『セッション ID をそのまま渡す・不明なら省略可』を明記する", () => {
    const description = findToolDef("create-case").inputSchema.properties.connectContactId.description;
    assert.match(description, /そのまま渡す/);
    assert.match(description, /省略可/);
  });
});

describe("tool-schema.json: AgentCore Gateway SchemaDefinition 互換", () => {
  /** Gateway の CreateGatewayTarget inlinePayload が受け付けないキーワードを再帰的に検知する */
  function assertOnlyGatewayKeywords(schema, contextPath) {
    for (const key of Object.keys(schema)) {
      assert.ok(
        GATEWAY_SCHEMA_KEYWORDS.includes(key),
        `${contextPath}: SchemaDefinition 非対応のキーワード "${key}"(許可: ${GATEWAY_SCHEMA_KEYWORDS.join(" / ")})`,
      );
    }
    for (const [name, child] of Object.entries(schema.properties ?? {})) {
      assertOnlyGatewayKeywords(child, `${contextPath}.properties.${name}`);
    }
    if (schema.items) {
      assertOnlyGatewayKeywords(schema.items, `${contextPath}.items`);
    }
  }

  test("全 inputSchema が type / properties / required / items / description のみを使う", () => {
    for (const def of toolSchema) {
      assertOnlyGatewayKeywords(def.inputSchema, `${def.name}.inputSchema`);
    }
  });

  test("phoneE164 の description は Lambda 実装の E164_PATTERN と同じパターン文字列を含む", () => {
    for (const name of ["identify", "sms-otp"]) {
      const description = findToolDef(name).inputSchema.properties.phoneE164.description;
      assert.ok(
        description.includes(E164_PATTERN.source),
        `${name}.phoneE164 の description にパターン ${E164_PATTERN.source} を明記(pattern キーワードの代替)`,
      );
    }
  });

  test("channel の description は Apex CHANNEL_ALIASES の英語キーをすべて列挙する", () => {
    const description = findToolDef("create-case").inputSchema.properties.channel.description;
    const apexSource = readFileSync(new URL("BotCaseService.cls", APEX_CLASSES_DIR), "utf8");
    for (const value of CHANNEL_VALUES) {
      assert.ok(description.includes(value), `channel description に "${value}" を列挙(enum キーワードの代替)`);
      assert.ok(apexSource.includes(`'${value}'`), `Apex CHANNEL_ALIASES に "${value}" が存在`);
    }
  });
});

describe("tool-schema.json: create-case 受付番号ハルシネーション対策", () => {
  test("description に『応答の receiptNumber のみを伝える・受領前に番号を口にしない』を明記する", () => {
    const description = findToolDef("create-case").description;
    assert.ok(
      description.includes("receiptNumber の値のみ"),
      "顧客に伝える受付番号はツール応答の receiptNumber のみと明記する",
    );
    assert.ok(
      description.includes("受け取る前に受付番号を口にしてはならない"),
      "ツール応答の受領前に番号を発話・生成しない旨を明記する",
    );
    assert.ok(
      description.includes("duplicate"),
      "二重起票時は既存 Case が duplicate=true で返る挙動を明記する",
    );
  });
});

describe("tool-schema.json: viewing-slots(内見空き枠照会)", () => {
  test("description は空き枠・30 分粒度・営業時間・応答値のみ案内を明記する", () => {
    const description = findToolDef("viewing-slots").description;
    assert.match(description, /空き枠/);
    assert.match(description, /30 分/);
    assert.match(description, /10:00/);
    assert.ok(
      description.includes("times にある時刻だけを案内"),
      "空き枠はツール応答の times の値のみ案内(埋まっている時間の発話禁止)を明記する",
    );
  });

  test("date の description は YYYY-MM-DD 形式を明記する", () => {
    const def = findToolDef("viewing-slots");
    assert.match(def.inputSchema.properties.date.description, /YYYY-MM-DD/);
  });
});

describe("tool-schema.json: create-viewing(内見仮予約・予約番号ハルシネーション対策)", () => {
  test("description は仮予約・reservationNumber のみ・conflict/duplicate 挙動を明記する", () => {
    const description = findToolDef("create-viewing").description;
    assert.match(description, /仮予約/);
    assert.ok(
      description.includes("reservationNumber の値のみ"),
      "顧客に伝える予約番号はツール応答の reservationNumber のみと明記する",
    );
    assert.ok(
      description.includes("受け取る前に予約番号を口にしてはならない"),
      "ツール応答の受領前に番号を発話・生成しない旨を明記する",
    );
    assert.ok(description.includes("conflict"), "衝突時は conflict=true + 代替枠の挙動を明記する");
    assert.ok(description.includes("duplicate"), "再送時は duplicate=true の挙動を明記する");
  });

  test("connectContactId の description は『そのまま渡す・省略可』を明記する(create-case と同方式)", () => {
    const description = findToolDef("create-viewing").inputSchema.properties.connectContactId.description;
    assert.match(description, /そのまま渡す/);
    assert.match(description, /省略可/);
  });

  test("channel の description は viewing 用チャネル(voice / chat / phone / web / manual)を列挙する", () => {
    const description = findToolDef("create-viewing").inputSchema.properties.channel.description;
    for (const value of ["voice", "chat", "phone", "web", "manual"]) {
      assert.ok(description.includes(value), `channel description に "${value}" を列挙`);
    }
  });
});

describe("E.164 パターンの三重管理(schema / Lambda / Apex)ドリフト検知", () => {
  test("tools.mjs の E164_PATTERN が Apex BotIdentifyService の E164_PATTERN と一致する", () => {
    const apexSource = readFileSync(new URL("BotIdentifyService.cls", APEX_CLASSES_DIR), "utf8");
    const compiled = apexSource.match(/Pattern\.compile\('([^']+)'\)/);
    assert.ok(compiled, "BotIdentifyService.cls に Pattern.compile('...') が存在する");
    const apexPattern = compiled[1].replace(/\\\\/g, "\\");
    assert.equal(apexPattern, E164_PATTERN.source);
  });
});

describe("dispatchTool: identify", () => {
  test("phoneE164 を Apex REST /bot/identify に渡し data を返す", async () => {
    // Arrange
    const { fn, calls } = createCallBotApiMock();

    // Act
    const result = await dispatchTool("identify", { phoneE164: "+819012345678" }, { callBotApi: fn });

    // Assert(読み取り系は fetchTimeoutMs=READ_FETCH_TIMEOUT_MS 付きで呼ぶ)
    assert.deepEqual(calls, [
      {
        action: "identify",
        payload: { phoneE164: "+819012345678" },
        options: { fetchTimeoutMs: READ_FETCH_TIMEOUT_MS },
      },
    ]);
    assert.deepEqual(result, { success: true, data: { found: true } });
  });

  test("phoneE164 が無い場合は InputValidationError(Apex は呼ばない)", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool("identify", {}, { callBotApi: fn });
    assert.equal(result.success, false);
    assert.equal(result.errorType, "InputValidationError");
    assert.match(result.error, /phoneE164/);
    assert.equal(calls.length, 0);
  });

  test("E.164 形式でない場合は InputValidationError", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool("identify", { phoneE164: "09012345678" }, { callBotApi: fn });
    assert.equal(result.success, false);
    assert.equal(result.errorType, "InputValidationError");
    assert.equal(calls.length, 0);
  });

  test("E.164 境界値: 最短 7 桁・最長 15 桁は受理する", async () => {
    for (const phoneE164 of ["+1234567", "+123456789012345"]) {
      const { fn, calls } = createCallBotApiMock();
      const result = await dispatchTool("identify", { phoneE164 }, { callBotApi: fn });
      assert.equal(result.success, true, `${phoneE164} は受理される`);
      assert.deepEqual(calls[0].payload, { phoneE164 });
    }
  });

  test("E.164 境界値: 6 桁・16 桁・先頭 0 は InputValidationError", async () => {
    for (const phoneE164 of ["+123456", "+1234567890123456", "+0123456789"]) {
      const { fn, calls } = createCallBotApiMock();
      const result = await dispatchTool("identify", { phoneE164 }, { callBotApi: fn });
      assert.equal(result.errorType, "InputValidationError", `${phoneE164} は拒否される`);
      assert.equal(calls.length, 0);
    }
  });
});

describe("dispatchTool: unit-availability", () => {
  test("propertyName のみの場合は roomNumber を含めないペイロードで呼ぶ", async () => {
    const { fn, calls } = createCallBotApiMock();
    await dispatchTool("unit-availability", { propertyName: "サンプルコート" }, { callBotApi: fn });
    assert.deepEqual(calls[0], {
      action: "unit-availability",
      payload: { propertyName: "サンプルコート" },
      options: { fetchTimeoutMs: READ_FETCH_TIMEOUT_MS },
    });
  });

  test("roomNumber が数値でも文字列に変換して渡す", async () => {
    const { fn, calls } = createCallBotApiMock();
    await dispatchTool(
      "unit-availability",
      { propertyName: "サンプルコート", roomNumber: 101 },
      { callBotApi: fn },
    );
    assert.deepEqual(calls[0].payload, { propertyName: "サンプルコート", roomNumber: "101" });
  });

  test("propertyName が無い場合は InputValidationError", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool("unit-availability", { roomNumber: "101" }, { callBotApi: fn });
    assert.equal(result.errorType, "InputValidationError");
    assert.equal(calls.length, 0);
  });

  test("複数物件一致(実 Apex 形状: found:false + candidates)の data を透過する", async () => {
    const apexData = {
      found: false,
      candidates: [
        { unitName: "サンプルコート A", propertyId: "a00XX0000001AAA" },
        { unitName: "サンプルコート B", propertyId: "a00XX0000001BBB" },
      ],
      message: "複数の物件が一致しました。候補から絞り込んでください。",
    };
    const { fn } = createCallBotApiMock({
      status: 200,
      envelope: { success: true, data: apexData, error: null },
    });
    const result = await dispatchTool(
      "unit-availability",
      { propertyName: "サンプルコート" },
      { callBotApi: fn },
    );
    assert.deepEqual(result, { success: true, data: apexData });
  });
});

describe("dispatchTool: rent-status", () => {
  test("contactId のみの場合は billingMonth を含めず読み取りタイムアウトで呼ぶ", async () => {
    const { fn, calls } = createCallBotApiMock();
    await dispatchTool("rent-status", { contactId: "003XX0000001AAA" }, { callBotApi: fn });
    assert.deepEqual(calls[0], {
      action: "rent-status",
      payload: { contactId: "003XX0000001AAA" },
      options: { fetchTimeoutMs: READ_FETCH_TIMEOUT_MS },
    });
  });

  test("billingMonth(YYYY-MM)はそのまま透過する", async () => {
    const { fn, calls } = createCallBotApiMock();
    await dispatchTool(
      "rent-status",
      { contactId: "003XX0000001AAA", billingMonth: "2026-08" },
      { callBotApi: fn },
    );
    assert.deepEqual(calls[0].payload, { contactId: "003XX0000001AAA", billingMonth: "2026-08" });
  });

  test("contactId が無い場合は InputValidationError(Apex は呼ばない = 個人情報保護)", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool("rent-status", { billingMonth: "2026-08" }, { callBotApi: fn });
    assert.equal(result.errorType, "InputValidationError");
    assert.match(result.error, /contactId/);
    assert.equal(calls.length, 0);
  });

  test("billingMonth が YYYY-MM 形式でない場合は InputValidationError", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool(
      "rent-status",
      { contactId: "003XX0000001AAA", billingMonth: "2026/08" },
      { callBotApi: fn },
    );
    assert.equal(result.errorType, "InputValidationError");
    assert.match(result.error, /billingMonth/);
    assert.equal(calls.length, 0);
  });

  test("billingMonth の月が 13 以上は InputValidationError", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool(
      "rent-status",
      { contactId: "003XX0000001AAA", billingMonth: "2026-13" },
      { callBotApi: fn },
    );
    assert.equal(result.errorType, "InputValidationError");
    assert.equal(calls.length, 0);
  });

  test("Apex の 400(SalesforceValidationError)を構造化エラーで透過する", async () => {
    const { fn } = createCallBotApiMock({
      status: 400,
      envelope: { success: false, data: null, error: "contactId に該当する顧客が見つかりません" },
    });
    const result = await dispatchTool("rent-status", { contactId: "003XX0000001AAA" }, { callBotApi: fn });
    assert.deepEqual(result, {
      success: false,
      error: "contactId に該当する顧客が見つかりません",
      errorType: "SalesforceValidationError",
    });
  });
});

describe("dispatchTool: property-rule", () => {
  test("propertyId のみで呼び出せる(読み取りタイムアウト)", async () => {
    const { fn, calls } = createCallBotApiMock();
    await dispatchTool("property-rule", { propertyId: "a03XX0000001AAA" }, { callBotApi: fn });
    assert.deepEqual(calls[0], {
      action: "property-rule",
      payload: { propertyId: "a03XX0000001AAA" },
      options: { fetchTimeoutMs: READ_FETCH_TIMEOUT_MS },
    });
  });

  test("contactId のみでも呼び出せる(契約物件から解決)", async () => {
    const { fn, calls } = createCallBotApiMock();
    await dispatchTool("property-rule", { contactId: "003XX0000001AAA" }, { callBotApi: fn });
    assert.deepEqual(calls[0].payload, { contactId: "003XX0000001AAA" });
  });

  test("ruleType はそのまま透過する", async () => {
    const { fn, calls } = createCallBotApiMock();
    await dispatchTool(
      "property-rule",
      { propertyId: "a03XX0000001AAA", ruleType: "ゴミ出し" },
      { callBotApi: fn },
    );
    assert.deepEqual(calls[0].payload, { propertyId: "a03XX0000001AAA", ruleType: "ゴミ出し" });
  });

  test("propertyId / contactId 両方が無い場合は InputValidationError(Apex は呼ばない)", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool("property-rule", { ruleType: "ゴミ出し" }, { callBotApi: fn });
    assert.equal(result.errorType, "InputValidationError");
    assert.match(result.error, /propertyId/);
    assert.equal(calls.length, 0);
  });

  test("rules 実データ(実 Apex 形状)を透過する", async () => {
    const apexData = {
      found: true,
      property: { id: "a03XX0000001AAA", name: "サンライズ渋谷" },
      candidates: [],
      rules: [
        {
          ruleName: "ゴミ出しルール",
          ruleType: "ゴミ出し",
          body: "可燃ごみは指定袋で出してください。",
          collectionSchedule: "可燃: 月木 / 資源: 火",
          documentKey: null,
        },
      ],
      message: null,
    };
    const { fn } = createCallBotApiMock({
      status: 200,
      envelope: { success: true, data: apexData, error: null },
    });
    const result = await dispatchTool("property-rule", { propertyId: "a03XX0000001AAA" }, { callBotApi: fn });
    assert.deepEqual(result, { success: true, data: apexData });
  });
});

describe("dispatchTool: create-case", () => {
  const FULL_INPUT = {
    connectContactId: "contact-abc",
    recordType: "Repair",
    subject: "水漏れ",
    description: "台所で水漏れが発生",
    contactId: "003XX0000001AAA",
    unitId: "a01XX0000001BBB",
    callbackRequestedAt: "2026-08-10T10:00:00+09:00",
    channel: "voice",
  };

  function createResolverMock(resolved = "resolved-contact-id") {
    const calls = [];
    const fn = async (args) => {
      calls.push(args);
      return resolved;
    };
    return { fn, calls };
  }

  test("connectContactId は Lambda 側で解決した値に差し替えて Apex へ渡す(延長タイムアウト付き)", async () => {
    const { fn, calls } = createCallBotApiMock();
    const resolver = createResolverMock("resolved-contact-id");

    await dispatchTool("create-case", FULL_INPUT, {
      callBotApi: fn,
      resolveConnectContactId: resolver.fn,
    });

    assert.deepEqual(calls[0], {
      action: "create-case",
      payload: { ...FULL_INPUT, connectContactId: "resolved-contact-id" },
      options: { fetchTimeoutMs: CREATE_CASE_FETCH_TIMEOUT_MS },
    });
  });

  test("解決時は clientContext 由来のセッションヒントを先頭に、LLM 入力をヒント末尾に渡す", async () => {
    const { fn } = createCallBotApiMock();
    const resolver = createResolverMock();

    await dispatchTool("create-case", FULL_INPUT, {
      callBotApi: fn,
      resolveConnectContactId: resolver.fn,
      sessionHints: ["ctx-session-1", "ctx-session-2"],
    });

    assert.deepEqual(resolver.calls, [
      { hints: ["ctx-session-1", "ctx-session-2", "contact-abc"] },
    ]);
  });

  test("解決失敗(null)時は connectContactId を省いて起票する(起票自体は成功させる)", async () => {
    const { fn, calls } = createCallBotApiMock();
    const resolver = createResolverMock(null);

    const result = await dispatchTool("create-case", FULL_INPUT, {
      callBotApi: fn,
      resolveConnectContactId: resolver.fn,
    });

    assert.equal(result.success, true);
    assert.equal("connectContactId" in calls[0].payload, false);
  });

  test("resolver が例外を投げても解決失敗として扱い起票を続行する", async () => {
    const { fn, calls } = createCallBotApiMock();
    const failingResolver = async () => {
      throw new Error("qconnect unavailable");
    };

    const result = await dispatchTool("create-case", FULL_INPUT, {
      callBotApi: fn,
      resolveConnectContactId: failingResolver,
    });

    assert.equal(result.success, true);
    assert.equal("connectContactId" in calls[0].payload, false);
  });

  test("resolver 未注入でも解決失敗(null)として起票する", async () => {
    const { fn, calls } = createCallBotApiMock();

    const result = await dispatchTool("create-case", FULL_INPUT, { callBotApi: fn });

    assert.equal(result.success, true);
    assert.equal("connectContactId" in calls[0].payload, false);
  });

  test("connectContactId が LLM 入力に無くても受理する(ヒント扱い・省略可)", async () => {
    const { fn, calls } = createCallBotApiMock();
    const resolver = createResolverMock("resolved-contact-id");

    const result = await dispatchTool(
      "create-case",
      { recordType: "Repair", subject: "水漏れ" },
      { callBotApi: fn, resolveConnectContactId: resolver.fn },
    );

    assert.equal(result.success, true);
    assert.deepEqual(resolver.calls, [{ hints: [] }]);
    assert.deepEqual(calls[0].payload, {
      connectContactId: "resolved-contact-id",
      recordType: "Repair",
      subject: "水漏れ",
    });
  });

  test("identify では resolver を呼ばない", async () => {
    const { fn } = createCallBotApiMock();
    const resolver = createResolverMock();

    await dispatchTool("identify", { phoneE164: "+819012345678" }, {
      callBotApi: fn,
      resolveConnectContactId: resolver.fn,
    });

    assert.equal(resolver.calls.length, 0);
  });

  test("必須 2 項目のみの場合は任意項目をペイロードに含めない", async () => {
    const { fn, calls } = createCallBotApiMock();
    const resolver = createResolverMock(null);
    await dispatchTool(
      "create-case",
      { connectContactId: "contact-abc", recordType: "Repair", subject: "水漏れ" },
      { callBotApi: fn, resolveConnectContactId: resolver.fn },
    );
    assert.deepEqual(calls[0].payload, {
      recordType: "Repair",
      subject: "水漏れ",
    });
  });

  test("subject が無い場合は InputValidationError(resolver も Apex も呼ばない)", async () => {
    const { fn, calls } = createCallBotApiMock();
    const resolver = createResolverMock();
    const result = await dispatchTool(
      "create-case",
      { connectContactId: "contact-abc", recordType: "Repair" },
      { callBotApi: fn, resolveConnectContactId: resolver.fn },
    );
    assert.equal(result.errorType, "InputValidationError");
    assert.match(result.error, /subject/);
    assert.equal(calls.length, 0);
    assert.equal(resolver.calls.length, 0);
  });

  test("callbackRequestedAt が ISO8601 として解釈できない場合は無視して起票を続行する", async () => {
    // 折り返し希望時刻の書式不良で起票自体を失敗させない(無音失敗パターンの根絶)
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool(
      "create-case",
      { ...FULL_INPUT, callbackRequestedAt: "あした" },
      { callBotApi: fn },
    );
    assert.equal(result.success, true);
    assert.equal(calls.length, 1);
    assert.equal("callbackRequestedAt" in calls[0].payload, false);
  });

  test("callbackRequestedAt が ISO8601 の場合はそのまま透過する", async () => {
    const { fn, calls } = createCallBotApiMock();
    await dispatchTool("create-case", FULL_INPUT, { callBotApi: fn });
    assert.equal(calls[0].payload.callbackRequestedAt, "2026-08-10T10:00:00+09:00");
  });

  test("unitId がレコード ID 形式(15/18 桁英数)でない場合は無視して起票を続行する", async () => {
    // AI が部屋番号(例: 101)を unitId に入れても起票自体は成功させる
    for (const unitId of ["101", "a01XX000", "a01XX0000001BBB-2", "a01XX0000001BBBAA"]) {
      const { fn, calls } = createCallBotApiMock();
      const result = await dispatchTool(
        "create-case",
        { ...FULL_INPUT, unitId },
        { callBotApi: fn },
      );
      assert.equal(result.success, true, `unitId=${unitId}`);
      assert.equal(calls.length, 1, `unitId=${unitId}`);
      assert.equal("unitId" in calls[0].payload, false, `unitId=${unitId}`);
    }
  });

  test("unitId が 15 桁 / 18 桁のレコード ID の場合はそのまま透過する", async () => {
    for (const unitId of ["a01XX0000001BBB", "a01XX0000001BBBEA2"]) {
      const { fn, calls } = createCallBotApiMock();
      await dispatchTool("create-case", { ...FULL_INPUT, unitId }, { callBotApi: fn });
      assert.equal(calls[0].payload.unitId, unitId);
    }
  });

  test("recordType は NFKC 正規化 + trim して Apex へ渡す(全角空白・全角英数の吸収)", async () => {
    const { fn, calls } = createCallBotApiMock();
    await dispatchTool(
      "create-case",
      { ...FULL_INPUT, recordType: "　Ｒｅｐａｉｒ " },
      { callBotApi: fn },
    );
    assert.equal(calls[0].payload.recordType, "Repair");
  });

  test("channel は voice / phone / chat / sms / other をそのまま透過する", async () => {
    for (const channel of CHANNEL_VALUES) {
      const { fn, calls } = createCallBotApiMock();
      await dispatchTool("create-case", { ...FULL_INPUT, channel }, { callBotApi: fn });
      assert.equal(calls[0].payload.channel, channel);
    }
  });

  test("起票成功(実 Apex 形状: caseId / caseNumber / receiptNumber / ownerId)の data を透過する", async () => {
    const apexData = {
      caseId: "500XX0000001AAA",
      caseNumber: "00001042",
      receiptNumber: "R20260809-00001042",
      ownerId: "005XX0000001BBB",
    };
    const { fn } = createCallBotApiMock({
      status: 200,
      envelope: { success: true, data: apexData, error: null },
    });
    const result = await dispatchTool("create-case", FULL_INPUT, { callBotApi: fn });
    assert.deepEqual(result, { success: true, data: apexData });
  });
});

describe("dispatchTool: create-case タイムアウト保護(起票不整合対策)", () => {
  const MIN_INPUT = { connectContactId: "contact-abc", recordType: "Repair", subject: "水漏れ" };

  function timeoutError(phase) {
    const error = new Error("The operation was aborted due to timeout");
    error.name = "TimeoutError";
    if (phase !== undefined) {
      error.salesforcePhase = phase;
    }
    return error;
  }

  test("create-case は callBotApi に延長タイムアウト 15 秒を渡す(Lambda 25 秒の内側)", async () => {
    // Arrange
    const { fn, calls } = createCallBotApiMock();

    // Act
    await dispatchTool("create-case", MIN_INPUT, { callBotApi: fn });

    // Assert
    assert.equal(CREATE_CASE_FETCH_TIMEOUT_MS, 15000);
    assert.deepEqual(calls[0].options, { fetchTimeoutMs: CREATE_CASE_FETCH_TIMEOUT_MS });
  });

  test("読み取り系は READ_FETCH_TIMEOUT_MS(9 秒)を渡す(create-case の 15 秒とは別管理)", async () => {
    const { fn, calls } = createCallBotApiMock();

    await dispatchTool("identify", { phoneE164: "+819012345678" }, { callBotApi: fn });

    assert.deepEqual(calls[0].options, { fetchTimeoutMs: READ_FETCH_TIMEOUT_MS });
  });

  test("Apex 呼び出しフェーズのタイムアウトは『受付済みの可能性・再実行しない』の構造化エラーで返す", async () => {
    const failing = async () => {
      throw timeoutError("apexCall");
    };

    const result = await dispatchTool("create-case", MIN_INPUT, { callBotApi: failing });

    assert.equal(result.success, false);
    assert.equal(result.errorType, "TimeoutError");
    assert.match(result.error, /受付済みの可能性/);
    assert.match(result.error, /再実行しないでください/);
  });

  test("トークン取得フェーズのタイムアウト(起票前)は伝播させ汎用タイムアウト処理に任せる", async () => {
    const failing = async () => {
      throw timeoutError(undefined);
    };

    await assert.rejects(
      dispatchTool("create-case", MIN_INPUT, { callBotApi: failing }),
      (error) => error.name === "TimeoutError",
    );
  });

  test("create-case 以外の Apex フェーズタイムアウトは伝播する(照会系は再試行可能)", async () => {
    const failing = async () => {
      throw timeoutError("apexCall");
    };

    await assert.rejects(
      dispatchTool("identify", { phoneE164: "+819012345678" }, { callBotApi: failing }),
      (error) => error.name === "TimeoutError",
    );
  });
});

describe("dispatchTool: 読み取り系タイムアウト再試行(コールド org 対策)", () => {
  // 実測(2026-08-10)より: token 取得 1.2〜7.1 秒(まれに 8 秒超)/ 読み取り Apex は
  // 通常 0.2〜0.4 秒・まれに 5.0〜5.7 秒スパイク。タイムアウト直後の再試行は 1.4 秒前後で成功する
  const AMPLE_REMAINING_MS = 20000;
  const INSUFFICIENT_REMAINING_MS = 5000;

  const READ_TOOL_CASES = [
    ["identify", { phoneE164: "+819012345678" }],
    ["unit-availability", { propertyName: "サンプルコート" }],
    ["send-doc", { unitId: "a01XX0000001BBB" }],
    ["viewing-slots", { unitId: "a01XX0000001BBB" }],
  ];

  function newTimeoutError() {
    const error = new Error("The operation was aborted due to timeout");
    error.name = "TimeoutError";
    return error;
  }

  function createTimeoutOnceMock() {
    const calls = [];
    const fn = async (action, payload, options) => {
      calls.push({ action, payload, options });
      if (calls.length === 1) {
        throw newTimeoutError();
      }
      return SUCCESS_RESULT;
    };
    return { fn, calls };
  }

  function createAlwaysTimeoutMock() {
    const calls = [];
    const fn = async (action, payload, options) => {
      calls.push({ action, payload, options });
      throw newTimeoutError();
    };
    return { fn, calls };
  }

  test("READ_FETCH_TIMEOUT_MS は 9 秒(観測スパイク 5.7 秒・遅い token 7.1 秒を内側に収める)", () => {
    assert.equal(READ_FETCH_TIMEOUT_MS, 9000);
  });

  test("全読み取りツールが fetchTimeoutMs=READ_FETCH_TIMEOUT_MS を渡す", async () => {
    for (const [toolName, input] of READ_TOOL_CASES) {
      const { fn, calls } = createCallBotApiMock();
      await dispatchTool(toolName, input, { callBotApi: fn });
      assert.deepEqual(
        calls[0].options,
        { fetchTimeoutMs: READ_FETCH_TIMEOUT_MS },
        `toolName=${toolName}`,
      );
    }
  });

  test("タイムアウト時、残り時間が十分なら 1 回だけ再試行して成功を返す(全読み取りツール)", async () => {
    for (const [toolName, input] of READ_TOOL_CASES) {
      const { fn, calls } = createTimeoutOnceMock();
      const result = await dispatchTool(toolName, input, {
        callBotApi: fn,
        getRemainingTimeMs: () => AMPLE_REMAINING_MS,
      });
      assert.equal(result.success, true, `toolName=${toolName}`);
      assert.equal(calls.length, 2, `toolName=${toolName}`);
    }
  });

  test("再試行は 1 回まで(2 回目もタイムアウトなら伝播する)", async () => {
    const { fn, calls } = createAlwaysTimeoutMock();

    await assert.rejects(
      dispatchTool("identify", { phoneE164: "+819012345678" }, {
        callBotApi: fn,
        getRemainingTimeMs: () => AMPLE_REMAINING_MS,
      }),
      (error) => error.name === "TimeoutError",
    );
    assert.equal(calls.length, 2);
  });

  test("残り時間が足りない場合は再試行せず伝播する(Lambda 25 秒予算の内側で応答する)", async () => {
    const { fn, calls } = createTimeoutOnceMock();

    await assert.rejects(
      dispatchTool("identify", { phoneE164: "+819012345678" }, {
        callBotApi: fn,
        getRemainingTimeMs: () => INSUFFICIENT_REMAINING_MS,
      }),
      (error) => error.name === "TimeoutError",
    );
    assert.equal(calls.length, 1);
  });

  test("getRemainingTimeMs 未注入なら再試行しない(安全側の既定)", async () => {
    const { fn, calls } = createTimeoutOnceMock();

    await assert.rejects(
      dispatchTool("identify", { phoneE164: "+819012345678" }, { callBotApi: fn }),
      (error) => error.name === "TimeoutError",
    );
    assert.equal(calls.length, 1);
  });

  test("タイムアウト以外のエラーは再試行しない", async () => {
    const calls = [];
    const failing = async (...args) => {
      calls.push(args);
      throw new Error("socket hang up");
    };

    await assert.rejects(
      dispatchTool("identify", { phoneE164: "+819012345678" }, {
        callBotApi: failing,
        getRemainingTimeMs: () => AMPLE_REMAINING_MS,
      }),
      /socket hang up/,
    );
    assert.equal(calls.length, 1);
  });

  test("faq-search もタイムアウト時 1 回だけ再試行する(qconnect も冪等な読み取り)", async () => {
    let attempts = 0;
    const searchFaq = async () => {
      attempts += 1;
      if (attempts === 1) {
        throw newTimeoutError();
      }
      return { found: true, results: [{ contentText: "回答" }] };
    };

    const result = await dispatchTool("faq-search", { query: "質問" }, {
      callBotApi: createCallBotApiMock().fn,
      searchFaq,
      getRemainingTimeMs: () => AMPLE_REMAINING_MS,
    });

    assert.equal(result.success, true);
    assert.equal(attempts, 2);
  });

  test("faq-search の再試行も 1 回まで(2 回目のタイムアウトは伝播する)", async () => {
    let attempts = 0;
    const searchFaq = async () => {
      attempts += 1;
      throw newTimeoutError();
    };

    await assert.rejects(
      dispatchTool("faq-search", { query: "質問" }, {
        callBotApi: createCallBotApiMock().fn,
        searchFaq,
        getRemainingTimeMs: () => AMPLE_REMAINING_MS,
      }),
      (error) => error.name === "TimeoutError",
    );
    assert.equal(attempts, 2);
  });

  test("create-case は残り時間が十分でもタイムアウトを再試行しない(書き込み系・二重起票防止)", async () => {
    const { fn, calls } = createTimeoutOnceMock();

    await assert.rejects(
      dispatchTool(
        "create-case",
        { connectContactId: "c-1", recordType: "Repair", subject: "水漏れ" },
        { callBotApi: fn, getRemainingTimeMs: () => AMPLE_REMAINING_MS },
      ),
      (error) => error.name === "TimeoutError",
    );
    assert.equal(calls.length, 1);
  });
});

describe("dispatchTool: send-doc", () => {
  test("unitId のみで呼び出せる", async () => {
    const { fn, calls } = createCallBotApiMock();
    await dispatchTool("send-doc", { unitId: "a01XX0000001BBB" }, { callBotApi: fn });
    assert.deepEqual(calls[0], {
      action: "send-doc",
      payload: { unitId: "a01XX0000001BBB" },
      options: { fetchTimeoutMs: READ_FETCH_TIMEOUT_MS },
    });
  });

  test("propertyName + roomNumber でも呼び出せる", async () => {
    const { fn, calls } = createCallBotApiMock();
    await dispatchTool(
      "send-doc",
      { propertyName: "サンプルコート", roomNumber: "101" },
      { callBotApi: fn },
    );
    assert.deepEqual(calls[0].payload, { propertyName: "サンプルコート", roomNumber: "101" });
  });

  test("unitId も propertyName+roomNumber も無い場合は InputValidationError", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool("send-doc", {}, { callBotApi: fn });
    assert.equal(result.errorType, "InputValidationError");
    assert.equal(calls.length, 0);
  });

  test("propertyName のみ(roomNumber 欠落)は InputValidationError", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool("send-doc", { propertyName: "サンプルコート" }, { callBotApi: fn });
    assert.equal(result.errorType, "InputValidationError");
    assert.equal(calls.length, 0);
  });

  test("資料照会成功(実 Apex 形状: documents 配列 + message)の data を透過する", async () => {
    const apexData = {
      found: true,
      documents: [
        { type: "maisoku", label: "募集図面(マイソク)", url: "https://example.com/maisoku.pdf" },
        { type: "image", label: "物件画像", url: "https://example.com/image.jpg" },
      ],
      message: null,
    };
    const { fn } = createCallBotApiMock({
      status: 200,
      envelope: { success: true, data: apexData, error: null },
    });
    const result = await dispatchTool("send-doc", { unitId: "a01XX0000001BBB" }, { callBotApi: fn });
    assert.deepEqual(result, { success: true, data: apexData });
  });

  test("unit.id がある場合は materialUrl(既定の Vercel 資料表示ページ)を合成して付与する", async () => {
    const apexData = {
      found: true,
      unit: { id: "a01XX0000001BBB", roomNumber: "101", propertyName: "サンプルコート" },
      candidates: [],
      documents: [{ type: "maisoku", label: "募集図面(マイソク)", url: "https://example.com/maisoku.pdf" }],
      message: null,
    };
    const { fn } = createCallBotApiMock({
      status: 200,
      envelope: { success: true, data: apexData, error: null },
    });
    const previous = process.env.VERCEL_BASE_URL;
    delete process.env.VERCEL_BASE_URL;
    try {
      const result = await dispatchTool("send-doc", { unitId: "a01XX0000001BBB" }, { callBotApi: fn });
      assert.equal(result.success, true);
      assert.equal(result.data.materialUrl, "https://pmc-poc-demo.vercel.app/u/a01XX0000001BBB");
      // 元データは保持される(不変合成)
      assert.equal(result.data.found, true);
      assert.deepEqual(result.data.documents, apexData.documents);
    } finally {
      if (previous === undefined) {
        delete process.env.VERCEL_BASE_URL;
      } else {
        process.env.VERCEL_BASE_URL = previous;
      }
    }
  });

  test("VERCEL_BASE_URL 環境変数の上書きが materialUrl に反映される(末尾スラッシュは正規化)", async () => {
    const apexData = {
      found: true,
      unit: { id: "a01XX0000001CCC", roomNumber: "202", propertyName: "サンプルコート" },
      candidates: [],
      documents: [],
      message: null,
    };
    const { fn } = createCallBotApiMock({
      status: 200,
      envelope: { success: true, data: apexData, error: null },
    });
    const previous = process.env.VERCEL_BASE_URL;
    process.env.VERCEL_BASE_URL = "https://custom.example.com/";
    try {
      const result = await dispatchTool("send-doc", { unitId: "a01XX0000001CCC" }, { callBotApi: fn });
      assert.equal(result.data.materialUrl, "https://custom.example.com/u/a01XX0000001CCC");
    } finally {
      if (previous === undefined) {
        delete process.env.VERCEL_BASE_URL;
      } else {
        process.env.VERCEL_BASE_URL = previous;
      }
    }
  });

  test("unit.id が無い(候補提示・未特定)場合は materialUrl を付けない", async () => {
    const apexData = {
      found: false,
      unit: null,
      candidates: [
        { id: "a01XX0000001DDD", roomNumber: "101", propertyName: "サンプルコート" },
        { id: "a01XX0000001EEE", roomNumber: "102", propertyName: "サンプルコート" },
      ],
      documents: [],
      message: "部屋を特定できませんでした。候補から選んでください。",
    };
    const { fn } = createCallBotApiMock({
      status: 200,
      envelope: { success: true, data: apexData, error: null },
    });
    const result = await dispatchTool("send-doc", { propertyName: "サンプルコート", roomNumber: "10" }, { callBotApi: fn });
    assert.equal(result.success, true);
    assert.equal(result.data.materialUrl, undefined);
    assert.equal("materialUrl" in result.data, false);
    // 元データは透過する
    assert.deepEqual(result.data, apexData);
  });
});

describe("dispatchTool: send-doc SES メール実送信(音声チャネル)", () => {
  const SEND_DOC_APEX_RESULT = {
    status: 200,
    envelope: {
      success: true,
      data: {
        found: true,
        unit: { id: "a01XX0000001BBB", roomNumber: "101", propertyName: "サンプルコート" },
        candidates: [],
        documents: [
          { type: "maisoku", label: "募集図面(マイソク)", url: "https://example.com/maisoku.pdf" },
        ],
        message: null,
      },
      error: null,
    },
  };
  const EXPECTED_MATERIAL_URL = "https://pmc-poc-demo.vercel.app/u/a01XX0000001BBB";
  const EXPECTED_SUBJECT = "【デモ管理会社】ご依頼の資料のご案内";
  const RECIPIENT_EMAIL = "okyakusama@example.com";
  const SENDER_EMAIL = "no-reply@demo.example.com";

  function createSendEmailMock() {
    const calls = [];
    const fn = async (input) => {
      calls.push(input);
      return { MessageId: "ses-1" };
    };
    return { fn, calls };
  }

  /** SES 関連の env を退避し、上書きしてから run を実行、finally で必ず復元する(グローバル汚染しない) */
  async function withEnv(overrides, run) {
    const keys = ["SES_SENDER", "SES_CONFIGURATION_SET", "SES_SANDBOX_OVERRIDE_TO", "VERCEL_BASE_URL"];
    const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    for (const key of keys) {
      if (overrides[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = overrides[key];
      }
    }
    try {
      return await run();
    } finally {
      for (const key of keys) {
        if (previous[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = previous[key];
        }
      }
    }
  }

  test("recipientEmail あり + SES_SENDER 未設定 → emailSent:false / not-configured(materialUrl は付与)", async () => {
    const { fn: callBotApi } = createCallBotApiMock(SEND_DOC_APEX_RESULT);
    const ses = createSendEmailMock();
    await withEnv({}, async () => {
      const result = await dispatchTool(
        "send-doc",
        { unitId: "a01XX0000001BBB", recipientEmail: RECIPIENT_EMAIL },
        { callBotApi, sendEmail: ses.fn },
      );
      assert.equal(result.success, true);
      assert.equal(result.data.materialUrl, EXPECTED_MATERIAL_URL);
      assert.equal(result.data.emailSent, false);
      assert.equal(result.data.emailReason, "not-configured");
      assert.equal(ses.calls.length, 0);
    });
  });

  test("recipientEmail あり + SES_SENDER 設定済み → SendEmail を期待パラメータで 1 回呼び emailSent:true", async () => {
    const { fn: callBotApi } = createCallBotApiMock(SEND_DOC_APEX_RESULT);
    const ses = createSendEmailMock();
    await withEnv({ SES_SENDER: SENDER_EMAIL, SES_CONFIGURATION_SET: "poc-ses-config" }, async () => {
      const result = await dispatchTool(
        "send-doc",
        { unitId: "a01XX0000001BBB", recipientEmail: RECIPIENT_EMAIL },
        { callBotApi, sendEmail: ses.fn },
      );
      assert.equal(result.data.emailSent, true);
      assert.equal("emailReason" in result.data, false);
      assert.equal(result.data.materialUrl, EXPECTED_MATERIAL_URL);
      assert.equal(ses.calls.length, 1);
      const sent = ses.calls[0];
      assert.equal(sent.FromEmailAddress, SENDER_EMAIL);
      assert.deepEqual(sent.Destination.ToAddresses, [RECIPIENT_EMAIL]);
      assert.equal(sent.ConfigurationSetName, "poc-ses-config");
      assert.equal(sent.Content.Simple.Subject.Data, EXPECTED_SUBJECT);
      // テキスト・HTML の両方に materialUrl を含む
      assert.ok(sent.Content.Simple.Body.Text.Data.includes(EXPECTED_MATERIAL_URL));
      assert.ok(sent.Content.Simple.Body.Html.Data.includes(EXPECTED_MATERIAL_URL));
    });
  });

  test("SES_SANDBOX_OVERRIDE_TO 設定時は実宛先をそれに固定し、本文に本来の宛先を注記する", async () => {
    const { fn: callBotApi } = createCallBotApiMock(SEND_DOC_APEX_RESULT);
    const ses = createSendEmailMock();
    const OVERRIDE_TO = "sandbox-verified@example.com";
    await withEnv(
      { SES_SENDER: SENDER_EMAIL, SES_SANDBOX_OVERRIDE_TO: OVERRIDE_TO },
      async () => {
        const result = await dispatchTool(
          "send-doc",
          { unitId: "a01XX0000001BBB", recipientEmail: RECIPIENT_EMAIL },
          { callBotApi, sendEmail: ses.fn },
        );
        assert.equal(result.data.emailSent, true);
        assert.equal(ses.calls.length, 1);
        const sent = ses.calls[0];
        // 実宛先はサンドボックス検証済みアドレスに固定される
        assert.deepEqual(sent.Destination.ToAddresses, [OVERRIDE_TO]);
        // 本来の宛先はテキスト・HTML 両方に注記される(検証者が判別できるように)
        assert.ok(sent.Content.Simple.Body.Text.Data.includes(RECIPIENT_EMAIL));
        assert.ok(sent.Content.Simple.Body.Html.Data.includes(RECIPIENT_EMAIL));
        // materialUrl は変わらず本文に含まれる
        assert.ok(sent.Content.Simple.Body.Text.Data.includes(EXPECTED_MATERIAL_URL));
      },
    );
  });

  test("SES_CONFIGURATION_SET 未設定なら ConfigurationSetName を付けずに送信する", async () => {
    const { fn: callBotApi } = createCallBotApiMock(SEND_DOC_APEX_RESULT);
    const ses = createSendEmailMock();
    await withEnv({ SES_SENDER: SENDER_EMAIL }, async () => {
      const result = await dispatchTool(
        "send-doc",
        { unitId: "a01XX0000001BBB", recipientEmail: RECIPIENT_EMAIL },
        { callBotApi, sendEmail: ses.fn },
      );
      assert.equal(result.data.emailSent, true);
      assert.equal(ses.calls.length, 1);
      assert.equal("ConfigurationSetName" in ses.calls[0], false);
    });
  });

  test("不正な recipientEmail → 送信試行なし・資料照会は正常(materialUrl あり・email フィールド無し・Apex にも載せない)", async () => {
    const { fn: callBotApi, calls } = createCallBotApiMock(SEND_DOC_APEX_RESULT);
    const ses = createSendEmailMock();
    await withEnv({ SES_SENDER: SENDER_EMAIL }, async () => {
      const result = await dispatchTool(
        "send-doc",
        { unitId: "a01XX0000001BBB", recipientEmail: "not-an-email" },
        { callBotApi, sendEmail: ses.fn },
      );
      assert.equal(result.success, true);
      assert.equal(result.data.materialUrl, EXPECTED_MATERIAL_URL);
      assert.equal("emailSent" in result.data, false);
      assert.equal(ses.calls.length, 0);
      assert.equal("recipientEmail" in calls[0].payload, false);
    });
  });

  test("チャット(recipientEmail 無し)→ email フィールド無し・materialUrl あり", async () => {
    const { fn: callBotApi } = createCallBotApiMock(SEND_DOC_APEX_RESULT);
    const ses = createSendEmailMock();
    await withEnv({ SES_SENDER: SENDER_EMAIL }, async () => {
      const result = await dispatchTool(
        "send-doc",
        { unitId: "a01XX0000001BBB" },
        { callBotApi, sendEmail: ses.fn },
      );
      assert.equal(result.data.materialUrl, EXPECTED_MATERIAL_URL);
      assert.equal("emailSent" in result.data, false);
      assert.equal(ses.calls.length, 0);
    });
  });

  test("部屋未特定(materialUrl 無し)で recipientEmail があっても送らない", async () => {
    const apexData = {
      found: false,
      unit: null,
      candidates: [{ id: "a01XX0000001DDD", roomNumber: "101", propertyName: "サンプルコート" }],
      documents: [],
      message: "部屋を特定できませんでした。候補から選んでください。",
    };
    const { fn: callBotApi } = createCallBotApiMock({
      status: 200,
      envelope: { success: true, data: apexData, error: null },
    });
    const ses = createSendEmailMock();
    await withEnv({ SES_SENDER: SENDER_EMAIL }, async () => {
      const result = await dispatchTool(
        "send-doc",
        { propertyName: "サンプルコート", roomNumber: "10", recipientEmail: RECIPIENT_EMAIL },
        { callBotApi, sendEmail: ses.fn },
      );
      assert.equal("materialUrl" in result.data, false);
      assert.equal("emailSent" in result.data, false);
      assert.equal(ses.calls.length, 0);
    });
  });

  test("SendEmail が throw → emailSent:false / send-failed(照会応答は成功のまま)", async () => {
    const { fn: callBotApi } = createCallBotApiMock(SEND_DOC_APEX_RESULT);
    const failing = async () => {
      throw new Error("MessageRejected");
    };
    await withEnv({ SES_SENDER: SENDER_EMAIL }, async () => {
      const result = await dispatchTool(
        "send-doc",
        { unitId: "a01XX0000001BBB", recipientEmail: RECIPIENT_EMAIL },
        { callBotApi, sendEmail: failing },
      );
      assert.equal(result.success, true);
      assert.equal(result.data.emailSent, false);
      assert.equal(result.data.emailReason, "send-failed");
      assert.equal(result.data.materialUrl, EXPECTED_MATERIAL_URL);
    });
  });

  test("送信成功(emailSent:true)→ callBotApi が log-email を送信内容で呼ぶ", async () => {
    const { fn: callBotApi, calls } = createCallBotApiMock(SEND_DOC_APEX_RESULT);
    const ses = createSendEmailMock();
    await withEnv({ SES_SENDER: SENDER_EMAIL }, async () => {
      const result = await dispatchTool(
        "send-doc",
        { unitId: "a01XX0000001BBB", recipientEmail: RECIPIENT_EMAIL },
        { callBotApi, sendEmail: ses.fn },
      );
      assert.equal(result.data.emailSent, true);
      // send-doc 本体 + log-email の 2 回 callBotApi が呼ばれる
      const logCall = calls.find((c) => c.action === "log-email");
      assert.ok(logCall, "log-email が呼ばれること");
      assert.deepEqual(logCall.payload, {
        to: RECIPIENT_EMAIL,
        subject: EXPECTED_SUBJECT,
        materialUrl: EXPECTED_MATERIAL_URL,
        propertyName: "サンプルコート",
        status: "sent",
      });
      // ログ用の内部フィールド(sentTo 等)は send-doc 応答に混ぜない
      assert.equal("sentTo" in result.data, false);
    });
  });

  test("log-email が失敗しても送信メール応答は成功のまま(best-effort・握りつぶす)", async () => {
    const ses = createSendEmailMock();
    const callBotApi = async (action) => {
      if (action === "log-email") {
        throw new Error("log insert failed");
      }
      return SEND_DOC_APEX_RESULT;
    };
    await withEnv({ SES_SENDER: SENDER_EMAIL }, async () => {
      const result = await dispatchTool(
        "send-doc",
        { unitId: "a01XX0000001BBB", recipientEmail: RECIPIENT_EMAIL },
        { callBotApi, sendEmail: ses.fn },
      );
      assert.equal(result.success, true);
      assert.equal(result.data.emailSent, true);
      assert.equal(result.data.materialUrl, EXPECTED_MATERIAL_URL);
    });
  });
});

describe("tool-schema.json: send-doc SES 拡張", () => {
  test("recipientEmail プロパティがあり、チャットでは渡さない旨を明記する(phoneE164 は無い)", () => {
    const def = findToolDef("send-doc");
    const email = def.inputSchema.properties.recipientEmail;
    assert.ok(email, "send-doc に recipientEmail プロパティがある");
    assert.equal(email.type, "string");
    assert.match(email.description, /チャット/);
    assert.equal("phoneE164" in def.inputSchema.properties, false);
  });

  test("description は宛先メール=SES 送信(emailSent)/ チャット=materialUrl 提示を反映する(SMS 記述なし)", () => {
    const description = findToolDef("send-doc").description;
    assert.match(description, /emailSent/);
    assert.match(description, /materialUrl/);
    assert.equal(/SMS/.test(description), false);
  });
});

describe("dispatchTool: faq-search", () => {
  function createSearchFaqMock(result = { found: true, results: [{ contentText: "家賃は毎月27日" }] }) {
    const calls = [];
    const fn = async (query) => {
      calls.push(query);
      return result;
    };
    return { fn, calls };
  }

  test("query を searchFaq に渡し data を返す(Apex は呼ばない)", async () => {
    // Arrange
    const { fn: callBotApi, calls: apexCalls } = createCallBotApiMock();
    const search = createSearchFaqMock();

    // Act
    const result = await dispatchTool("faq-search", { query: "家賃の支払日" }, {
      callBotApi,
      searchFaq: search.fn,
    });

    // Assert
    assert.deepEqual(search.calls, ["家賃の支払日"]);
    assert.deepEqual(result, {
      success: true,
      data: { found: true, results: [{ contentText: "家賃は毎月27日" }] },
    });
    assert.equal(apexCalls.length, 0);
  });

  test("query が無い場合は InputValidationError(検索しない)", async () => {
    const { fn: callBotApi } = createCallBotApiMock();
    const search = createSearchFaqMock();

    const result = await dispatchTool("faq-search", {}, { callBotApi, searchFaq: search.fn });

    assert.equal(result.errorType, "InputValidationError");
    assert.match(result.error, /query/);
    assert.equal(search.calls.length, 0);
  });

  test("searchFaq の例外は伝播する(index.mjs の汎用エラー処理に任せる)", async () => {
    const { fn: callBotApi } = createCallBotApiMock();
    const failing = async () => {
      throw new Error("AccessDeniedException");
    };

    await assert.rejects(
      dispatchTool("faq-search", { query: "質問" }, { callBotApi, searchFaq: failing }),
      /AccessDeniedException/,
    );
  });
});

describe("extractSessionHints", () => {
  test("clientContext.custom のセッション系キーの値を抽出する", () => {
    const context = {
      clientContext: {
        custom: {
          bedrockAgentCoreToolName: "mcp-server___create-case",
          bedrockAgentCoreSessionId: "sess-abc",
          mcpSessionId: "sess-def",
        },
      },
    };

    assert.deepEqual(extractSessionHints(context), ["sess-abc", "sess-def"]);
  });

  test("セッション系キーが無い・context が無い場合は空配列", () => {
    assert.deepEqual(extractSessionHints(undefined), []);
    assert.deepEqual(extractSessionHints({}), []);
    assert.deepEqual(
      extractSessionHints({
        clientContext: { custom: { bedrockAgentCoreToolName: "t___identify" } },
      }),
      [],
    );
  });

  test("非文字列・空文字の値は除外する", () => {
    const context = {
      clientContext: {
        custom: { sessionCount: 3, gatewaySessionId: "  ", agentSessionArn: "arn:sess" },
      },
    };

    assert.deepEqual(extractSessionHints(context), ["arn:sess"]);
  });
});

describe("dispatchTool: viewing-slots", () => {
  test("unitId + date を読み取りタイムアウトで Apex に渡す", async () => {
    const { fn, calls } = createCallBotApiMock();
    await dispatchTool(
      "viewing-slots",
      { unitId: "a01XX0000001BBB", date: "2026-08-11" },
      { callBotApi: fn },
    );
    assert.deepEqual(calls[0], {
      action: "viewing-slots",
      payload: { unitId: "a01XX0000001BBB", date: "2026-08-11" },
      options: { fetchTimeoutMs: READ_FETCH_TIMEOUT_MS },
    });
  });

  test("propertyName + roomNumber(数値は文字列化)でも呼び出せる", async () => {
    const { fn, calls } = createCallBotApiMock();
    await dispatchTool(
      "viewing-slots",
      { propertyName: "サンライズ渋谷", roomNumber: 101 },
      { callBotApi: fn },
    );
    assert.deepEqual(calls[0].payload, { propertyName: "サンライズ渋谷", roomNumber: "101" });
  });

  test("unitId / propertyId / propertyName いずれも無い場合は InputValidationError(Apex は呼ばない)", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool("viewing-slots", { date: "2026-08-11" }, { callBotApi: fn });
    assert.equal(result.errorType, "InputValidationError");
    assert.match(result.error, /unitId/);
    assert.equal(calls.length, 0);
  });

  test("date が YYYY-MM-DD 形式でない場合は InputValidationError", async () => {
    for (const date of ["あした", "2026/08/11", "2026-8-11"]) {
      const { fn, calls } = createCallBotApiMock();
      const result = await dispatchTool(
        "viewing-slots",
        { unitId: "a01XX0000001BBB", date },
        { callBotApi: fn },
      );
      assert.equal(result.errorType, "InputValidationError", `date=${date}`);
      assert.match(result.error, /date/);
      assert.equal(calls.length, 0, `date=${date}`);
    }
  });

  test("date 省略時は date をペイロードに含めない(Apex 側で向こう 7 日)", async () => {
    const { fn, calls } = createCallBotApiMock();
    await dispatchTool("viewing-slots", { unitId: "a01XX0000001BBB" }, { callBotApi: fn });
    assert.equal("date" in calls[0].payload, false);
  });

  test("読み取り系のため resolver は呼ばない", async () => {
    const { fn } = createCallBotApiMock();
    const calls = [];
    const resolver = async (args) => {
      calls.push(args);
      return "resolved";
    };
    await dispatchTool("viewing-slots", { unitId: "a01XX0000001BBB" }, {
      callBotApi: fn,
      resolveConnectContactId: resolver,
    });
    assert.equal(calls.length, 0);
  });
});

describe("dispatchTool: create-viewing", () => {
  const FULL_INPUT = {
    connectContactId: "contact-abc",
    unitId: "a01XX0000001BBB",
    startAt: "2026-08-11T15:00:00+09:00",
    visitorName: "内見花子",
    visitorPhone: "080-1234-5678",
    channel: "voice",
  };

  function createResolverMock(resolved = "resolved-contact-id") {
    const calls = [];
    const fn = async (args) => {
      calls.push(args);
      return resolved;
    };
    return { fn, calls };
  }

  test("connectContactId をセッション解決値に差し替え、書き込みタイムアウトで Apex に渡す", async () => {
    const { fn, calls } = createCallBotApiMock();
    const resolver = createResolverMock("resolved-contact-id");

    await dispatchTool("create-viewing", FULL_INPUT, {
      callBotApi: fn,
      resolveConnectContactId: resolver.fn,
    });

    assert.deepEqual(calls[0], {
      action: "create-viewing",
      payload: { ...FULL_INPUT, connectContactId: "resolved-contact-id" },
      options: { fetchTimeoutMs: CREATE_CASE_FETCH_TIMEOUT_MS },
    });
  });

  test("解決時は clientContext 由来のセッションヒントを先頭に、LLM 入力をヒント末尾に渡す", async () => {
    const { fn } = createCallBotApiMock();
    const resolver = createResolverMock();

    await dispatchTool("create-viewing", FULL_INPUT, {
      callBotApi: fn,
      resolveConnectContactId: resolver.fn,
      sessionHints: ["ctx-session-1"],
    });

    assert.deepEqual(resolver.calls, [{ hints: ["ctx-session-1", "contact-abc"] }]);
  });

  test("解決失敗(null)時は connectContactId を省いて予約する(予約自体は成功させる)", async () => {
    const { fn, calls } = createCallBotApiMock();
    const resolver = createResolverMock(null);

    const result = await dispatchTool("create-viewing", FULL_INPUT, {
      callBotApi: fn,
      resolveConnectContactId: resolver.fn,
    });

    assert.equal(result.success, true);
    assert.equal("connectContactId" in calls[0].payload, false);
  });

  test("unitId がレコード ID 形式でない場合は InputValidationError(必須項目のため無視せず弾く)", async () => {
    for (const unitId of ["101", "a01XX000", "a01XX0000001BBB-2"]) {
      const { fn, calls } = createCallBotApiMock();
      const result = await dispatchTool(
        "create-viewing",
        { ...FULL_INPUT, unitId },
        { callBotApi: fn },
      );
      assert.equal(result.errorType, "InputValidationError", `unitId=${unitId}`);
      assert.match(result.error, /unitId/);
      assert.equal(calls.length, 0, `unitId=${unitId}`);
    }
  });

  test("startAt が ISO8601 として解釈できない場合は InputValidationError", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool(
      "create-viewing",
      { ...FULL_INPUT, startAt: "あした 15 時" },
      { callBotApi: fn },
    );
    assert.equal(result.errorType, "InputValidationError");
    assert.match(result.error, /startAt/);
    assert.equal(calls.length, 0);
  });

  test("unitId / startAt 欠落は InputValidationError(resolver も Apex も呼ばない)", async () => {
    for (const missingKey of ["unitId", "startAt"]) {
      const { fn, calls } = createCallBotApiMock();
      const resolver = createResolverMock();
      const input = { ...FULL_INPUT };
      delete input[missingKey];
      const result = await dispatchTool("create-viewing", input, {
        callBotApi: fn,
        resolveConnectContactId: resolver.fn,
      });
      assert.equal(result.errorType, "InputValidationError", `missing=${missingKey}`);
      assert.equal(calls.length, 0);
      assert.equal(resolver.calls.length, 0);
    }
  });

  test("予約成功(実 Apex 形状: reservationNumber / conflict / alternatives)の data を透過する", async () => {
    const apexData = {
      created: true,
      duplicate: false,
      conflict: false,
      reservationId: "a0AXX0000001AAA",
      reservationNumber: "VR-0061",
      date: "2026-08-11",
      startTime: "15:00",
      endTime: "15:30",
      status: "仮予約",
      alternatives: [],
    };
    const { fn } = createCallBotApiMock({
      status: 200,
      envelope: { success: true, data: apexData, error: null },
    });
    const result = await dispatchTool("create-viewing", FULL_INPUT, { callBotApi: fn });
    assert.deepEqual(result, { success: true, data: apexData });
  });

  test("Apex 呼び出しフェーズのタイムアウトは『予約済みの可能性・再実行しない』の構造化エラーで返す", async () => {
    const failing = async () => {
      const error = new Error("The operation was aborted due to timeout");
      error.name = "TimeoutError";
      error.salesforcePhase = "apexCall";
      throw error;
    };

    const result = await dispatchTool("create-viewing", FULL_INPUT, { callBotApi: failing });

    assert.equal(result.success, false);
    assert.equal(result.errorType, "TimeoutError");
    assert.match(result.error, /予約済みの可能性/);
    assert.match(result.error, /再実行しないでください/);
  });

  test("トークン取得フェーズのタイムアウト(予約前)は伝播させ汎用タイムアウト処理に任せる", async () => {
    const failing = async () => {
      const error = new Error("The operation was aborted due to timeout");
      error.name = "TimeoutError";
      throw error;
    };

    await assert.rejects(
      dispatchTool("create-viewing", FULL_INPUT, { callBotApi: failing }),
      (error) => error.name === "TimeoutError",
    );
  });

  test("create-viewing は残り時間が十分でもタイムアウトを再試行しない(書き込み系・二重予約防止)", async () => {
    const calls = [];
    const fn = async (...args) => {
      calls.push(args);
      const error = new Error("The operation was aborted due to timeout");
      error.name = "TimeoutError";
      throw error;
    };

    await assert.rejects(
      dispatchTool("create-viewing", FULL_INPUT, {
        callBotApi: fn,
        getRemainingTimeMs: () => 20000,
      }),
      (error) => error.name === "TimeoutError",
    );
    assert.equal(calls.length, 1);
  });
});

describe("dispatchTool: sms-otp(Phase 2 スタブ)", () => {
  test("Phase 2 で提供予定の旨を success:false で返す(Apex は呼ばない)", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool("sms-otp", { phoneE164: "+819012345678" }, { callBotApi: fn });
    assert.equal(result.success, false);
    assert.equal(result.errorType, "NotImplemented");
    assert.match(result.error, /Phase 2 で提供予定/);
    assert.equal(calls.length, 0);
  });

  test("スタブでも phoneE164 必須の契約を守る: 欠落時は InputValidationError", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool("sms-otp", {}, { callBotApi: fn });
    assert.equal(result.success, false);
    assert.equal(result.errorType, "InputValidationError");
    assert.match(result.error, /phoneE164/);
    assert.equal(calls.length, 0);
  });

  test("スタブでも E.164 形式でない phoneE164 は InputValidationError", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool("sms-otp", { phoneE164: "09012345678" }, { callBotApi: fn });
    assert.equal(result.errorType, "InputValidationError");
    assert.equal(calls.length, 0);
  });
});

describe("dispatchTool: エラーマッピング", () => {
  test("Apex 400(検証エラー)は SalesforceValidationError としてメッセージを透過する", async () => {
    const { fn } = createCallBotApiMock({
      status: 400,
      envelope: { success: false, data: null, error: "phoneE164 は必須です。" },
    });
    const result = await dispatchTool("identify", { phoneE164: "+819012345678" }, { callBotApi: fn });
    assert.deepEqual(result, {
      success: false,
      error: "phoneE164 は必須です。",
      errorType: "SalesforceValidationError",
    });
  });

  test("Apex 500 は SalesforceServerError", async () => {
    const { fn } = createCallBotApiMock({
      status: 500,
      envelope: { success: false, data: null, error: "内部エラーが発生しました(NullPointerException)" },
    });
    const result = await dispatchTool("identify", { phoneE164: "+819012345678" }, { callBotApi: fn });
    assert.equal(result.success, false);
    assert.equal(result.errorType, "SalesforceServerError");
    assert.match(result.error, /内部エラー/);
  });

  test("エンベロープに error が無い異常応答はステータス入りの既定メッセージ", async () => {
    const { fn } = createCallBotApiMock({ status: 401, envelope: [{ errorCode: "INVALID_SESSION_ID" }] });
    const result = await dispatchTool("identify", { phoneE164: "+819012345678" }, { callBotApi: fn });
    assert.equal(result.success, false);
    assert.equal(result.errorType, "SalesforceServerError");
    assert.match(result.error, /401/);
  });

  test("未知のツール名は UnknownTool(Apex は呼ばない)", async () => {
    const { fn, calls } = createCallBotApiMock();
    const result = await dispatchTool("delete-everything", {}, { callBotApi: fn });
    assert.equal(result.success, false);
    assert.equal(result.errorType, "UnknownTool");
    assert.match(result.error, /delete-everything/);
    assert.equal(calls.length, 0);
  });

  test("callBotApi の予期しない例外は握りつぶさず伝播する", async () => {
    const failing = async () => {
      throw new Error("network unreachable");
    };
    await assert.rejects(
      dispatchTool("identify", { phoneE164: "+819012345678" }, { callBotApi: failing }),
      /network unreachable/,
    );
  });
});

describe("dispatchTool: link-email", () => {
  test("phoneE164 + email を link-email として Apex に渡す", async () => {
    const { fn: callBotApi, calls } = createCallBotApiMock({
      status: 200,
      envelope: {
        success: true,
        data: { linked: true, contactId: "003XX0000001AAA", created: false, email: "okyaku@example.com" },
        error: null,
      },
    });
    const result = await dispatchTool(
      "link-email",
      { phoneE164: "+819011112222", email: "okyaku@example.com" },
      { callBotApi },
    );
    assert.equal(result.success, true);
    assert.equal(calls[0].action, "link-email");
    assert.deepEqual(calls[0].payload, { phoneE164: "+819011112222", email: "okyaku@example.com" });
  });
});
