// 公司詳情頁：一比一對應 mobile/src/pages/company-detail/company-detail.vue。
// 支援以公司組（groupId）或單一公司（id）進入，頂部分類分頁（香港公司｜內地公司｜牌照）切換檢視與操作。
import 'dart:async';
import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';
import '../../business/company_editor.dart';
import '../../business/due_date.dart';
import '../../business/num_text.dart';
import '../../business/page_show.dart';
import '../../business/plate_chip.dart';
import '../../core/api.dart';
import '../../core/js.dart';
import '../../core/session.dart';
import '../../core/wording.dart';
import '../../shell/nav_bar.dart';
import '../../ui/base.dart';
import '../../ui/dialogs.dart';
import '../../ui/pickers.dart';
import '../../ui/toast.dart';
import '../../ui/tokens.dart';
import '../companies/companies_logic.dart';
import '../companies/companies_page.dart';
import '../plate_detail/plate_detail_logic.dart' show at, listOf;
import '../plate_detail/plate_detail_widgets.dart' show Blk, Blocks;

class CompanyDetailPage extends StatefulWidget {
  const CompanyDetailPage({super.key, this.query = const {}});
  final Map<String, String> query;
  @override
  State<CompanyDetailPage> createState() => CompanyDetailPageState();
}

class CompanyDetailPageState extends State<CompanyDetailPage> with PageShow {
  bool get selfManagedMode => isSelfManaged();
  Map data = const {'groups': [], 'ungrouped': []};
  List<dynamic> pending = [];
  Map<String, List<dynamic>> filingsMap = {};
  bool loaded = false;
  String activeTab = '';
  late bool editing = widget.query['edit'] == '1';
  bool deleting = false;
  String completing = '';
  Map<String, String>? lastCompleted;

  String get targetGroupId => widget.query['groupId'] ?? '';
  String get targetCompanyId => widget.query['id'] ?? '';

  @override
  String get showPath => '/company-detail';

  @override
  void onShow() => unawaited(load());

  void _set(VoidCallback fn) {
    if (mounted) setState(fn);
  }

  void toast(String text) {
    if (mounted) showToast(context, text);
  }

  ({List<Map> members, List<dynamic> deadlines, List<dynamic> undated, List<dynamic> plates}) get _contextGroup {
    final groups = listOf(data['groups']).whereType<Map>().toList();
    if (targetGroupId.isNotEmpty) {
      for (final g in groups) {
        if (jsString(g['id']) == targetGroupId) {
          return (
            members: [...listOf(g['offshore']), ...listOf(g['mainland'])].whereType<Map>().toList(),
            deadlines: listOf(g['deadlines']),
            undated: listOf(g['undated']),
            plates: listOf(g['plates']),
          );
        }
      }
    }
    if (targetCompanyId.isNotEmpty) {
      for (final g in groups) {
        final members = [...listOf(g['offshore']), ...listOf(g['mainland'])].whereType<Map>().toList();
        if (members.any((c) => jsString(c['id']) == targetCompanyId)) {
          return (members: members, deadlines: listOf(g['deadlines']), undated: listOf(g['undated']), plates: listOf(g['plates']));
        }
      }
      for (final c in listOf(data['ungrouped']).whereType<Map>()) {
        if (jsString(c['id']) == targetCompanyId) {
          return (members: [c], deadlines: listOf(c['deadlines']), undated: listOf(c['undated']), plates: const []);
        }
      }
    }
    return (members: const [], deadlines: const [], undated: const [], plates: const []);
  }

  List<(String, String)> _tabsOf(({List<Map> members, List<dynamic> deadlines, List<dynamic> undated, List<dynamic> plates}) ctx) {
    final items = <(String, String)>[
      for (final c in ctx.members)
        (
          jsString(c['id']),
          c['jurisdiction'] == '香港' && c['companyType'] == '無限公司' ? '香港無限公司' : '${jsString(c['jurisdiction'])}公司',
        ),
    ];
    if (ctx.plates.isNotEmpty) items.add(('plates', '牌照 (${ctx.plates.length})'));
    return items;
  }

  String _resolveTab(List<(String, String)> tabs) {
    if (tabs.isEmpty) return '';
    if (activeTab.isNotEmpty && tabs.any((t) => t.$1 == activeTab)) return activeTab;
    if (targetCompanyId.isNotEmpty && tabs.any((t) => t.$1 == targetCompanyId)) return targetCompanyId;
    return tabs.first.$1;
  }

  bool isPending(Object? type, Object? id, [String? field]) => isPendingIn(pending, type, id, field);

  Future<void> load() async {
    if (getUser() == null) {
      unawaited(context.push('/login'));
      return;
    }
    try {
      final result = await api('/my/companies');
      _set(() => data = result is Map ? result : const {});
      api('/my/pending').then((list) => _set(() => pending = listOf(list)), onError: (_) => _set(() => pending = []));
      api('/my/filings').then(
        (list) => _set(() => filingsMap = {for (final item in listOf(list)) jsString(at(item, 'companyId')): listOf(at(item, 'periods'))}),
        onError: (_) {},
      );
    } catch (e) {
      toast(e is ApiError ? e.message : '$e');
    } finally {
      _set(() => loaded = true);
    }
  }

  Future<void> onSaved() async {
    _set(() => editing = false);
    await load();
  }

  Future<void> deleteCompany(Map company) async {
    if (deleting) return;
    final id = jsString(company['id']);
    final label = truthy(company['name']) ? jsString(company['name']) : (truthy(company['nameEn']) ? jsString(company['nameEn']) : '這間公司');
    final r = await ask(context, title: '確定刪除這間公司？', msg: '公司「$label」及相關到期與報帳記錄會即時刪除，不能復原。', ok: '刪除', cancel: '取消', danger: true);
    if (r != 'confirm' || !mounted) return;
    _set(() => deleting = true);
    try {
      await api('/my/companies/${Uri.encodeComponent(id)}', 'DELETE');
      if (!mounted) return;
      final nav = Navigator.of(context, rootNavigator: true);
      context.go('/companies');
      Timer(const Duration(milliseconds: 200), () {
        if (nav.mounted) showToast(nav.context, '已刪除公司');
      });
    } catch (e) {
      toast(e is ApiError ? e.message : '$e');
    } finally {
      _set(() => deleting = false);
    }
  }

  Future<void> fillDate(Map d) async {
    final date = await showDatePicker(context);
    if (!truthy(date)) return;
    try {
      await api('/my/dates', 'PUT', {'ownerType': d['ownerType'], 'ownerId': d['ownerId'], 'code': d['code'], 'expiresOn': date});
      await load();
      toast(selfManagedMode ? '已記錄，到期前會提醒你' : '已記錄，顧問會再核對');
    } catch (e) {
      toast(e is ApiError ? e.message : '$e');
    }
  }

  Future<void> saveDate(Map d) async {
    final date = await showDatePicker(context, value: d['dueOn'] is String ? d['dueOn'] as String : null);
    if (!truthy(date) || date == d['dueOn']) return;
    try {
      await api('/my/dates', 'PUT', {'ownerType': d['ownerType'], 'ownerId': d['ownerId'], 'code': d['code'], 'expiresOn': date});
      await load();
      toast(forMode('到期日已更新，顧問會再核對', '到期日已更新'));
    } catch (e) {
      toast(e is ApiError ? e.message : '$e');
    }
  }

  Future<void> markDone(String companyId, Map d) async {
    final code = jsString(d['code']);
    final period = jsString(d['period']);
    final name = jsString(d['name']);
    if (completing.isNotEmpty || period.isEmpty) return;
    final res = await ask(
      context,
      title: '確認已辦好？',
      msg: '確認 $period 年度的「$name」已辦好？標記後下次提醒會自動順延至下一期。',
      ok: '確認已辦好',
      cancel: '取消',
    );
    if (res != 'confirm') return;
    _set(() => completing = code);
    try {
      await api('/my/companies/$companyId/completions', 'POST', {'code': code, 'period': period});
      _set(() => lastCompleted = {'companyId': companyId, 'code': code, 'period': period, 'name': name});
      await load();
      toast('已標記辦好，已順延至下一期');
    } catch (e) {
      toast(e is ApiError ? e.message : '$e');
    } finally {
      _set(() => completing = '');
    }
  }

  Future<void> undoDone() async {
    final item = lastCompleted;
    if (item == null || completing.isNotEmpty) return;
    _set(() => completing = item['code']!);
    try {
      await api('/my/companies/${item['companyId']}/completions', 'DELETE', {'code': item['code'], 'period': item['period']});
      _set(() => lastCompleted = null);
      await load();
      toast('已撤銷標記');
    } catch (e) {
      toast(e is ApiError ? e.message : '$e');
    } finally {
      _set(() => completing = '');
    }
  }

  Widget _jurBadge(Map c) {
    final cn = c['jurisdiction'] == '內地';
    final label = c['jurisdiction'] == '香港' && c['companyType'] == '無限公司' ? '香港無限公司' : '${jsString(c['jurisdiction'])}公司';
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(color: cn ? C.activeBg : C.jadeSoft, borderRadius: BorderRadius.circular(99)),
      child: Text(label, style: ts(Fs.cap, weight: w700, color: cn ? C.active : C.jade, height: 18 / Fs.cap)),
    );
  }

  Widget _deadlineRow(String companyId, Map d, {bool isLast = false}) {
    final editable = truthy(d['editable']);
    final selfCompletable = truthy(d['selfCompletable']);
    final code = jsString(d['code']);
    final prog = d['inProgress'] is Map ? d['inProgress'] as Map : null;
    final due = DueDate(
      date: d['dueOn'] is String ? d['dueOn'] as String : '',
      days: d['daysLeft'] is num ? (d['daysLeft'] as num).toInt() : null,
      level: prog != null ? 'muted' : (d['level'] is String ? d['level'] as String : ''),
    );
    final detailText = code == 'hk_nar1'
        ? '${truthy(d['detail']) ? '${jsString(d['detail'])} · ' : ''}依成立日期自動推算'
        : (truthy(d['detail']) ? jsString(d['detail']) : '');
    final progPrefix = forMode('顧問代辦中', '代辦中');
    final progTone = prog != null && prog['kind'] == 'work_order' && prog['status'] == '需要你提供資料' ? Tone.amber : Tone.blue;
    final progLabel = prog == null
        ? ''
        : prog['kind'] == 'work_order'
            ? (() {
                final detail = prog['status'] == '需要你提供資料' ? '等你補件' : clientStage(prog['stage']);
                return detail.isNotEmpty ? '$progPrefix · $detail' : progPrefix;
              })()
            : progPrefix;
    final progNote = prog != null && prog['kind'] == 'light' && truthy(prog['note']) ? jsString(prog['note']).trim() : '';
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 10),
      decoration: isLast ? null : const BoxDecoration(border: Border(bottom: BorderSide(color: C.rule))),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Wrap(spacing: 6, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
              Text(jsString(d['name']), style: ts(Fs.h, weight: w700, height: 1.4)),
              if (progLabel.isNotEmpty)
                GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: prog?['kind'] == 'work_order' && truthy(prog?['requestId']) ? () => context.push('/request-detail?id=${Uri.encodeQueryComponent(jsString(prog!['requestId']))}') : null,
                  child: Pill(progLabel, tone: progTone),
                )
              else if (showSelfTag(d))
                const Who(selfHandled),
            ]),
            if (progNote.isNotEmpty) Subtle('進度：$progNote'),
            if (detailText.isNotEmpty) Subtle(detailText),
            if (isPending(d['ownerType'], d['ownerId'], 'date:$code'))
              const Padding(padding: EdgeInsets.only(top: 4), child: Align(alignment: Alignment.centerLeft, widthFactor: 1, child: Pill('已修改，待核對', tone: Tone.amber))),
          ]),
        ),
        const SizedBox(width: 12),
        if (editable)
          GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => saveDate(d),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              due,
              const SizedBox(width: 8),
              Text('修改', style: ts(Fs.body, weight: w700, color: C.jade)),
            ]),
          )
        else if (selfCompletable)
          Row(mainAxisSize: MainAxisSize.min, children: [
            due,
            const SizedBox(width: 8),
            Btn(completing == code ? '處理中…' : '已辦好', kind: BtnKind.small, enabled: completing != code, onTap: () => markDone(companyId, d)),
          ])
        else
          due,
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ctx = _contextGroup;
    final tabs = _tabsOf(ctx);
    final currentTab = _resolveTab(tabs);
    Map? currentCompany;
    for (final m in ctx.members) {
      if (jsString(m['id']) == currentTab) {
        currentCompany = m;
        break;
      }
    }
    final cid = currentCompany != null ? jsString(currentCompany['id']) : '';
    final deadlines = currentCompany != null ? ctx.deadlines.where((d) => jsString(at(d, 'ownerId')) == cid).toList() : const [];
    final undated = currentCompany != null ? ctx.undated.where((d) => jsString(at(d, 'ownerId')) == cid).toList() : const [];
    final filings = cid.isNotEmpty ? (filingsMap[cid] ?? const []) : const [];

    return AppPage(
      title: '公司詳情',
      child: PageBody(children: [
        if (loaded && tabs.isEmpty)
          CardBox(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
            child: Text('找不到這組公司的資料。', textAlign: TextAlign.center, style: ts(Fs.body, color: C.ink3)),
          )
        else if (tabs.isNotEmpty)
          Blocks([
            if (tabs.length > 1)
              Blk(
                Segmented<String>(
                  options: tabs,
                  value: currentTab,
                  onChanged: (next) => _set(() {
                    activeTab = next;
                    editing = false;
                  }),
                ),
                bottom: 14,
              ),
            if (currentCompany != null) ...[
              Blk(
                CardBox(
                  margin: EdgeInsets.zero,
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                      _jurBadge(currentCompany),
                      Pill(
                        truthy(currentCompany['status']) ? jsString(currentCompany['status']) : '存續',
                        tone: currentCompany['status'] == '已註銷'
                            ? Tone.gray
                            : currentCompany['status'] != '存續' && truthy(currentCompany['status'])
                                ? Tone.amber
                                : Tone.green,
                      ),
                    ]),
                    const SizedBox(height: 8),
                    PageTitle(truthy(currentCompany['name']) ? jsString(currentCompany['name']) : (truthy(currentCompany['nameEn']) ? jsString(currentCompany['nameEn']) : '未命名公司')),
                    if (currentCompany['jurisdiction'] == '香港' && truthy(currentCompany['name']) && truthy(currentCompany['nameEn']))
                      Subtle(jsString(currentCompany['nameEn']))
                    else if (currentCompany['jurisdiction'] == '香港' && currentCompany['companyType'] != '無限公司' && !truthy(currentCompany['nameEn']))
                      Text('未填英文名稱', style: ts(Fs.meta, color: C.due)),
                    if (isPending('company', currentCompany['id']))
                      const Padding(padding: EdgeInsets.only(top: 6), child: Align(alignment: Alignment.centerLeft, widthFactor: 1, child: Pill('已修改，待核對', tone: Tone.amber))),
                    if (!editing) ...[
                      const SizedBox(height: 10),
                      Kv([
                        (regLabel(currentCompany), Text(truthy(currentCompany['registrationNo']) ? jsString(currentCompany['registrationNo']) : '未填寫', style: numStyle(ts(Fs.body, color: C.ink)))),
                        if (currentCompany['jurisdiction'] == '香港' && currentCompany['companyType'] != '無限公司')
                          ('公司編號（CR）', Text(truthy(currentCompany['companyNumber']) ? jsString(currentCompany['companyNumber']) : '未填寫', style: numStyle(ts(Fs.body, color: C.ink)))),
                        ('成立日期', Text(truthy(currentCompany['incorporatedOn']) ? jsString(currentCompany['incorporatedOn']) : '未填寫', style: numStyle(ts(Fs.body, color: C.ink)))),
                        if (currentCompany['jurisdiction'] == '內地')
                          ('納稅人類型', Text(truthy(currentCompany['taxpayerType']) ? jsString(currentCompany['taxpayerType']) : '未填寫', style: ts(Fs.body, color: C.ink))),
                      ]),
                      const SizedBox(height: 14),
                      Row(children: [
                        Expanded(child: Btn('修改公司資料', kind: BtnKind.small, solid: true, expand: true, onTap: () => _set(() => editing = true))),
                        if (!selfManagedMode) ...[
                          const SizedBox(width: 8),
                          Expanded(child: Btn('委託內容', kind: BtnKind.small, expand: true, onTap: () => context.push('/scope?id=${Uri.encodeQueryComponent(cid)}'))),
                        ],
                      ]),
                    ] else ...[
                      const SizedBox(height: 10),
                      (CompaniesPage.editor ?? CompanyEditor.builder)(context, currentCompany, () => _set(() => editing = false), onSaved),
                    ],
                  ]),
                ),
                bottom: 12,
              ),
              Blk(
                CardBox(
                  margin: EdgeInsets.zero,
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    const SectionTitle('公司事項', bare: true),
                    const SizedBox(height: 4),
                    if (deadlines.isNotEmpty)
                      for (var i = 0; i < deadlines.length; i++) _deadlineRow(cid, deadlines[i] as Map, isLast: i == deadlines.length - 1)
                    else
                      const Padding(padding: EdgeInsets.only(top: 6), child: Subtle('目前沒有快到期的事項。')),
                    if (deadlines.any((d) => at(d, 'inProgress') is Map) &&
                        !deadlines.any((d) {
                          final p = at(d, 'inProgress');
                          return p is Map && p['kind'] == 'work_order' && p['status'] == '需要你提供資料';
                        }))
                      Container(
                        margin: const EdgeInsets.only(top: 12),
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        decoration: BoxDecoration(color: C.activeBg, border: Border.all(color: C.progressBorder), borderRadius: BorderRadius.circular(R.card)),
                        child: Text('目前無須你操作；辦妥後會更新紀錄並通知你。', style: ts(Fs.meta, color: C.active)),
                      ),
                    if (lastCompleted != null && lastCompleted!['companyId'] == cid)
                      Container(
                        margin: const EdgeInsets.only(top: 10),
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        decoration: BoxDecoration(color: C.paper, borderRadius: BorderRadius.circular(R.control)),
                        child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                          Expanded(child: Subtle('已標記 ${lastCompleted!['period']} 年度「${lastCompleted!['name']}」辦好')),
                          const SizedBox(width: 8),
                          GestureDetector(
                            behavior: HitTestBehavior.opaque,
                            onTap: undoDone,
                            child: Text('撤銷', style: ts(Fs.body, weight: w700, color: C.jade)),
                          ),
                        ]),
                      ),
                    if (undated.isNotEmpty) ...[
                      Container(
                        margin: const EdgeInsets.only(top: 14),
                        padding: const EdgeInsets.only(top: 12),
                        decoration: const BoxDecoration(border: Border(top: BorderSide(color: C.rule))),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                          Text('還沒有填日期', style: ts(Fs.meta, weight: w700, color: C.ink3)),
                          for (final d in undated)
                            Padding(
                              padding: const EdgeInsets.symmetric(vertical: 8),
                              child: Row(children: [
                                Expanded(
                                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                                    Text(jsString(at(d, 'name')), style: ts(Fs.h, weight: w700, height: 1.4)),
                                    if (truthy(at(d, 'hint'))) Subtle(companyHint(at(d, 'hint'))),
                                  ]),
                                ),
                                if (at(d, 'fill') == 'date')
                                  GestureDetector(
                                    behavior: HitTestBehavior.opaque,
                                    onTap: () => fillDate(d as Map),
                                    child: Text('填日期', style: ts(Fs.body, weight: w700, color: C.jade)),
                                  ),
                              ]),
                            ),
                          const Subtle('填上到期日後，到期前會提醒你。'),
                        ]),
                      ),
                    ],
                  ]),
                ),
                bottom: 12,
              ),
              if (filings.isNotEmpty)
                Blk(
                  CardBox(
                    margin: EdgeInsets.zero,
                    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                      const SectionTitle('每月報帳', bare: true),
                      const SizedBox(height: 10),
                      for (var rowStart = 0; rowStart < filings.take(6).length; rowStart += 3) ...[
                        if (rowStart > 0) const SizedBox(height: 8),
                        Row(children: [
                          for (var col = 0; col < 3; col++) ...[
                            if (col > 0) const SizedBox(width: 8),
                            Expanded(
                              child: rowStart + col < filings.take(6).length
                                  ? Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
                                      decoration: BoxDecoration(color: C.paper, borderRadius: BorderRadius.circular(R.control)),
                                      child: Column(children: [
                                        Text(filingMonth(filings[rowStart + col]), style: numStyle(ts(Fs.meta, weight: w700, color: C.ink))),
                                        const SizedBox(height: 4),
                                        Pill(filingWord(filings[rowStart + col]), tone: toneOf(filingTone(filings[rowStart + col]))),
                                      ]),
                                    )
                                  : const SizedBox.shrink(),
                            ),
                          ],
                        ]),
                      ],
                    ]),
                  ),
                  bottom: 12,
                ),
              if (selfManagedMode && !editing)
                Blk(
                  Btn(deleting ? '正在刪除…' : '刪除這間公司', kind: BtnKind.line, danger: true, expand: true, enabled: !deleting, onTap: () => deleteCompany(currentCompany!)),
                  top: 4,
                  bottom: 12,
                ),
            ] else if (currentTab == 'plates')
              Blk(
                CardBox(
                  margin: EdgeInsets.zero,
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    SectionTitle('持有的牌照（${ctx.plates.length}）', bare: true),
                    const SizedBox(height: 4),
                    for (var i = 0; i < ctx.plates.length; i++)
                      GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        onTap: () => context.push('/plate-detail?id=${Uri.encodeQueryComponent(jsString(at(ctx.plates[i], 'id')))}'),
                        child: Container(
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          decoration: i == ctx.plates.length - 1 ? null : const BoxDecoration(border: Border(bottom: BorderSide(color: C.rule))),
                          child: Row(children: [
                            Expanded(
                              child: Wrap(spacing: 6, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                                for (final part in plateParts(at(ctx.plates[i], 'label'))) PlateChip(plate: part),
                                if (plateParts(at(ctx.plates[i], 'label')).isEmpty) const Subtle('車牌待補充'),
                              ]),
                            ),
                            const Chev(),
                          ]),
                        ),
                      ),
                  ]),
                ),
                bottom: 12,
              ),
          ]),
      ]),
    );
  }
}
