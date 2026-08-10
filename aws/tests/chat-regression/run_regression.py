#!/usr/bin/env python3
"""実弾チャット回帰テストハーネス(Amazon Connect self-service bot)。

1 シナリオ = 1 チャットセッション(start_chat_contact + 参加者 WebSocket API)。
シナリオ定義は scenarios.json、実行方法・判定基準は README.md を参照。

判定:
- contains_any / contains_all / not_contains: bot 応答全文へのキーワード判定
- case_created_and_cleanup: SOQL で Case 実在確認 → 受付番号照合 → 削除 → COUNT()=0。
  削除は CreatedDate がテスト実行ウィンドウ内の Case に限定する(bot が受付番号を
  捏造して既存の実 Case と偶然一致しても、テスト開始前から存在する実データは削除しない)
- queue_is: describe_contact の QueueInfo で転送先キュー名を確認

終了コード: 全シナリオ PASS = 0 / それ以外 = 1
"""
import argparse
import asyncio
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import boto3
import websockets

HARNESS_DIR = Path(__file__).resolve().parent
REPO_ROOT = HARNESS_DIR.parents[2]
SALESFORCE_DIR = REPO_ROOT / "salesforce"
SF_TIMEOUT_SECONDS = 120

SUPPORTED_CONTENT_TYPES = [
    "text/plain",
    "text/markdown",
    "application/vnd.amazonaws.connect.message.interactive",
    "application/vnd.amazonaws.connect.message.interactive.response",
]


def load_suite(path):
    """scenarios.json を読み込んで (config, scenarios) を返す。"""
    with open(path, encoding="utf-8") as f:
        suite = json.load(f)
    return suite["config"], suite["scenarios"]


# ---------------------------------------------------------------------------
# チャットセッション実行
# ---------------------------------------------------------------------------


async def run_chat_scenario(cfg, scenario, connect, participant):
    """1 シナリオを実弾チャットで実行し、(contact_id, bot 応答リスト) を返す。

    セッションは正常・異常を問わず必ず切断する(disconnect + 必要なら stop_contact)。
    """
    r = connect.start_chat_contact(
        InstanceId=cfg["instance_id"],
        ContactFlowId=cfg["contact_flow_id"],
        ParticipantDetails={"DisplayName": f"chat-regression:{scenario['id']}"},
        SupportedMessagingContentTypes=SUPPORTED_CONTENT_TYPES,
    )
    contact_id = r["ContactId"]
    print(f"  ContactId: {contact_id}", flush=True)

    conn = participant.create_participant_connection(
        Type=["WEBSOCKET", "CONNECTION_CREDENTIALS"],
        ParticipantToken=r["ParticipantToken"],
    )
    connection_token = conn["ConnectionCredentials"]["ConnectionToken"]
    ws_url = conn["Websocket"]["Url"]

    bot_messages = []
    last_msg_time = {"t": time.monotonic()}
    msg_count = {"n": 0}

    async def reader(ws):
        async for raw in ws:
            try:
                outer = json.loads(raw)
                if outer.get("topic") != "aws/chat":
                    continue
                item = json.loads(outer["content"])
                if item.get("Type") != "MESSAGE":
                    continue
                who = item.get("ParticipantRole", "?")
                text = item.get("Content", "")
                ts = item.get("AbsoluteTime", "")[11:19]
                print(f"  [{ts}] {who}: {text[:400]}", flush=True)
                if who != "CUSTOMER":
                    bot_messages.append(text)
                    last_msg_time["t"] = time.monotonic()
                    msg_count["n"] += 1
            except (json.JSONDecodeError, KeyError):
                continue

    try:
        async with websockets.connect(ws_url, ping_interval=20) as ws:
            await ws.send(
                json.dumps({"topic": "aws/subscribe", "content": {"topics": ["aws/chat"]}})
            )
            reader_task = asyncio.create_task(reader(ws))

            async def send_and_wait(text, max_wait):
                base_count = msg_count["n"]
                print(f"  >>> SEND: {text}", flush=True)
                participant.send_message(
                    ConnectionToken=connection_token, ContentType="text/plain", Content=text
                )
                start = time.monotonic()
                while time.monotonic() - start < max_wait:
                    await asyncio.sleep(1)
                    got_new = msg_count["n"] > base_count
                    quiet = time.monotonic() - last_msg_time["t"] > cfg["quiet_seconds"]
                    if got_new and quiet:
                        return
                print("  (wait timeout — 次のステップへ進みます)", flush=True)

            await asyncio.sleep(cfg["initial_wait_seconds"])
            for step in scenario["steps"]:
                await send_and_wait(step["send"], step.get("max_wait", cfg["max_wait_seconds"]))
            reader_task.cancel()
    finally:
        try:
            participant.disconnect_participant(ConnectionToken=connection_token)
        except Exception as e:  # noqa: BLE001 - 切断失敗は stop_contact で救済
            print(f"  disconnect_participant error: {e}", flush=True)
        await asyncio.sleep(cfg["post_disconnect_wait_seconds"])
        try:
            c = connect.describe_contact(InstanceId=cfg["instance_id"], ContactId=contact_id)
            if not c["Contact"].get("DisconnectTimestamp"):
                connect.stop_contact(ContactId=contact_id, InstanceId=cfg["instance_id"])
                print("  stop_contact issued", flush=True)
        except Exception as e:  # noqa: BLE001 - 終了確認の失敗は報告のみ
            print(f"  describe/stop error: {e}", flush=True)

    return contact_id, bot_messages


# ---------------------------------------------------------------------------
# Salesforce(sf CLI)ヘルパ
# ---------------------------------------------------------------------------


def run_sf(cfg, args):
    """sf CLI を salesforce/ 配下で実行し、--json の result を返す。

    親環境の FORCE_COLOR(CI・エージェント環境で設定されがち)が有効だと
    sf が --json 出力にも ANSI カラーを混入させ json.loads が壊れるため、
    サブプロセスではカラーを明示的に無効化する。
    """
    cmd = ["sf", *args, "--target-org", cfg["target_org"], "--json"]
    env = {k: v for k, v in os.environ.items() if k != "FORCE_COLOR"}
    env["NO_COLOR"] = "1"
    proc = subprocess.run(
        cmd, cwd=SALESFORCE_DIR, capture_output=True, text=True, timeout=SF_TIMEOUT_SECONDS,
        env=env,
    )
    try:
        out = json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise RuntimeError(f"sf output parse error: {proc.stdout[:500]}") from e
    if out.get("status") != 0:
        raise RuntimeError(f"sf command failed: {json.dumps(out)[:500]}")
    return out["result"]


def sf_query(cfg, soql):
    return run_sf(cfg, ["data", "query", "-q", soql])["records"]


def sf_delete_case(cfg, case_id):
    run_sf(cfg, ["data", "delete", "record", "-s", "Case", "-i", case_id])


# ---------------------------------------------------------------------------
# 判定ロジック
# ---------------------------------------------------------------------------


def judge_keywords(assertion, transcript):
    kind = assertion["type"]
    keywords = assertion["keywords"]
    if kind == "contains_any":
        passed = any(k in transcript for k in keywords)
        return passed, f"contains_any {keywords}"
    if kind == "contains_all":
        passed = all(k in transcript for k in keywords)
        return passed, f"contains_all {keywords}"
    if kind == "not_contains":
        hits = [k for k in keywords if k in transcript]
        return not hits, f"not_contains {keywords}" + (f" (検出: {hits})" if hits else "")
    raise ValueError(f"unknown keyword assertion: {kind}")


# 受付番号の形式: BotCaseService.generateReceiptNumber = 'R' + yyyyMMdd + '-' + CaseNumber 由来 suffix
RECEIPT_NUMBER_PATTERN = re.compile(r"R\d{8}-\d+")

# 実データ保護: ローカル時計と Salesforce サーバ時刻のずれを吸収する安全マージン(秒)
WINDOW_SKEW_MARGIN_SECONDS = 120


def parse_salesforce_datetime(value):
    """Salesforce の datetime 文字列(例: 2026-08-10T07:58:31.000+0000)を aware datetime にする。

    解析不能・非文字列は None を返す。
    """
    if not isinstance(value, str):
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%dT%H:%M:%S.%f%z")
    except ValueError:
        return None


def is_created_within_window(created_date, window_start):
    """CreatedDate がテスト実行ウィンドウ内(window_start 以降)かを判定する。

    解析不能は False(=削除しない安全側)。
    """
    created = parse_salesforce_datetime(created_date)
    if created is None:
        return False
    return created >= window_start


def split_cases_by_window(records, window_start):
    """Case レコードを(ウィンドウ内=削除候補, ウィンドウ外=保護)の新リスト 2 本に分割する。"""
    in_window = [
        r for r in records if is_created_within_window(r.get("CreatedDate"), window_start)
    ]
    out_of_window = [
        r for r in records if not is_created_within_window(r.get("CreatedDate"), window_start)
    ]
    return in_window, out_of_window


def judge_case_created_and_cleanup(cfg, assertion, contact_id, transcript, window_start):
    """応答中の受付番号を抽出 → ReceiptNumber__c ベースの SOQL で Case 実在確認 → 削除 → COUNT()=0。

    照合の主キーは受付番号(ReceiptNumber__c)。ConnectContactId__c はセッション解決失敗時
    null になり得るため判定には使わず、取りこぼし Case の teardown 用フォールバックにのみ使う。

    実データ保護: 削除・判定の対象は「CreatedDate がテスト実行ウィンドウ内
    (シナリオ開始時刻 - 時計ずれマージン以降)」の Case に限定する。bot が受付番号を
    捏造して既存の実 Case と一致した場合、その Case は削除せず報告のみ行い FAIL とする。
    """
    expected = assertion.get("expected_cases", 1)
    safe_window_start = window_start - timedelta(seconds=WINDOW_SKEW_MARGIN_SECONDS)
    receipts = sorted(set(RECEIPT_NUMBER_PATTERN.findall(transcript)))
    details = [f"応答中の受付番号: {receipts if receipts else 'なし'}"]

    records = []
    if receipts:
        in_clause = ", ".join(f"'{rn}'" for rn in receipts)
        records = sf_query(
            cfg,
            "SELECT Id, ReceiptNumber__c, Subject, ConnectContactId__c, CreatedDate FROM Case "
            f"WHERE ReceiptNumber__c IN ({in_clause})",
        )
    matched, protected = split_cases_by_window(records, safe_window_start)
    for r in protected:
        details.append(
            "実データ保護: 受付番号一致だがテスト実行ウィンドウ外のため削除しません "
            f"(Id={r['Id']}, CreatedDate={r.get('CreatedDate')})"
        )
    details.append(f"受付番号一致 Case(ウィンドウ内){len(matched)} 件 (期待 {expected} 件)")
    passed = bool(receipts) and len(matched) == expected and not protected

    # teardown: 受付番号一致分 + ContactId 紐付き分(取りこぼし)のウィンドウ内 Case を必ず削除する
    fallback = sf_query(
        cfg,
        "SELECT Id, ReceiptNumber__c, CreatedDate FROM Case "
        f"WHERE ConnectContactId__c = '{contact_id}'",
    )
    fallback_in_window, fallback_protected = split_cases_by_window(fallback, safe_window_start)
    for r in fallback_protected:
        details.append(
            "実データ保護: ContactId 紐付きだがテスト実行ウィンドウ外のため削除しません "
            f"(Id={r['Id']}, CreatedDate={r.get('CreatedDate')})"
        )
    to_delete = {r["Id"]: r for r in matched}
    for r in fallback_in_window:
        if r["Id"] not in to_delete:
            details.append(f"取りこぼし Case(ContactId 紐付き・受付番号不一致): {r.get('ReceiptNumber__c')}")
            to_delete[r["Id"]] = r
    for case_id in to_delete:
        sf_delete_case(cfg, case_id)

    where_parts = [f"ConnectContactId__c = '{contact_id}'"]
    if receipts:
        in_clause = ", ".join(f"'{rn}'" for rn in receipts)
        where_parts.append(f"ReceiptNumber__c IN ({in_clause})")
    window_literal = safe_window_start.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    count_rows = sf_query(
        cfg,
        f"SELECT COUNT(Id) total FROM Case WHERE ({' OR '.join(where_parts)}) "
        f"AND CreatedDate >= {window_literal}",
    )
    remaining = count_rows[0].get("total", -1)
    details.append(f"削除後 COUNT()={remaining}(ウィンドウ内)")
    if remaining != 0:
        passed = False
    return passed, " / ".join(details)


def judge_queue_is(cfg, assertion, contact_id, connect):
    contact = connect.describe_contact(InstanceId=cfg["instance_id"], ContactId=contact_id)[
        "Contact"
    ]
    queue_info = contact.get("QueueInfo")
    if not queue_info:
        return False, "QueueInfo なし(キュー転送されていない)"
    queue = connect.describe_queue(InstanceId=cfg["instance_id"], QueueId=queue_info["Id"])
    actual = queue["Queue"]["Name"]
    expected = assertion["expected_queue"]
    return actual == expected, f"転送先キュー: {actual} (期待: {expected})"


def judge_scenario(cfg, scenario, contact_id, bot_messages, connect, window_start):
    """シナリオの全 assertion を評価し、(passed, [(desc, ok, detail), ...]) を返す。

    window_start: シナリオ開始時刻(UTC aware)。Case 削除の実データ保護ウィンドウに使う。
    """
    transcript = "\n".join(bot_messages)
    results = []
    for assertion in scenario["assertions"]:
        kind = assertion["type"]
        try:
            if kind in ("contains_any", "contains_all", "not_contains"):
                ok, detail = judge_keywords(assertion, transcript)
            elif kind == "case_created_and_cleanup":
                ok, detail = judge_case_created_and_cleanup(
                    cfg, assertion, contact_id, transcript, window_start
                )
            elif kind == "queue_is":
                ok, detail = judge_queue_is(cfg, assertion, contact_id, connect)
            else:
                ok, detail = False, f"unknown assertion type: {kind}"
        except Exception as e:  # noqa: BLE001 - 判定失敗はシナリオ FAIL として記録
            ok, detail = False, f"判定エラー: {e}"
        results.append((kind, ok, detail))
    return all(ok for _, ok, _ in results), results


# ---------------------------------------------------------------------------
# エントリポイント
# ---------------------------------------------------------------------------


def main():
    parser = argparse.ArgumentParser(description="実弾チャット回帰テスト")
    parser.add_argument(
        "--scenarios", default=str(HARNESS_DIR / "scenarios.json"), help="シナリオ定義 JSON"
    )
    parser.add_argument("--only", action="append", help="実行するシナリオ ID(複数指定可)")
    parser.add_argument("--list", action="store_true", help="シナリオ一覧を表示して終了")
    args = parser.parse_args()

    cfg, scenarios = load_suite(args.scenarios)
    if args.list:
        for s in scenarios:
            print(f"{s['id']}: {s['name']}")
        return 0
    if args.only:
        unknown = set(args.only) - {s["id"] for s in scenarios}
        if unknown:
            print(f"unknown scenario id: {sorted(unknown)}", file=sys.stderr)
            return 1
        scenarios = [s for s in scenarios if s["id"] in args.only]

    session = boto3.Session(profile_name=cfg["aws_profile"], region_name=cfg["region"])
    connect = session.client("connect")
    participant = session.client("connectparticipant")

    summary = []
    for scenario in scenarios:
        print(f"\n===== {scenario['id']}: {scenario['name']} =====", flush=True)
        window_start = datetime.now(timezone.utc)
        contact_id, bot_messages = asyncio.run(
            run_chat_scenario(cfg, scenario, connect, participant)
        )
        passed, results = judge_scenario(
            cfg, scenario, contact_id, bot_messages, connect, window_start
        )
        for kind, ok, detail in results:
            print(f"  [{'PASS' if ok else 'FAIL'}] {kind}: {detail}", flush=True)
        summary.append((scenario["id"], passed, contact_id))

    print("\n===== SUMMARY =====")
    for scenario_id, passed, contact_id in summary:
        print(f"{'PASS' if passed else 'FAIL'}  {scenario_id}  (ContactId: {contact_id})")
    all_passed = all(passed for _, passed, _ in summary)
    print(f"\nRESULT: {'ALL PASS' if all_passed else 'FAILED'}")
    return 0 if all_passed else 1


if __name__ == "__main__":
    sys.exit(main())
