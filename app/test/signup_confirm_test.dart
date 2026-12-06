// 階段 2 註冊確認頁（Universal Links / App Links）：深層連結解析、確認開通、回報非本人、連結失效。
import 'dart:convert';
import 'package:dualplate/core/api.dart';
import 'package:dualplate/core/session.dart';
import 'package:dualplate/main.dart';
import 'package:dualplate/pages/login/login_page.dart';
import 'package:dualplate/pages/signup/signup_confirm_page.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _validToken = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
final _sent = <(String, String, Object?)>[];
Map<String, (int, Object)> _routes = {};

Future<http.Response> _handle(http.Request r) async {
  final body = r.body.isEmpty ? null : jsonDecode(r.body);
  _sent.add((r.method, r.url.path, body));
  final hit = _routes['${r.method} ${r.url.path}'] ?? _routes[r.url.path] ?? (200, <String, Object>{});
  return http.Response(jsonEncode(hit.$2), hit.$1, headers: {'content-type': 'application/json; charset=utf-8'});
}

Future<void> _settle(WidgetTester tester, [int n = 8]) async {
  for (var i = 0; i < n; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

Future<void> _openConfirm(WidgetTester tester) async {
  tester.view.physicalSize = const Size(1320, 2868);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  SharedPreferences.setMockInitialValues({});
  await Session.load();
  Session.debugSet();
  await tester.pumpWidget(const DualplateApp(initialLocation: '/signup-confirm/$_validToken'));
  await _settle(tester);
}

Future<void> _tapText(WidgetTester tester, String text) async {
  final f = find.text(text).last;
  await tester.ensureVisible(f);
  await tester.pump();
  await tester.tap(f, warnIfMissed: false);
  await _settle(tester);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  FlutterSecureStorage.setMockInitialValues({});

  setUp(() {
    _sent.clear();
    Api.client = MockClient(_handle);
    _routes = {
      'GET /api/public/signup-confirm/$_validToken': (
        200,
        {
          'status': '審批中',
          'name': '林生',
          'maskedPhone': '+852 9283 ****',
          'createdAt': '2026-12-06T14:15:00.000Z',
          'channel': 'ios_app',
          'channelLabel': 'iOS App',
        },
      ),
      'POST /api/public/signup-confirm/$_validToken/confirm': (200, {'status': '已批准', 'message': '帳戶已開通', 'channel': 'ios_app'}),
      'POST /api/public/signup-confirm/$_validToken/reject': (200, {'status': '已拒絕', 'message': '已取消該筆申請', 'channel': 'ios_app'}),
    };
  });

  test('冷啟動深層連結解析：支援相對路徑與完整 https 網址，拒絕無效格式', () {
    expect(signupConfirmDeepLink('/signup-confirm/$_validToken'), '/signup-confirm/$_validToken');
    expect(signupConfirmDeepLink('https://dualplate.masterappinc.com/signup-confirm/$_validToken'), '/signup-confirm/$_validToken');
    expect(signupConfirmDeepLink('/'), isNull);
    expect(signupConfirmDeepLink('/signup-confirm/too-short'), isNull);
    expect(signupConfirmDeepLink('/login'), isNull);
  });

  testWidgets('待確認狀態：顯示稱呼、遮蔽手機號碼、註冊來源與兩個按鈕', (tester) async {
    await _openConfirm(tester);
    expect(find.text('確認註冊申請'), findsOneWidget);
    expect(find.text('林生'), findsOneWidget);
    expect(find.text('+852 9283 ****'), findsOneWidget);
    expect(find.text('iOS App'), findsOneWidget);
    expect(find.text('確認是本人申請，立即開通'), findsOneWidget);
    expect(find.text('非本人申請'), findsOneWidget);
  });

  testWidgets('點確認是本人：送出 confirm 並切換為帳戶已開通，點立即登入進登入頁', (tester) async {
    await _openConfirm(tester);
    await _tapText(tester, '確認是本人申請，立即開通');
    expect(_sent.any((r) => r.$1 == 'POST' && r.$2 == '/api/public/signup-confirm/$_validToken/confirm'), isTrue);
    expect(find.text('帳戶已開通'), findsOneWidget);
    await _tapText(tester, '立即登入');
    expect(find.byType(LoginPage), findsOneWidget);
  });

  testWidgets('點非本人申請：送出 reject 並切換為已取消該筆申請', (tester) async {
    await _openConfirm(tester);
    await _tapText(tester, '非本人申請');
    expect(_sent.any((r) => r.$1 == 'POST' && r.$2 == '/api/public/signup-confirm/$_validToken/reject'), isTrue);
    expect(find.text('已取消該筆申請'), findsOneWidget);
  });

  testWidgets('連結無效或已過期（404）：顯示失效提示與返回登入', (tester) async {
    _routes['GET /api/public/signup-confirm/$_validToken'] = (404, {'error': '連結無效或已過期'});
    await _openConfirm(tester);
    expect(find.text('連結無效或已過期'), findsWidgets);
    expect(find.text('返回登入'), findsOneWidget);
  });
}
