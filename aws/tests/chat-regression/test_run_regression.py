"""run_regression.py の Case 削除安全化(CreatedDate ウィンドウ照合)の単体テスト。

対象: 受付番号捏造時に実データ(テスト実行前から存在する Case)を誤削除しないための
純関数群。実行: scratchpad venv の python -m unittest(boto3 / websockets が必要)。
"""
import unittest
from datetime import datetime, timedelta, timezone

from run_regression import (
    is_created_within_window,
    parse_salesforce_datetime,
    split_cases_by_window,
)


class TestParseSalesforceDatetime(unittest.TestCase):
    def test_parses_salesforce_created_date_format(self):
        # Arrange: Salesforce SOQL の CreatedDate 実形式
        value = "2026-08-10T07:58:31.000+0000"

        # Act
        parsed = parse_salesforce_datetime(value)

        # Assert
        self.assertEqual(
            parsed, datetime(2026, 8, 10, 7, 58, 31, tzinfo=timezone.utc)
        )

    def test_returns_none_for_garbage_and_non_string(self):
        for value in ["not-a-date", "", None, 12345]:
            with self.subTest(value=value):
                self.assertIsNone(parse_salesforce_datetime(value))


class TestIsCreatedWithinWindow(unittest.TestCase):
    def setUp(self):
        self.window_start = datetime(2026, 8, 10, 7, 0, 0, tzinfo=timezone.utc)

    def test_true_when_created_after_window_start(self):
        created = "2026-08-10T07:30:00.000+0000"
        self.assertTrue(is_created_within_window(created, self.window_start))

    def test_false_when_created_before_window_start(self):
        # テスト開始前から存在する実データは削除対象にしない
        created = "2026-08-09T23:59:59.000+0000"
        self.assertFalse(is_created_within_window(created, self.window_start))

    def test_false_when_created_date_is_unparseable(self):
        # 解析不能は安全側(削除しない)
        self.assertFalse(is_created_within_window(None, self.window_start))
        self.assertFalse(is_created_within_window("garbage", self.window_start))


class TestSplitCasesByWindow(unittest.TestCase):
    def test_splits_records_and_does_not_mutate_input(self):
        # Arrange
        window_start = datetime(2026, 8, 10, 7, 0, 0, tzinfo=timezone.utc)
        in_rec = {"Id": "500A", "CreatedDate": "2026-08-10T07:05:00.000+0000"}
        old_rec = {"Id": "500B", "CreatedDate": "2026-08-01T00:00:00.000+0000"}
        broken_rec = {"Id": "500C", "CreatedDate": None}
        records = [in_rec, old_rec, broken_rec]

        # Act
        in_window, out_of_window = split_cases_by_window(records, window_start)

        # Assert: ウィンドウ内のみ削除候補、それ以外(解析不能含む)は保護
        self.assertEqual([r["Id"] for r in in_window], ["500A"])
        self.assertEqual([r["Id"] for r in out_of_window], ["500B", "500C"])
        self.assertEqual(len(records), 3)  # 入力は変更しない


if __name__ == "__main__":
    unittest.main()
