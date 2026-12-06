// 修改公司資料的表單：一比一移植 mobile/src/components/CompanyEditor.vue（用在「我的公司」）。
// 只送出該司法區有的欄位：香港公司多英文名稱、公司編號；內地公司多納稅人類型（有選才送）。
// 內地公司名稱有繁體字時，伺服器給出簡體建議（e.data.suggestion），確認框讓客戶一鍵套用。
// 外框 .inline-editor：紙色底、圓角 8、左右下內距 12、上下外距 4／12。
import 'package:flutter/widgets.dart';
import '../core/api.dart';
import '../core/js.dart';
import '../core/wording.dart';
import '../pages/plate_detail/plate_detail_widgets.dart' show PickerBox, EditorActions;
import '../ui/base.dart';
import '../ui/dialogs.dart';
import '../ui/pickers.dart';
import '../ui/toast.dart';
import '../ui/tokens.dart';

const taxpayerTypes = ['小規模納稅人', '一般納稅人'];
const hkCompanyTypes = ['有限公司', '無限公司'];

String regLabelOf(Object? jurisdiction) => jurisdiction == '內地' ? '統一社會信用代碼' : jurisdiction == '澳門' ? '商業登記編號' : '商業登記號碼';

// 表單初值：沒有的欄位當作空字串（c.name||''）
Map<String, String> companyForm(Map c) => {
      for (final key in const ['name', 'nameEn', 'registrationNo', 'companyNumber', 'incorporatedOn', 'taxpayerType']) key: truthy(c[key]) ? jsString(c[key]) : '',
      'companyType': truthy(c['companyType']) ? jsString(c['companyType']) : '有限公司',
    };

// 送出的內容（payload）
Map<String, Object?> companyPayload(Object? jurisdiction, Map<String, String> f) {
  final body = <String, Object?>{'name': f['name'], 'registrationNo': f['registrationNo'], 'incorporatedOn': f['incorporatedOn']};
  if (jurisdiction == '香港') {
    final rawCt = f['companyType'] ?? '';
    final ct = rawCt.isEmpty ? '有限公司' : rawCt;
    body.addAll({'companyType': ct, 'nameEn': f['nameEn'], 'companyNumber': ct == '無限公司' ? '' : f['companyNumber']});
  }
  if (jurisdiction == '內地' && (f['taxpayerType'] ?? '').isNotEmpty) body['taxpayerType'] = f['taxpayerType'];
  return body;
}

// 伺服器錯誤裏的簡體建議
String? suggestionOf(Object e) {
  if (e is! ApiError) return null;
  final data = e.data;
  final s = data is Map ? data['suggestion'] : null;
  return truthy(s) ? jsString(s) : null;
}

class CompanyEditor extends StatefulWidget {
  const CompanyEditor({super.key, required this.company, required this.onClose, required this.onSaved});
  final Map company;
  final VoidCallback onClose;
  final Future<void> Function() onSaved;

  // 「我的公司」的 CompaniesPage.editor 用
  static Widget builder(BuildContext context, Map company, VoidCallback close, Future<void> Function() saved) =>
      CompanyEditor(key: ValueKey('company-editor-${jsString(company['id'])}'), company: company, onClose: close, onSaved: saved);

  @override
  State<CompanyEditor> createState() => CompanyEditorState();
}

class CompanyEditorState extends State<CompanyEditor> {
  Map get c => widget.company;
  late final Map<String, String> form = companyForm(c);
  late final ctl = {for (final key in const ['name', 'nameEn', 'registrationNo', 'companyNumber']) key: TextEditingController(text: form[key])};
  bool saving = false;
  bool lookingUp = false;
  String lookupError = '';
  List<Map> lookupMatches = [];

  @override
  void dispose() {
    for (final x in ctl.values) {
      x.dispose();
    }
    super.dispose();
  }

  void _set(VoidCallback fn) {
    if (mounted) setState(fn);
  }

  String get regLabel => regLabelOf(c['jurisdiction']);

  Future<void> lookup() async {
    if (lookingUp) return;
    _set(() {
      lookupError = '';
      lookupMatches = [];
    });
    final registrationNo = (form['registrationNo'] ?? '').trim();
    final name = (form['name'] ?? '').trim();
    final nameEn = (form['nameEn'] ?? '').trim();
    if (registrationNo.isNotEmpty && !RegExp(r'^\d{8}$').hasMatch(registrationNo)) {
      _set(() => lookupError = '商業登記號碼須為 8 位數字');
      return;
    }
    if (registrationNo.isEmpty && name.isEmpty && nameEn.isEmpty) {
      _set(() => lookupError = '請先填寫 8 位商業登記號碼或公司名稱');
      return;
    }
    _set(() => lookingUp = true);
    try {
      final result = await api('/my/companies/hk-lookup', 'POST', {'registrationNo': registrationNo, 'name': name, 'nameEn': nameEn});
      final rawMatches = result is Map ? result['matches'] : null;
      final list = rawMatches is List && rawMatches.isNotEmpty
          ? rawMatches.whereType<Map>().toList()
          : result is Map
              ? [result]
              : <Map>[];
      _set(() => lookupMatches = list);
    } catch (e) {
      _set(() => lookupError = e is ApiError ? e.message : '查詢失敗，請稍後再試');
    } finally {
      _set(() => lookingUp = false);
    }
  }

  void applyLookup(Map item) {
    final brn = truthy(item['registrationNo']) ? jsString(item['registrationNo']) : '';
    final name = truthy(item['name']) ? jsString(item['name']) : '';
    final nameEn = truthy(item['englishName']) ? jsString(item['englishName']) : '';
    final inc = truthy(item['incorporatedOn']) ? jsString(item['incorporatedOn']) : '';
    _set(() {
      if (brn.isNotEmpty) {
        form['registrationNo'] = brn;
        ctl['registrationNo']!.text = brn;
      }
      form['name'] = name;
      ctl['name']!.text = name;
      if (nameEn.isNotEmpty) {
        form['nameEn'] = nameEn;
        ctl['nameEn']!.text = nameEn;
      }
      if (inc.isNotEmpty) form['incorporatedOn'] = inc;
      lookupMatches = [];
      lookupError = '';
    });
    if (mounted) showToast(context, '已套用查詢結果，請按儲存');
  }

  Future<void> save() async {
    if (saving) return;
    _set(() => saving = true);
    try {
      await api('/my/companies/${jsString(c['id'])}', 'PATCH', companyPayload(c['jurisdiction'], form));
      if (mounted) showToast(context, forMode('已更新，顧問會再核對', '已更新'));
      await widget.onSaved();
    } catch (e) {
      final s = suggestionOf(e);
      if (!mounted) return;
      if (s != null) {
        ask(context, title: '公司名稱要用簡體字', msg: '建議改為：$s', ok: '套用', cancel: '不用').then((r) {
          if (r == 'confirm' && mounted) {
            _set(() => form['name'] = s);
            ctl['name']!.text = s;
          }
        });
      } else {
        showToast(context, e is ApiError ? e.message : '$e');
      }
    } finally {
      _set(() => saving = false);
    }
  }

  Widget _input(String key, String placeholder) => Field(controller: ctl[key], placeholder: placeholder, onChanged: (v) => form[key] = v);

  Widget _lookupBox() => Container(
        margin: const EdgeInsets.only(top: 12),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: C.card, border: Border.all(color: C.rule), borderRadius: BorderRadius.circular(R.card)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Btn(lookingUp ? '查詢中…' : '向公司註冊處查詢並套用', kind: BtnKind.small, enabled: !lookingUp, onTap: lookup),
          const Padding(padding: EdgeInsets.only(top: 8), child: Subtle('填了 8 位商業登記號碼會按號碼查，未填時按中文或英文名稱查。')),
          if (lookupError.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(lookupError, style: ts(Fs.meta, color: C.overdue, height: 1.5))),
          if (lookupMatches.length > 1) Padding(padding: const EdgeInsets.only(top: 8), child: Subtle('找到 ${lookupMatches.length} 間存續公司，請核對後套用：')),
          for (final item in lookupMatches)
            Container(
              margin: const EdgeInsets.only(top: 8),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(color: C.paper, border: Border.all(color: C.rule), borderRadius: BorderRadius.circular(R.control)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Text(truthy(item['name']) ? jsString(item['name']) : jsString(item['englishName']), style: ts(Fs.body, weight: w700, color: C.ink)),
                Padding(padding: const EdgeInsets.only(top: 4), child: Subtle('商業登記號碼：${truthy(item['registrationNo']) ? jsString(item['registrationNo']) : '—'}')),
                Padding(padding: const EdgeInsets.only(top: 2), child: Subtle('英文名稱：${truthy(item['englishName']) ? jsString(item['englishName']) : '—'}')),
                Padding(padding: const EdgeInsets.only(top: 2), child: Subtle('成立日期：${truthy(item['incorporatedOn']) ? jsString(item['incorporatedOn']) : '—'}')),
                Padding(padding: const EdgeInsets.only(top: 8), child: Btn('套用查詢結果', kind: BtnKind.small, solid: true, onTap: () => applyLookup(item))),
              ]),
            ),
        ]),
      );

  @override
  Widget build(BuildContext context) {
    final j = c['jurisdiction'];
    return Container(
      margin: const EdgeInsets.only(top: 4, bottom: 12),
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
      decoration: BoxDecoration(color: C.paper, borderRadius: BorderRadius.circular(R.card)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (j == '香港') ...[
          const FieldLabel('公司性質'),
          Chips(children: [
            for (final t in hkCompanyTypes)
              Chip(t, active: (form['companyType'] ?? '有限公司') == t, onTap: () => _set(() => form['companyType'] = t)),
          ]),
        ],
        const FieldLabel('公司名稱'),
        _input('name', j == '內地' ? '按營業執照填寫（簡體字）' : j == '香港' ? '按商業登記證填寫（無中文名可留空）' : '按商業登記證填寫'),
        if (j == '香港') ...[
          FieldLabel(form['companyType'] == '無限公司' ? '英文名稱（選填）' : '英文名稱'),
          _input('nameEn', form['companyType'] == '無限公司' ? '如有英文名稱可填寫' : '按公司註冊證書填寫'),
        ],
        FieldLabel(regLabel),
        _input('registrationNo', '按證件填寫$regLabel'),
        if (j == '香港' && form['companyType'] != '無限公司') ...[_lookupBox(), const FieldLabel('公司編號'), _input('companyNumber', '公司註冊證書上的編號')],
        const FieldLabel('成立日期'),
        PickerBox(
          text: form['incorporatedOn']!.isNotEmpty ? form['incorporatedOn']! : '選擇日期',
          onTap: () async {
            final v = await showDatePicker(context, value: form['incorporatedOn']!.isEmpty ? null : form['incorporatedOn']);
            if (v != null) _set(() => form['incorporatedOn'] = v);
          },
        ),
        if (j == '內地') ...[
          const FieldLabel('納稅人類型'),
          PickerBox(
            text: form['taxpayerType']!.isNotEmpty ? form['taxpayerType']! : '選擇類型',
            onTap: () async {
              // <picker :range> 沒有綁 value：每次從第一項開始
              final i = await showSelectorPicker(context, taxpayerTypes);
              if (i != null) _set(() => form['taxpayerType'] = taxpayerTypes[i]);
            },
          ),
        ],
        Padding(padding: const EdgeInsets.only(top: 12), child: Subtle(forMode('修改後立即生效，你的顧問會再核對。', '修改後立即生效。'))),
        EditorActions(onCancel: widget.onClose, save: saving ? '正在儲存…' : '儲存公司資料', saving: saving, onSave: save),
      ]),
    );
  }
}
