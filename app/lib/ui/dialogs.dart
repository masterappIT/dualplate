// 確認框和底部選單：對應 mobile/src/lib/choice.js（Wot 的 wd-message-box、wd-action-sheet，外觀按 App.vue 的 --wot-* 變量和 .choice-sheet 覆寫）。
// 數值取自 wot-design-uni 1.14 原始碼（components/wd-message-box、wd-action-sheet、wd-button、wd-transition、common/abstracts/variable.scss），
// 不用系統原生對話框（管理者規定，見 docs/design-system.md）。
// ask() 回傳 'confirm'、'cancel'（按了取消鍵）或 'modal'（點了框外或返回鍵）；choose() 回傳選中序號，取消回傳 -1。
//
// 遮罩範圍（1e，2026-11-15 在 iPhone 16 Pro Max 現有 App 核實）：現有 App 的彈窗在頁面的 WebView 裏，原生的狀態列、導航列、
// 底部分頁列在 WebView 外，所以遮罩只蓋頁面內容：導航列以下、分頁列以上（子頁蓋到螢幕最底，包括底部安全區）；
// 確認框在這一塊的正中；彈窗開着時分頁列照常可按，切走再切回，彈窗仍開着。
// Flutter 版照做：AppPage 把頁面內容包在 DialogArea 裏，ask()／notice()／choose() 開在最近的 DialogArea 內；
// 找不到 DialogArea（例如組件樣板頁）才蓋整個畫面。
// 返回：DialogArea 有彈窗時向所在頁面登記「先關彈窗」——Android 返回鍵、導航列返回箭頭先關最上層彈窗（back-close.js；
// 返回箭頭 1e 在現有 App 核實）；iOS 右滑例外，頁面連彈窗一起滑走（page_route.dart）。
import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import '../shell/system_bars.dart' show MaskNavBar;
import 'back_gate.dart';
import 'tokens.dart';

const _overlay = Color(0xA6000000); // --wot-overlay-bg rgba(0,0,0,.65)
// 安卓底部導航列那一條跟遮罩變暗（nav-bar.js；shell/system_bars.dart MaskNavBar）
const _duration = Duration(milliseconds: 300); // wd-popup 預設 300ms，ease
const _ease = Motion.ease;
const _sheetGap = 10.0;
const _sheetRadius = 16.0;

// 彈窗區 -------------------------------------------------------------------------------------------

// 頁面內容區（導航列以下；分頁頁面到分頁列以上）。彈窗開在這裏的獨立導航器，跟着頁面一起換頁、切分頁時一起隱藏。
// 注意：DialogArea 裏的 Navigator.of(context) 和 ModalRoute.of(context) 指向彈窗區自己的導航器；
// 頁面要離開請用 go_router（context.pop()、context.push()）或導航列的返回箭頭。
class DialogArea extends StatefulWidget {
  const DialogArea({super.key, required this.child});
  final Widget child;

  // 頁面用自己的 context 開彈窗（context 在 AppPage 之上），所以按所在頁面找它的彈窗區；
  // context 在彈窗區之內（例如彈窗裏再開彈窗）就直接找上層的彈窗區
  static _DialogAreaState? _of(BuildContext context) => context.getInheritedWidgetOfExactType<_AreaScope>()?.state ?? _byRoute[ModalRoute.of(context)];

  // 每個頁面的彈窗區（一頁只有一個 AppPage）
  static final Map<ModalRoute<dynamic>, _DialogAreaState> _byRoute = {};

  // 這個 context 所在的頁面有沒有打開中的彈窗
  static bool hasOpen(BuildContext context) => (_of(context)?._open ?? 0) > 0;

  // 這個頁面有沒有打開中的彈窗（換頁手勢用）
  static bool openOn(ModalRoute<dynamic> route) => (_byRoute[route]?._open ?? 0) > 0;

  // 這個頁面有沒有打開中的鎖定提示框（有的話不可右滑離開）
  static bool lockedOn(ModalRoute<dynamic> route) => (_byRoute[route]?._locked ?? 0) > 0;

  @override
  State<DialogArea> createState() => _DialogAreaState();
}

class _DialogAreaState extends State<DialogArea> {
  final _nav = GlobalKey<NavigatorState>(debugLabel: 'dialog-area');
  late final _entry = _AreaPopEntry(this);
  late final _observer = _AreaObserver(this);
  Route<dynamic>? _base;
  ModalRoute<dynamic>? _route;
  int _open = 0, _locked = 0;

  void _count(Route<dynamic> route, int delta) {
    if (identical(route, _base)) return;
    _open += delta;
    if (route.settings.name == _lockedRoute) _locked += delta;
    _entry.canPop.value = _open == 0;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final route = ModalRoute.of(context);
    if (route != _route) {
      _leave();
      _route = route;
      if (route != null) {
        route.registerPopEntry(_entry);
        BackGate.add(route, _entry.canPop);
        DialogArea._byRoute[route] = this;
      }
    }
  }

  void _leave() {
    final route = _route;
    if (route == null) return;
    route.unregisterPopEntry(_entry);
    BackGate.remove(route, _entry.canPop);
    if (identical(DialogArea._byRoute[route], this)) DialogArea._byRoute.remove(route);
  }

  @override
  void dispose() {
    _leave();
    _entry.canPop.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => _AreaScope(
        state: this,
        page: widget.child,
        // 彈窗出入時不畫到區外（例如選單滑入時不蓋住分頁列），和 WebView 一樣
        child: ClipRect(
          child: HeroControllerScope.none(
            child: Navigator(
              key: _nav,
              observers: [_observer],
              onGenerateInitialRoutes: (_, _) =>
                  [_base = PageRouteBuilder<void>(transitionDuration: Duration.zero, reverseTransitionDuration: Duration.zero, pageBuilder: (_, _, _) => const _AreaBody())],
            ),
          ),
        ),
      );
}

class _AreaScope extends InheritedWidget {
  const _AreaScope({required this.state, required this.page, required super.child});
  final _DialogAreaState state;
  final Widget page;
  @override
  bool updateShouldNotify(_AreaScope old) => old.page != page;
}

// 彈窗區底下的頁面內容；頁面重建時跟着更新
class _AreaBody extends StatelessWidget {
  const _AreaBody();
  @override
  Widget build(BuildContext context) => context.dependOnInheritedWidgetOfExactType<_AreaScope>()!.page;
}

class _AreaPopEntry extends PopEntry<Object?> {
  _AreaPopEntry(this.area);
  final _DialogAreaState area;
  final canPop = ValueNotifier<bool>(true);
  @override
  ValueListenable<bool> get canPopNotifier => canPop;
  // 有彈窗時頁面不離開，改為關最上層彈窗（等於點了框外；鎖定提示框自己決定，見 _messageBox）
  @override
  void onPopInvokedWithResult(bool didPop, Object? result) {
    // 沒有彈窗時不動彈窗區的導航器：頁面自己用 PopScope 擋返回（例如新增牌照的「放棄這次錄入？」）時，
    // 這裏也會被叫到，彈窗區只有底層頁面，對它 maybePop 會觸發 Flutter 的斷言（3b 2026-11-21 發現）
    if (!didPop && area._open > 0) area._nav.currentState?.maybePop();
  }
}

class _AreaObserver extends NavigatorObserver {
  _AreaObserver(this.area);
  final _DialogAreaState area;
  @override
  void didPush(Route<dynamic> route, Route<dynamic>? previousRoute) => area._count(route, 1);
  @override
  void didPop(Route<dynamic> route, Route<dynamic>? previousRoute) => area._count(route, -1);
  @override
  void didRemove(Route<dynamic> route, Route<dynamic>? previousRoute) => area._count(route, -1);
}

// 彈窗開在哪個導航器：預設最近的彈窗區；root=true 或沒有彈窗區時開在最上層（蓋整個畫面含底部分頁列）
NavigatorState _host(BuildContext context, {bool root = false}) =>
    root ? Navigator.of(context, rootNavigator: true) : (DialogArea._of(context)?._nav.currentState ?? Navigator.of(context, rootNavigator: true));

// 確認框 -------------------------------------------------------------------------------------------

Future<String> ask(BuildContext context, {required String title, String msg = '', String ok = '確認', String cancel = '取消', bool danger = false}) =>
    _messageBox<String>(context, title: title, msg: msg, buttons: [(cancel, _BtnType.info, 'cancel'), (ok, danger ? _BtnType.error : _BtnType.primary, 'confirm')], dismissValue: 'modal', dismissible: true);

// locked：只能按確認鍵（例如必須更新），點框外、返回鍵（iOS 右滑）都關不了；root=true 蓋住整個畫面（含底部分頁列）
Future<void> notice(BuildContext context, {required String title, String msg = '', String ok = '知道了', bool locked = false, bool root = false}) =>
    _messageBox<void>(context, title: title, msg: msg, buttons: [(ok, _BtnType.primary, null)], dismissValue: null, dismissible: !locked, root: root);

enum _BtnType { primary, info, error }

const _lockedRoute = 'locked-notice';

Future<T> _messageBox<T>(BuildContext context, {required String title, required String msg, required List<(String, _BtnType, T)> buttons, required T dismissValue, required bool dismissible, bool root = false}) async {
  final result = await _host(context, root: root).push<T>(PageRouteBuilder<T>(
    settings: RouteSettings(name: dismissible ? null : _lockedRoute),
    opaque: false,
    barrierDismissible: dismissible,
    barrierColor: const Color(0x00000000),
    transitionDuration: _duration,
    reverseTransitionDuration: _duration,
    pageBuilder: (context, animation, _) => PopScope(
      // 鎖定的提示框擋住返回鍵（計劃第七節管理者決定 2026-11-22：現有 App 按返回鍵會離開頁面、繞過提示框）
      canPop: dismissible,
      child: _MessageBox<T>(animation: animation, title: title, msg: msg, buttons: buttons, onModal: dismissible ? () => Navigator.of(context).pop(dismissValue) : null),
    ),
  ));
  return result ?? dismissValue;
}

class _MessageBox<T> extends StatelessWidget {
  const _MessageBox({required this.animation, required this.title, required this.msg, required this.buttons, this.onModal});
  final Animation<double> animation;
  final String title, msg;
  final List<(String, _BtnType, T)> buttons;
  final VoidCallback? onModal;
  @override
  Widget build(BuildContext context) {
    final curve = animation.drive(CurveTween(curve: _ease));
    final actions = <Widget>[];
    for (var i = 0; i < buttons.length; i++) {
      if (i > 0) actions.add(const SizedBox(width: 16));
      final (text, type, value) = buttons[i];
      actions.add(Expanded(child: _WotButton(text: text, type: type, onTap: () => Navigator.of(context).pop(value))));
    }
    return Stack(children: [
      Positioned.fill(child: MaskNavBar(animation: animation, child: GestureDetector(onTap: onModal, child: FadeTransition(opacity: curve, child: const ColoredBox(color: _overlay))))),
      Center(
        child: FadeTransition(
          opacity: curve,
          child: ScaleTransition(
            scale: Tween(begin: .8, end: 1.0).animate(curve),
            child: Container(
              width: 300,
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(color: C.card, borderRadius: BorderRadius.circular(R.panel)),
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(24, 25, 24, 0),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    if (title.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 5, bottom: 10), child: Text(title, textAlign: TextAlign.center, style: ts(18, weight: FontWeight.w500, height: 20 / 18))),
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxHeight: 264),
                      child: SingleChildScrollView(child: Text(msg, textAlign: TextAlign.center, style: ts(Fs.body, color: C.ink2, height: 20 / Fs.body))),
                    ),
                  ]),
                ),
                Padding(padding: const EdgeInsets.all(24), child: Row(children: actions)),
              ]),
            ),
          ),
        ),
      ),
    ]);
  }
}

// wd-button medium（高 36、左右 16、字 14 一般粗細、圓角 4，choice.js 傳 round:false）；按下時蓋一層 15% 黑
class _WotButton extends StatefulWidget {
  const _WotButton({required this.text, required this.type, required this.onTap});
  final String text;
  final _BtnType type;
  final VoidCallback onTap;
  @override
  State<_WotButton> createState() => _WotButtonState();
}

class _WotButtonState extends State<_WotButton> {
  bool down = false;
  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (widget.type) {
      _BtnType.primary => (C.jade, const Color(0xFFFFFFFF)),
      _BtnType.error => (C.overdue, const Color(0xFFFFFFFF)),
      _BtnType.info => (const Color(0xFFF0F0F0), const Color(0xFF000000)),
    };
    return GestureDetector(
      onTapDown: (_) => setState(() => down = true),
      onTapUp: (_) => setState(() => down = false),
      onTapCancel: () => setState(() => down = false),
      onTap: widget.onTap,
      child: Container(
        height: 36,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(R.control)),
        foregroundDecoration: BoxDecoration(color: Color.fromRGBO(0, 0, 0, down ? .15 : 0), borderRadius: BorderRadius.circular(R.control)),
        child: Center(child: Text(widget.text, softWrap: false, overflow: TextOverflow.visible, style: ts(Fs.body, color: fg, height: 1))),
      ),
    );
  }
}

// 版本更新專屬彈窗（方案 A · 深綠標頭卡片，嚴格遵守 tokens.dart 色票與五級字號＋四層字重 w700→w600→w500→w400）。
// force=true 時開在最上層導航器（root=true）並鎖定返回／點框外，蓋住底部分頁列與頂部導航列。
Future<String> showUpdateDialog(
  BuildContext context, {
  required String versionName,
  required String title,
  String msg = '',
  required String ok,
  String? cancel,
  bool force = false,
}) async {
  final dismissible = !force;
  final result = await _host(context, root: force).push<String>(PageRouteBuilder<String>(
    settings: RouteSettings(name: dismissible ? null : _lockedRoute),
    opaque: false,
    barrierDismissible: dismissible,
    barrierColor: const Color(0x00000000),
    transitionDuration: _duration,
    reverseTransitionDuration: _duration,
    pageBuilder: (context, animation, _) => PopScope(
      canPop: dismissible,
      child: _UpdateDialog(
        animation: animation,
        versionName: versionName,
        title: title,
        msg: msg,
        ok: ok,
        cancel: cancel,
        force: force,
        onModal: dismissible ? () => Navigator.of(context).pop('modal') : null,
      ),
    ),
  ));
  return result ?? 'modal';
}

class _UpdateDialog extends StatelessWidget {
  const _UpdateDialog({
    required this.animation,
    required this.versionName,
    required this.title,
    required this.msg,
    required this.ok,
    required this.cancel,
    required this.force,
    this.onModal,
  });
  final Animation<double> animation;
  final String versionName, title, msg, ok;
  final String? cancel;
  final bool force;
  final VoidCallback? onModal;

  @override
  Widget build(BuildContext context) {
    final curve = animation.drive(CurveTween(curve: _ease));
    final badgeColor = force ? C.onDeepDue : C.onDeepOk;
    return Stack(children: [
      Positioned.fill(
        child: MaskNavBar(
          animation: animation,
          child: GestureDetector(
            onTap: onModal,
            child: FadeTransition(opacity: curve, child: const ColoredBox(color: _overlay)),
          ),
        ),
      ),
      Center(
        child: FadeTransition(
          opacity: curve,
          child: ScaleTransition(
            scale: Tween(begin: .88, end: 1.0).animate(curve),
            child: Container(
              width: 300,
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(
                color: C.card,
                borderRadius: BorderRadius.circular(R.panel),
                boxShadow: Shadows.float,
              ),
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                // 深綠證件標頭區（C.jadeDeep → C.jade）
                Container(
                  padding: const EdgeInsets.fromLTRB(20, 16, 20, 16),
                  decoration: const BoxDecoration(
                    gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [C.jadeDeep, C.jade]),
                  ),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(color: C.onDeep.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(R.pill)),
                        child: Text(
                          'v$versionName',
                          style: ts(Fs.cap, weight: FontWeight.w600, color: C.card, height: 1.33, letterSpacing: 0.4)
                              .copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(color: badgeColor.withValues(alpha: 0.22), borderRadius: BorderRadius.circular(R.pill)),
                        child: Text(
                          force ? '必須更新' : '建議更新',
                          style: ts(Fs.cap, weight: FontWeight.w500, color: badgeColor, height: 1.33),
                        ),
                      ),
                    ]),
                    const SizedBox(height: 8),
                    Text(title, style: ts(Fs.title, weight: w700, color: C.card, height: 28 / Fs.title)),
                    const SizedBox(height: 4),
                    Text(
                      force ? '請更新至最新版以繼續使用' : '已有新版本可供下載',
                      style: ts(Fs.cap, weight: FontWeight.w400, color: C.onDeep2, height: 1.5),
                    ),
                  ]),
                ),
                // 白色內容與按鈕區
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    if (msg.isNotEmpty) ...[
                      Container(
                        padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
                        decoration: BoxDecoration(
                          color: force ? C.warnBg : C.paper,
                          borderRadius: BorderRadius.circular(R.card),
                          border: Border.all(color: force ? C.warnBorder : C.rule),
                        ),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text('更新內容', style: ts(Fs.cap, weight: FontWeight.w500, color: force ? C.due : C.ink2, height: 1.5)),
                          const SizedBox(height: 4),
                          ConstrainedBox(
                            constraints: const BoxConstraints(maxHeight: 200),
                            child: SingleChildScrollView(
                              child: Text(msg, style: ts(Fs.meta, weight: FontWeight.w400, color: C.ink, height: 20 / Fs.meta)),
                            ),
                          ),
                        ]),
                      ),
                      const SizedBox(height: 16),
                    ],
                    _UpdateActionButton(
                      text: ok,
                      primary: true,
                      onTap: () => Navigator.of(context).pop('confirm'),
                    ),
                    if (cancel != null && cancel!.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      _UpdateActionButton(
                        text: cancel!,
                        primary: false,
                        onTap: () => Navigator.of(context).pop('cancel'),
                      ),
                    ],
                  ]),
                ),
              ]),
            ),
          ),
        ),
      ),
    ]);
  }
}

class _UpdateActionButton extends StatefulWidget {
  const _UpdateActionButton({required this.text, required this.primary, required this.onTap});
  final String text;
  final bool primary;
  final VoidCallback onTap;
  @override
  State<_UpdateActionButton> createState() => _UpdateActionButtonState();
}

class _UpdateActionButtonState extends State<_UpdateActionButton> {
  bool down = false;
  @override
  Widget build(BuildContext context) => GestureDetector(
        onTapDown: (_) => setState(() => down = true),
        onTapUp: (_) => setState(() => down = false),
        onTapCancel: () => setState(() => down = false),
        onTap: widget.onTap,
        child: Container(
          height: widget.primary ? H.secondary : H.chip,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: widget.primary ? C.jade : (down ? C.paper : const Color(0x00000000)),
            borderRadius: BorderRadius.circular(R.card),
          ),
          foregroundDecoration: widget.primary
              ? BoxDecoration(color: Color.fromRGBO(0, 0, 0, down ? .15 : 0), borderRadius: BorderRadius.circular(R.card))
              : null,
          child: Text(
            widget.text,
            softWrap: false,
            style: widget.primary
                ? ts(Fs.body, weight: FontWeight.w600, color: C.card, height: 1)
                : ts(Fs.meta, weight: FontWeight.w400, color: C.ink3, height: 1),
          ),
        ),
      );
}

// 底部選單（.choice-sheet）-------------------------------------------------------------------------

class ChoiceItem {
  const ChoiceItem(this.title, [this.sub = '']);
  final String title, sub;
}

DateTime _closedAt = DateTime.fromMillisecondsSinceEpoch(0);

// 選項可以是 String 或 ChoiceItem；cancel 是關閉鍵文字（wd-action-sheet cancel-text，辦理進度頁寫「返回」）
Future<int> choose(BuildContext context, String title, List<Object> items, {String cancel = '取消'}) async {
  // 上一個選單剛收起（例如連續兩層選單），等動畫完成再打開，避免畫面閃動
  final wait = 300 - DateTime.now().difference(_closedAt).inMilliseconds;
  if (wait > 0) await Future<void>.delayed(Duration(milliseconds: wait));
  if (!context.mounted) return -1;
  final list = items.map((e) => e is ChoiceItem ? e : ChoiceItem('$e')).toList();
  final result = await _host(context).push<int>(PageRouteBuilder<int>(
    opaque: false,
    barrierDismissible: true,
    barrierColor: const Color(0x00000000),
    transitionDuration: _duration,
    reverseTransitionDuration: _duration,
    pageBuilder: (context, animation, _) => _Sheet(animation: animation, title: title, items: list, cancel: cancel),
  ));
  _closedAt = DateTime.now();
  return result ?? -1;
}

class _Sheet extends StatelessWidget {
  const _Sheet({required this.animation, required this.title, required this.items, this.cancel = '取消'});
  final Animation<double> animation;
  final String title, cancel;
  final List<ChoiceItem> items;
  @override
  Widget build(BuildContext context) {
    final curve = animation.drive(CurveTween(curve: _ease));
    final media = MediaQuery.of(context);
    void close([int index = -1]) => Navigator.of(context).pop(index);
    return LayoutBuilder(
      builder: (context, area) => Stack(children: [
        Positioned.fill(child: MaskNavBar(animation: animation, child: GestureDetector(onTap: close, child: FadeTransition(opacity: curve, child: const ColoredBox(color: _overlay))))),
        Align(
          alignment: Alignment.bottomCenter,
          child: SlideTransition(
            position: Tween(begin: const Offset(0, 1), end: Offset.zero).animate(curve),
            // wd-popup：透明底，下內距是所在 WebView 的底部安全區（子頁 34、分頁頁面 0），整塊一起滑入
            child: Container(
              width: media.size.width >= 780 ? 640 : double.infinity,
              padding: EdgeInsets.only(bottom: media.padding.bottom),
              // .wd-action-sheet：wot 1.14 有選項時的行內樣式 margin:0 10px 10px、border-radius:16px（現有 App 截圖量得左右 10、
              // 底距安全區 10、四角圓角 16）；padding-bottom:1px
              child: Container(
                margin: const EdgeInsets.fromLTRB(_sheetGap, 0, _sheetGap, _sheetGap),
                padding: const EdgeInsets.only(bottom: 1),
                clipBehavior: Clip.antiAlias,
                decoration: BoxDecoration(color: C.card, borderRadius: BorderRadius.circular(_sheetRadius)),
                child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  if (title.isNotEmpty)
                    SizedBox(
                      height: 56,
                      child: Stack(children: [
                        Padding(padding: const EdgeInsets.fromLTRB(16, 0, 48, 0), child: Align(alignment: Alignment.centerLeft, child: Text(title, style: ts(18, weight: w800, height: 1)))),
                        // wd-action-sheet__close：「add」圖示轉 -45° 成 ×，top 25、right 15、16px、rgba(0,0,0,.65)
                        Positioned(top: 25 - 4, right: 15 - 4, child: GestureDetector(behavior: HitTestBehavior.opaque, onTap: close, child: const Padding(padding: EdgeInsets.all(4), child: _CloseIcon()))),
                      ]),
                    ),
                  ConstrainedBox(
                    constraints: BoxConstraints(maxHeight: area.maxHeight * .5), // max-height:50vh（WebView 的高，即彈窗區的高）
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [for (var i = 0; i < items.length; i++) _Action(item: items[i], onTap: () => close(i))]),
                    ),
                  ),
                  _Cancel(text: cancel, onTap: close),
                ]),
              ),
            ),
          ),
        ),
      ]),
    );
  }
}

class _CloseIcon extends StatelessWidget {
  const _CloseIcon();
  @override
  Widget build(BuildContext context) => CustomPaint(size: const Size(16, 16), painter: _CrossPainter());
}

class _CrossPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size s) {
    final p = Paint()..color = const Color(0xA6000000)..strokeWidth = 1.5..strokeCap = StrokeCap.round;
    canvas.drawLine(Offset(s.width * .2, s.height * .2), Offset(s.width * .8, s.height * .8), p);
    canvas.drawLine(Offset(s.width * .8, s.height * .2), Offset(s.width * .2, s.height * .8), p);
  }
  @override
  bool shouldRepaint(_CrossPainter old) => false;
}

// .choice-sheet 的選項：左對齊卡片，最少高 48、下距 8、內距 12 14、細線、圓角 8；按下時紙色底
class _Action extends StatefulWidget {
  const _Action({required this.item, required this.onTap});
  final ChoiceItem item;
  final VoidCallback onTap;
  @override
  State<_Action> createState() => _ActionState();
}

class _ActionState extends State<_Action> {
  bool down = false;
  @override
  Widget build(BuildContext context) => GestureDetector(
        onTapDown: (_) => setState(() => down = true),
        onTapUp: (_) => setState(() => down = false),
        onTapCancel: () => setState(() => down = false),
        onTap: widget.onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 48),
          margin: const EdgeInsets.only(bottom: 8),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(color: down ? C.paper : C.card, border: Border.all(color: C.rule), borderRadius: BorderRadius.circular(R.card)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            Text(widget.item.title, style: ts(Fs.h, weight: w700, height: 1.4)),
            if (widget.item.sub.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text(widget.item.sub, style: ts(Fs.meta, color: C.ink2, height: 1.5))),
          ]),
        ),
      );
}

// 取消鍵：寬度扣去左右 16、下距 16、高 44、淺綠底綠字、16px 粗 700、圓角 4；按下時紙色底
class _Cancel extends StatefulWidget {
  const _Cancel({required this.onTap, this.text = '取消'});
  final VoidCallback onTap;
  final String text;
  @override
  State<_Cancel> createState() => _CancelState();
}

class _CancelState extends State<_Cancel> {
  bool down = false;
  @override
  Widget build(BuildContext context) => GestureDetector(
        onTapDown: (_) => setState(() => down = true),
        onTapUp: (_) => setState(() => down = false),
        onTapCancel: () => setState(() => down = false),
        onTap: widget.onTap,
        child: Container(
          height: 44,
          margin: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          decoration: BoxDecoration(color: down ? C.paper : C.jadeSoft, borderRadius: BorderRadius.circular(R.control)),
          child: Center(child: Text(widget.text, style: ts(Fs.h, weight: w700, color: C.jade, height: 1))),
        ),
      );
}
