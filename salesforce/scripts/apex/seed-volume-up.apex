// seed-volume-up.apex
// Case のボリュームアップ(90 → 200 件超)。
// - RT / チャネル / ボット対応 / エスカレーション / クローズの分散は従来比率を維持
// - Priority 'High' は 5% 以下(緊急対応キュー割当 Flow の発火を最小限に)
// - ReceiptNumber__c は既存最大値から連番で採番
// 実行: sf apex run --file scripts/apex/seed-volume-up.apex -o connect-poc

// ---------- 参照データ ----------
Map<String, Id> rtByDevName = new Map<String, Id>();
for (RecordType rt : [SELECT Id, DeveloperName FROM RecordType WHERE SobjectType = 'Case']) {
    rtByDevName.put(rt.DeveloperName, rt.Id);
}

// ReceiptNumber の既存最大値を取得して連番開始位置を決める
Integer receiptSeq = 0;
for (Case c : [SELECT ReceiptNumber__c FROM Case
               WHERE ReceiptNumber__c != null ORDER BY ReceiptNumber__c DESC LIMIT 1]) {
    receiptSeq = Integer.valueOf(c.ReceiptNumber__c.removeStart('R-'));
}
System.debug('ReceiptNumber start: ' + receiptSeq);

// 契約(入居者・部屋との紐付け用)
List<LeaseContract__c> contracts = [
    SELECT Id, Tenant__c, Unit__c FROM LeaseContract__c
    WHERE Status__c IN ('契約中', '更新手続中', '解約予告') AND Tenant__c != null LIMIT 40];

// ---------- 件名プール(RT ごと) ----------
Map<String, List<String>> subjectsByRt = new Map<String, List<String>>{
    'Repair' => new List<String>{
        '給湯器からお湯が出ない', 'エアコンの効きが悪い', '水道の蛇口から水漏れ',
        '換気扇から異音がする', 'トイレの水が止まらない', '網戸の破損について',
        'インターホンが鳴らない', '浴室乾燥機が動かない'},
    'Rent' => new List<String>{
        '家賃の引き落とし日について', '今月の家賃支払いが遅れる連絡', '振込先口座の確認',
        '家賃の二重払いについて', '共益費の内訳について', '口座変更の手続きについて'},
    'ContractChange' => new List<String>{
        '更新手続きの書類について', '解約予告の連絡', '更新料の金額確認',
        '契約者名義の変更について', '同居人追加の相談', '更新時の火災保険について'},
    'Complaint' => new List<String>{
        '上階の騒音について', 'ゴミ置き場のマナーについて', '共用部の照明が切れている',
        '駐輪場の放置自転車について', '隣室のタバコの臭いについて', '廊下の私物放置について'},
    'BrokerInquiry' => new List<String>{
        '空室確認(物確)', '内見希望の連絡', '広告掲載条件の確認',
        '鍵の貸出方法について', '申込書の送付先確認', 'AD(広告料)の確認'},
    'KeyAccess' => new List<String>{
        '鍵を紛失してしまった', '入居時の鍵の受け渡しについて', 'オートロックの暗証番号について',
        '退去時の鍵返却について', 'スペアキー作成の可否'},
    'Other' => new List<String>{
        'インターネット回線について', '駐車場の空き状況について', '町内会費について',
        '郵便受けの開け方について', 'ペット飼育の相談', '駐輪場の利用登録について'}
};

// ---------- 分散設計(合計 115 件) ----------
// RT 別件数: 修繕 26 / 家賃 18 / 更新・解約 17 / クレーム 15 / 物確・内見 16 / 鍵・入退室 12 / その他 11
List<String> rtPlan = new List<String>();
for (Integer i = 0; i < 26; i++) rtPlan.add('Repair');
for (Integer i = 0; i < 18; i++) rtPlan.add('Rent');
for (Integer i = 0; i < 17; i++) rtPlan.add('ContractChange');
for (Integer i = 0; i < 15; i++) rtPlan.add('Complaint');
for (Integer i = 0; i < 16; i++) rtPlan.add('BrokerInquiry');
for (Integer i = 0; i < 12; i++) rtPlan.add('KeyAccess');
for (Integer i = 0; i < 11; i++) rtPlan.add('Other');

List<Case> newCases = new List<Case>();
Integer highCount = 0;
for (Integer i = 0; i < rtPlan.size(); i++) {
    String rtDev = rtPlan[i];
    List<String> pool = subjectsByRt.get(rtDev);

    // チャネル: 電話 ~45% / チャット ~40% / その他 ~5% / 未設定 ~10%(従来比率を踏襲)
    String channel;
    Integer cm = Math.mod(i, 20);
    if (cm < 9) channel = '電話';
    else if (cm < 17) channel = 'チャット';
    else if (cm == 17) channel = 'その他';
    else channel = null;
    String origin = (channel == '電話') ? 'Phone' : (channel == 'チャット' ? 'Web' : 'Email');

    // ボット対応: 約半数が BotHandled、うち約 1/4 が有人エスカレーション(従来 15:11:4 を踏襲)
    Boolean bot = Math.mod(i, 2) == 0;
    Boolean escalated = bot && Math.mod(i, 8) == 0;

    // ステータス: 約 65% Closed / 35% New
    Boolean isClosed = Math.mod(i, 20) < 13;

    // Priority: High は 5 件のみ(4.3%)。残りは Medium 35% / Low 60%
    String priority;
    if (highCount < 5 && Math.mod(i, 23) == 11) { priority = 'High'; highCount++; }
    else if (Math.mod(i, 20) < 7) priority = 'Medium';
    else priority = 'Low';

    receiptSeq++;
    Case c = new Case(
        RecordTypeId = rtByDevName.get(rtDev),
        Subject = pool[Math.mod(i, pool.size())],
        Description = '自動投入されたサンプル問い合わせです。',
        Status = (isClosed ? 'Closed' : 'New'),
        Priority = priority,
        Origin = origin,
        Channel__c = channel,
        BotHandled__c = bot,
        EscalatedToHuman__c = escalated,
        ReceiptNumber__c = 'R-' + String.valueOf(receiptSeq).leftPad(8, '0')
    );
    // 入居者系の問い合わせ(修繕/家賃/更新・解約/鍵)は契約・部屋・入居者に紐付け
    if (rtDev == 'Repair' || rtDev == 'Rent' || rtDev == 'ContractChange' || rtDev == 'KeyAccess') {
        LeaseContract__c lc = contracts[Math.mod(i * 7, contracts.size())];
        c.ContactId = lc.Tenant__c;
        c.LeaseContract__c = lc.Id;
        c.Unit__c = lc.Unit__c;
    }
    newCases.add(c);
}
insert newCases;
System.debug('Cases inserted: ' + newCases.size() + ' (High priority: ' + highCount + ')');
System.debug('=== seed-volume-up 完了 ===');
