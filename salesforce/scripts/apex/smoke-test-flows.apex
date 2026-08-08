// Flow スモークテスト(実行後に作成レコードを削除して原状復帰)
// 実行: cd salesforce && sf apex run --file scripts/apex/smoke-test-flows.apex

// --- ① 申込承認 → 契約下書き生成 + 部屋「申込中」 ---
Unit__c vacant = [SELECT Id, Status__c FROM Unit__c WHERE Status__c = '空室' AND RoomNumber__c = '202' AND Property__r.Name = 'グランメゾン中目黒' LIMIT 1];
Contact applicant = [SELECT Id FROM Contact WHERE LastName = '伊藤' LIMIT 1];
Account broker = [SELECT Id FROM Account WHERE Name = '駅前不動産仲介株式会社' LIMIT 1];
String prevStatus = vacant.Status__c;

Application__c app = new Application__c(Applicant__c = applicant.Id, Unit__c = vacant.Id, Broker__c = broker.Id, Status__c = '受付', AppliedDate__c = Date.today());
insert app;
app.Status__c = '承認';
update app;

List<LeaseContract__c> created = [SELECT Id FROM LeaseContract__c WHERE Unit__c = :vacant.Id AND Tenant__c = :applicant.Id AND Status__c = '申込'];
System.assertEquals(1, created.size(), '①申込承認Flow: 契約下書きが1件生成されること');
Unit__c afterUnit = [SELECT Status__c FROM Unit__c WHERE Id = :vacant.Id];
System.assertEquals('申込中', afterUnit.Status__c, '①申込承認Flow: 部屋が申込中になること');

// --- ② 緊急 Case → 緊急対応キュー割当 ---
Case urgent = new Case(Subject = '【smoke】ガス漏れの疑い', Priority = 'High', Channel__c = '電話', BotHandled__c = true);
insert urgent;
Case afterCase = [SELECT Owner.Name FROM Case WHERE Id = :urgent.Id];
System.assertEquals('緊急対応', afterCase.Owner.Name, '②緊急CaseFlow: 緊急対応キューに割当られること');

// --- ③ 解約 Case → 契約「解約予告」 ---
LeaseContract__c lease = [SELECT Id, Status__c FROM LeaseContract__c WHERE Status__c = '契約中' LIMIT 1];
String prevLeaseStatus = lease.Status__c;
Case cancel = new Case(Subject = '【smoke】解約希望', LeaseContract__c = lease.Id, Channel__c = 'チャット');
insert cancel;
LeaseContract__c afterLease = [SELECT Status__c FROM LeaseContract__c WHERE Id = :lease.Id];
System.assertEquals('解約予告', afterLease.Status__c, '③解約CaseFlow: 契約が解約予告になること');

// --- 原状復帰 ---
delete new List<SObject>{ urgent, cancel, created[0], app };
Unit__c revertUnit = new Unit__c(Id = vacant.Id, Status__c = prevStatus);
LeaseContract__c revertLease = new LeaseContract__c(Id = lease.Id, Status__c = prevLeaseStatus);
update new List<SObject>{ revertUnit, revertLease };

System.debug('=== FLOW SMOKE: ALL 3 PASSED (reverted) ===');
