// 我的公司（分頁）：公司組跨境檔案卡（一比一對應 mobile/src/pages/companies/companies.vue）。
// 每張卡代表一組（香港／澳門公司配內地公司與持有牌照），點擊進入分類詳情頁（/company-detail?groupId=...）。
import 'dart:async';
import 'dart:convert';
import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../business/num_text.dart';
import '../../business/page_show.dart';
import '../../business/plate_chip.dart';
import '../../core/api.dart';
import '../../core/js.dart';
import '../../core/session.dart';
import '../../shell/nav_bar.dart';
import '../../ui/base.dart';
import '../../ui/toast.dart';
import '../../ui/tokens.dart';
import '../login/login_page.dart' show LoginInput;
import '../plate_detail/plate_detail_logic.dart' show at, listOf;
import '../plate_detail/plate_detail_widgets.dart' show Blk, Blocks;
import 'companies_logic.dart';

typedef CompanyEditorBuilder = Widget Function(BuildContext context, Map company, VoidCallback close, Future<void> Function() saved);

class CompaniesPage extends StatefulWidget {
  const CompaniesPage({super.key, this.query = const {}});
  final Map<String, String> query;
  static CompanyEditorBuilder? editor;
  @override
  State<CompaniesPage> createState() => CompaniesPageState();
}

class _GroupSummary {
  _GroupSummary({
    required this.id,
    required this.name,
    required this.members,
    required this.plates,
    required this.nextDeadline,
    required this.undatedCount,
    required this.urgentTone,
    required this.urgentText,
    required this.needsAction,
    required this.toneKind,
    required this.footTone,
    required this.rank,
    required this.isGroup,
    this.singleStatus,
  });
  final String id, name, toneKind, footTone;
  final List<Map> members;
  final List<dynamic> plates;
  final Map? nextDeadline;
  final int undatedCount, rank;
  final Tone? urgentTone;
  final String? urgentText, singleStatus;
  final bool isGroup, needsAction;
}

class CompaniesPageState extends State<CompaniesPage> with PageShow {
  bool get selfManagedMode => isSelfManaged();
  Map data = const {'groups': [], 'ungrouped': []};
  bool loaded = false;
  String keyword = '';
  final search = TextEditingController();

  @override
  String get showPath => '/companies';

  @override
  void initState() {
    super.initState();
    search.addListener(() {
      if (search.text != keyword) _set(() => keyword = search.text);
    });
    final user = getUser();
    if (user != null && user['id'] != null) {
      try {
        final raw = Session.readString('companiesCache');
        final saved = raw == null ? null : jsonDecode(raw);
        if (saved is Map && saved['userId'] == user['id'] && saved['data'] is Map) {
          data = saved['data'] as Map;
          loaded = true;
        }
      } catch (_) {}
    }
  }

  @override
  void dispose() {
    search.dispose();
    super.dispose();
  }

  @override
  void onShow() => unawaited(load());

  void _set(VoidCallback fn) {
    if (mounted) setState(fn);
  }

  void toast(String text) {
    if (mounted) showToast(context, text);
  }

  Future<void> openRequested() async {
    final prefs = await SharedPreferences.getInstance();
    final id = prefs.getString('editCompany');
    if (!truthy(id)) return;
    await prefs.remove('editCompany');
    if (mounted) unawaited(context.push('/company-detail?id=${Uri.encodeQueryComponent(id!)}&edit=1'));
  }

  Future<void> load() async {
    if (getUser() == null) {
      unawaited(context.push('/login'));
      return;
    }
    try {
      final result = await api('/my/companies');
      final nextData = result is Map ? result : const {};
      _set(() => data = nextData);
      final user = getUser();
      if (user != null && user['id'] != null) {
        try {
          Session.writeString('companiesCache', jsonEncode({'userId': user['id'], 'data': nextData}));
        } catch (_) {}
      }
      unawaited(openRequested());
    } catch (e) {
      toast(e is ApiError ? e.message : '$e');
    } finally {
      _set(() => loaded = true);
    }
  }

  static const _levelRank = {'overdue': 0, 'due': 1, 'upcoming': 3, 'ok': 4};

  _GroupSummary _buildSummary({
    required String id,
    required String name,
    required List<Map> members,
    required List<dynamic> plates,
    required List<dynamic> deadlines,
    required List<dynamic> undated,
    required bool isGroup,
    String? singleStatus,
  }) {
    int rankOf(Map d) {
      final p = d['inProgress'];
      if (p is Map) return p['kind'] == 'work_order' && p['status'] == '需要你提供資料' ? 1 : 2;
      return _levelRank[d['level']] ?? 9;
    }

    final sorted = deadlines.whereType<Map>().toList()
      ..sort((a, b) {
        final ra = rankOf(a);
        final rb = rankOf(b);
        if (ra != rb) return ra.compareTo(rb);
        return jsString(a['dueOn']).compareTo(jsString(b['dueOn']));
      });
    final overdue = sorted.where((d) => d['level'] == 'overdue' && d['inProgress'] is! Map).length;
    final due = sorted.where((d) => d['level'] == 'due' && d['inProgress'] is! Map).length;
    final inProgressCount = sorted.where((d) => d['inProgress'] is Map).length;
    final first = sorted.isNotEmpty ? sorted.first : null;
    final firstProg = first?['inProgress'];
    final prefix = selfManagedMode ? '代辦中' : '顧問代辦中';
    final toneKind = overdue > 0 ? 'overdue' : due > 0 ? 'due' : inProgressCount > 0 ? 'progress' : 'ok';
    final footTone = firstProg is Map
        ? (firstProg['kind'] == 'work_order' && firstProg['status'] == '需要你提供資料' ? 'amber' : 'blue')
        : first?['level'] == 'overdue'
            ? 'red'
            : first?['level'] == 'due'
                ? 'amber'
                : 'neutral';
    final rank = overdue > 0 ? 0 : due > 0 ? 1 : inProgressCount > 0 ? 2 : undated.isNotEmpty ? 3 : 4;
    return _GroupSummary(
      id: id,
      name: name,
      members: members,
      plates: plates,
      nextDeadline: first,
      undatedCount: undated.length,
      urgentTone: overdue > 0 ? Tone.red : due > 0 ? Tone.amber : inProgressCount > 0 ? Tone.blue : null,
      urgentText: overdue > 0
          ? '已逾期 $overdue 項'
          : due > 0
              ? '$due 項快到期'
              : inProgressCount > 0
                  ? (inProgressCount == 1 ? prefix : '$inProgressCount 項代辦中')
                  : null,
      needsAction: overdue > 0 || due > 0,
      toneKind: toneKind,
      footTone: footTone,
      rank: rank,
      isGroup: isGroup,
      singleStatus: singleStatus,
    );
  }

  List<_GroupSummary> get _groups {
    final list = [
      for (final g in listOf(data['groups']).whereType<Map>())
        _buildSummary(
          id: jsString(g['id']),
          name: jsString(g['name']),
          members: [...listOf(g['offshore']), ...listOf(g['mainland'])].whereType<Map>().toList(),
          plates: listOf(g['plates']),
          deadlines: listOf(g['deadlines']),
          undated: listOf(g['undated']),
          isGroup: true,
        ),
    ];
    list.sort((a, b) => a.rank.compareTo(b.rank));
    return list;
  }

  List<_GroupSummary> get _ungrouped {
    final list = [
      for (final c in listOf(data['ungrouped']).whereType<Map>())
        _buildSummary(
          id: jsString(c['id']),
          name: truthy(c['name']) ? jsString(c['name']) : (truthy(c['nameEn']) ? jsString(c['nameEn']) : '未命名公司'),
          members: [c],
          plates: const [],
          deadlines: listOf(c['deadlines']),
          undated: listOf(c['undated']),
          isGroup: false,
          singleStatus: truthy(c['status']) ? jsString(c['status']) : '存續',
        ),
    ];
    list.sort((a, b) => a.rank.compareTo(b.rank));
    return list;
  }

  bool _matches(_GroupSummary g, String key) {
    if (key.isEmpty) return true;
    final hay = [
      g.name,
      for (final c in g.members) ...[c['name'], c['nameEn'], c['registrationNo']],
      for (final p in g.plates) at(p, 'label'),
    ].where(truthy).map(jsString).join(' ').toLowerCase();
    return hay.contains(key);
  }

  String _jurShort(Map c) => c['jurisdiction'] == '香港' && c['companyType'] == '無限公司' ? '香港無限' : '${jsString(c['jurisdiction'])}公司';

  String _dueSummary(Map d) {
    final p = d['inProgress'];
    if (p is Map) {
      final prefix = selfManagedMode ? '代辦中' : '顧問代辦中';
      if (p['kind'] == 'work_order' && p['status'] == '需要你提供資料') return '$prefix · 等你補件';
      if (p['kind'] == 'light' && truthy(p['note'])) return '$prefix · ${jsString(p['note']).trim()}';
      return prefix;
    }
    final days = d['daysLeft'];
    if (days is num) {
      if (days == 0) return '今天到期';
      if (days < 0) return '已過期 ${days.abs().toInt()} 天';
      return '${days.toInt()} 天後到期';
    }
    return jsString(d['dueOn']);
  }

  Widget _dossierCard(_GroupSummary g) {
    final borderColor = g.toneKind == 'overdue'
        ? const Color(0x38C2362A)
        : g.toneKind == 'due'
            ? const Color(0x3DC47A00)
            : g.toneKind == 'progress'
                ? const Color(0x382D63A6)
                : const Color(0x170B3B30);
    final headGrad = g.toneKind == 'overdue'
        ? const [Color(0xFFFFF9F8), Color(0xFFFDF0EE)]
        : g.toneKind == 'due'
            ? const [Color(0xFFFFFDF7), Color(0xFFFDF5E4)]
            : g.toneKind == 'progress'
                ? const [Color(0xFFF8FBFF), Color(0xFFEAF2FC)]
                : const [Color(0xFFFAFAF7), Color(0xFFF1F6F3)];
    final footBg = g.footTone == 'red' ? C.overdueBg : g.footTone == 'amber' ? C.dueBg : g.footTone == 'blue' ? C.activeBg : C.paper;
    final footFg = g.footTone == 'red' ? C.overdue : g.footTone == 'amber' ? C.due : g.footTone == 'blue' ? C.active : C.ink2;
    final footDot = g.footTone == 'red' ? C.overdue : g.footTone == 'amber' ? C.due : g.footTone == 'blue' ? C.active : C.ink3;
    final firstPlates = g.plates.isNotEmpty ? plateParts(at(g.plates.first, 'label')) : const <String>[];
    final targetPath = g.isGroup ? '/company-detail?groupId=${Uri.encodeQueryComponent(g.id)}' : '/company-detail?id=${Uri.encodeQueryComponent(g.id)}';

    return Pressable(
      onTap: () => context.push(targetPath),
      child: Container(
        decoration: BoxDecoration(
          color: C.card,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: borderColor),
          boxShadow: const [BoxShadow(offset: Offset(0, 6), blurRadius: 20, color: Color(0x0F0B3B30))],
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            decoration: BoxDecoration(
              gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: headGrad),
              border: const Border(bottom: BorderSide(color: Color(0x0F0B3B30))),
            ),
            child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
              Expanded(
                child: g.isGroup && firstPlates.isNotEmpty
                    ? Wrap(spacing: 6, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                        for (final part in firstPlates) PlateChip(plate: part),
                        if (g.plates.length > 1)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                            decoration: BoxDecoration(color: const Color(0x140B3B30), borderRadius: BorderRadius.circular(99)),
                            child: Text('+${g.plates.length - 1}', style: numStyle(ts(11, weight: w700, color: C.jadeDeep))),
                          ),
                      ])
                    : Text(
                        g.isGroup ? g.name : _jurShort(g.members.first),
                        style: ts(Fs.body, weight: w700, color: C.jadeDeep),
                        overflow: TextOverflow.ellipsis,
                      ),
              ),
              const SizedBox(width: 8),
              if (g.singleStatus != null && g.singleStatus != '存續')
                Pill(g.singleStatus!, tone: g.singleStatus == '已註銷' ? Tone.gray : Tone.amber)
              else if (g.urgentText != null)
                Pill(g.urgentText!, tone: g.urgentTone ?? Tone.green)
              else
                const Pill('正常'),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 12),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              for (var i = 0; i < g.members.length; i++) _entityNode(g.members[i], isFirst: i == 0, isLast: i == g.members.length - 1, showRail: g.isGroup),
            ]),
          ),
          Container(
            margin: const EdgeInsets.fromLTRB(12, 0, 12, 12),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            decoration: BoxDecoration(color: footBg, borderRadius: BorderRadius.circular(10)),
            child: Row(children: [
              Container(width: 6, height: 6, decoration: BoxDecoration(color: footDot, shape: BoxShape.circle)),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  g.nextDeadline != null
                      ? '${jsString(g.nextDeadline!['name'])} · ${_dueSummary(g.nextDeadline!)}'
                      : g.undatedCount > 0
                          ? '尚有 ${g.undatedCount} 項待補日期'
                          : '查看公司資料與年度事項',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: ts(Fs.meta, weight: w700, color: footFg),
                ),
              ),
              const SizedBox(width: 8),
              Text('→', style: ts(Fs.body, weight: w700, color: footDot)),
            ]),
          ),
        ]),
      ),
    );
  }

  Widget _entityNode(Map c, {required bool isFirst, required bool isLast, required bool showRail}) {
    final cn = c['jurisdiction'] == '內地';
    final name = truthy(c['name']) ? jsString(c['name']) : '';
    final nameEn = truthy(c['nameEn']) ? jsString(c['nameEn']) : '';
    final status = truthy(c['status']) ? jsString(c['status']) : '';
    final info = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (showRail)
        Row(children: [
          Text(_jurShort(c), style: ts(11, weight: w700, color: cn ? C.active : C.jade)),
          if (status.isNotEmpty && status != '存續') ...[
            const SizedBox(width: 6),
            Pill(status, tone: status == '已註銷' ? Tone.gray : Tone.amber),
          ],
        ]),
      if (showRail) const SizedBox(height: 2),
      Text(
        name.isNotEmpty ? name : (nameEn.isNotEmpty ? nameEn : '未命名公司'),
        style: ts(isFirst ? 16 : 15, weight: w700, color: isFirst ? C.jadeDeep : C.ink, height: 1.38),
      ),
      if (c['jurisdiction'] == '香港' && name.isNotEmpty && nameEn.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 2),
          child: Text(nameEn, maxLines: 1, overflow: TextOverflow.ellipsis, style: ts(Fs.cap, color: C.ink3, height: 1.35)),
        ),
    ]);
    if (!showRail) return info;
    return IntrinsicHeight(
      child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SizedBox(
          width: 14,
          child: Column(children: [
            const SizedBox(height: 5),
            Container(
              width: 9,
              height: 9,
              decoration: BoxDecoration(
                color: cn ? C.active : C.jade,
                shape: BoxShape.circle,
                boxShadow: [BoxShadow(color: cn ? C.activeBg : C.jadeSoft, spreadRadius: 3)],
              ),
            ),
            if (!isLast)
              Expanded(
                child: Container(
                  width: 1.5,
                  margin: const EdgeInsets.symmetric(vertical: 4),
                  decoration: const BoxDecoration(
                    gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0x470F5C4A), Color(0x472D63A6)]),
                  ),
                ),
              ),
          ]),
        ),
        const SizedBox(width: 10),
        Expanded(child: Padding(padding: EdgeInsets.only(bottom: isLast ? 0 : 12), child: info)),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final groups = _groups;
    final ungrouped = _ungrouped;
    final key = keyword.trim().toLowerCase();
    final visibleGroups = groups.where((g) => _matches(g, key)).toList();
    final visibleUngrouped = ungrouped.where((g) => _matches(g, key)).toList();
    final urgentCount = groups.where((g) => g.needsAction).length;
    final empty = loaded && groups.isEmpty && ungrouped.isEmpty;

    return AppPage(
      title: '我的公司',
      child: PageBody(children: [
        Blocks([
          Blk(
            Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
              Row(crossAxisAlignment: CrossAxisAlignment.baseline, textBaseline: TextBaseline.alphabetic, children: [
                Text('${groups.length}', style: numStyle(ts(20, weight: w800, color: C.jadeDeep))),
                const SizedBox(width: 4),
                Text('組公司', style: ts(Fs.body, weight: w700, color: C.ink2)),
                if (urgentCount > 0) ...[
                  const SizedBox(width: 6),
                  Text('· $urgentCount 組需處理', style: ts(Fs.meta, weight: w700, color: C.overdue)),
                ],
              ]),
              Btn('＋ 新增公司', kind: BtnKind.small, solid: true, onTap: () => context.push('/company-new')),
            ]),
            bottom: 12,
          ),
          if (groups.length + ungrouped.length > 2) Blk(LoginInput(controller: search, placeholder: '搜尋公司名稱或車牌…'), bottom: 14),
          for (final g in visibleGroups) Blk(_dossierCard(g), bottom: 14),
          for (final c in visibleUngrouped) Blk(_dossierCard(c), bottom: 14),
          if (loaded && (groups.isNotEmpty || ungrouped.isNotEmpty) && visibleGroups.isEmpty && visibleUngrouped.isEmpty)
            Blk(
              CardBox(
                margin: EdgeInsets.zero,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
                child: Text('沒有符合條件的公司。', textAlign: TextAlign.center, style: ts(Fs.body, color: C.ink3)),
              ),
              bottom: 12,
            ),
          if (empty && selfManagedMode)
            Blk(
              CardBox(
                margin: EdgeInsets.zero,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Text('還沒有公司', textAlign: TextAlign.center, style: ts(Fs.h, weight: w700, height: 1.4)),
                  const SizedBox(height: 4),
                  Text('登記牌照時，批文卡上的公司會自動加到這裏。', textAlign: TextAlign.center, style: ts(Fs.body, color: C.ink2)),
                  const SizedBox(height: 12),
                  Btn('拍批文卡', onTap: () => context.push('/plate-create')),
                ]),
              ),
              bottom: 12,
            )
          else if (empty)
            Blk(
              CardBox(
                margin: EdgeInsets.zero,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
                child: Text('公司資料由你的顧問整理後會顯示在這裏。', textAlign: TextAlign.center, style: ts(Fs.body, color: C.ink3, height: 1.6)),
              ),
              bottom: 12,
            ),
        ]),
      ]),
    );
  }
}
