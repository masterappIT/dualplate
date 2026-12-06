// 註冊確認頁（階段 2 深層連結）：經 Universal Link / App Link 打開 https://dualplate.masterappinc.com/signup-confirm/<token> 時顯示。
// 打開後先讀申請摘要（GET /public/signup-confirm/:token），由本人點按鈕送出確認（自動開通）或回報非本人（自動拒絕）。
import 'dart:async';
import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';
import '../../business/stamp_mark.dart';
import '../../business/support_card.dart';
import '../../core/api.dart';
import '../../shell/nav_bar.dart';
import '../../ui/base.dart';
import '../../ui/tokens.dart';
import '../plate_detail/plate_detail_widgets.dart' show Blk, Blocks, DBtn;

// 冷啟動深層連結解析：把系統傳入的完整網址或路徑轉成 GoRouter 路徑 /signup-confirm/<token>
String? signupConfirmDeepLink(String routeName) {
  final raw = routeName.trim();
  if (raw.isEmpty || raw == '/') return null;
  final uri = Uri.tryParse(raw);
  final path = uri?.path ?? raw;
  final match = RegExp(r'^/signup-confirm/([0-9a-f]{64})/?$').firstMatch(path);
  return match == null ? null : '/signup-confirm/${match.group(1)}';
}

String _hkTime(Object? iso) {
  if (iso is! String || iso.isEmpty) return '';
  final dt = DateTime.tryParse(iso)?.toUtc().add(const Duration(hours: 8));
  if (dt == null) return iso;
  String pad(int n) => n.toString().padLeft(2, '0');
  return '${pad(dt.day)}/${pad(dt.month)} ${pad(dt.hour)}:${pad(dt.minute)}';
}

class SignupConfirmPage extends StatefulWidget {
  const SignupConfirmPage({super.key, required this.token});
  final String token;
  @override
  State<SignupConfirmPage> createState() => SignupConfirmPageState();
}

class SignupConfirmPageState extends State<SignupConfirmPage> {
  bool loading = true, busy = false;
  Map<String, dynamic>? info;
  String loadError = '', actionError = '';

  @override
  void initState() {
    super.initState();
    unawaited(load());
  }

  void _set(VoidCallback fn) {
    if (mounted) setState(fn);
  }

  Future<void> load() async {
    _set(() {
      loading = true;
      loadError = '';
    });
    try {
      final res = await publicApi('/public/signup-confirm/${widget.token}');
      _set(() => info = res is Map ? Map<String, dynamic>.from(res) : null);
    } catch (e) {
      _set(() => loadError = e is ApiError ? e.message : '連結無效或已過期');
    } finally {
      _set(() => loading = false);
    }
  }

  Future<void> decide(String action) async {
    if (busy) return;
    _set(() {
      busy = true;
      actionError = '';
    });
    try {
      final res = await api('/public/signup-confirm/${widget.token}/$action', 'POST', const {});
      final status = res is Map ? '${res['status'] ?? ''}' : '';
      _set(() {
        if (info != null && status.isNotEmpty) info = {...info!, 'status': status};
      });
    } catch (e) {
      _set(() => actionError = e is ApiError ? e.message : '$e');
      await load();
    } finally {
      _set(() => busy = false);
    }
  }

  void goLogin() => context.go('/login');

  Blk card(Widget child) => Blk(CardBox(margin: EdgeInsets.zero, child: child), bottom: 12);
  Widget noticeTitle(String text) => Padding(padding: const EdgeInsets.only(bottom: 4), child: Text(text, style: ts(Fs.h, weight: w800, color: C.jadeDeep)));

  Widget row(String label, String value, {bool last = false}) => Container(
        padding: const EdgeInsets.symmetric(vertical: 10),
        decoration: last ? null : const BoxDecoration(border: Border(bottom: BorderSide(color: C.rule))),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(label, style: ts(Fs.body, color: C.ink2)),
            const SizedBox(width: 12),
            Flexible(child: Text(value, textAlign: TextAlign.right, style: ts(Fs.body, weight: w700, color: C.ink))),
          ],
        ),
      );

  Widget pendingCard(Map<String, dynamic> data) {
    final source = '${data['channelLabel'] ?? ''}'.trim();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      noticeTitle('確認註冊申請'),
      const Subtle('請確認以下申請是否由你本人提交：'),
      const SizedBox(height: 12),
      row('稱呼', '${data['name'] ?? ''}'),
      row('手機號碼', '${data['maskedPhone'] ?? ''}'),
      row('申請時間', _hkTime(data['createdAt']), last: source.isEmpty),
      if (source.isNotEmpty) row('註冊來源', source, last: true),
      if (actionError.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 10), child: Text(actionError, style: ts(Fs.body, weight: w700, color: C.overdue))),
      Padding(padding: const EdgeInsets.only(top: 16), child: DBtn(busy ? '正在處理…' : '確認是本人申請，立即開通', enabled: !busy, onTap: () => decide('confirm'))),
      const SizedBox(height: 10),
      SizedBox(width: double.infinity, child: Btn('非本人申請', kind: BtnKind.line, danger: true, expand: true, enabled: !busy, onTap: () => decide('reject'))),
      const SizedBox(height: 10),
      Text('點擊按鈕後才會送出確認，連結隨即失效。', textAlign: TextAlign.center, style: ts(Fs.meta, color: C.ink3)),
    ]);
  }

  Widget approvedCard(Map<String, dynamic> data) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const StampMark(text: '已開通', tone: 'jade', play: true),
        const SizedBox(height: 8),
        noticeTitle('帳戶已開通'),
        const SizedBox(height: 6),
        Subtle('你好，${data['name'] ?? ''}。你的「車牌管家」自管帳戶已開通，現在可以使用申請時的手機號碼及密碼登入。登入後拍下批文卡即可建立牌照，系統會在到期前提醒你。'),
        const SizedBox(height: 16),
        DBtn('立即登入', enabled: true, onTap: goLogin),
      ]);

  Widget rejectedCard() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const StampMark(text: '已取消', tone: 'overdue', play: true),
        const SizedBox(height: 8),
        noticeTitle('已取消該筆申請'),
        const SizedBox(height: 6),
        const Subtle('感謝告知。我們已拒絕此註冊申請，不會為這個手機號碼開立帳戶。如有需要，歡迎隨時聯絡我們。'),
        const SizedBox(height: 16),
        SizedBox(width: double.infinity, child: Btn('返回登入', kind: BtnKind.line, expand: true, onTap: goLogin)),
      ]);

  Widget invalidCard() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        noticeTitle('連結無效或已過期'),
        const SizedBox(height: 6),
        Subtle(loadError.isNotEmpty ? loadError : '這條確認連結已失效或已過期，請聯絡我們重新發送。'),
        const SizedBox(height: 16),
        SizedBox(width: double.infinity, child: Btn('返回登入', kind: BtnKind.line, expand: true, onTap: goLogin)),
      ]);

  @override
  Widget build(BuildContext context) {
    final data = info;
    final status = '${data?['status'] ?? ''}';
    final blocks = <Blk>[
      if (loading)
        card(const Subtle('正在讀取申請資料…'))
      else if (data == null) ...[
        card(invalidCard()),
        Blk(const SupportCard(public: true), top: 12, bottom: 12),
      ] else if (status == '已批准')
        card(approvedCard(data))
      else if (status == '已拒絕') ...[
        card(rejectedCard()),
        Blk(const SupportCard(public: true), top: 12, bottom: 12),
      ] else
        card(pendingCard(data)),
    ];
    return AppPage(
      title: '註冊確認',
      child: PageBody(children: [Blocks(blocks)]),
    );
  }
}
