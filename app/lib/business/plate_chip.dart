// 車牌徽章：縮小版模擬真實車牌（內地按 GA 36—2018 比例與字槽排版，含金屬漸層、邊框、光澤與錨釘），一比一對應 mobile/src/components/PlateChip.vue。
import 'package:flutter/widgets.dart';
import '../ui/tokens.dart';
import 'css.dart';

enum PlateKind { mainland, hk, mo, unknown }

enum PlateChipSize { sm, md, lg }

class PlateChip extends StatelessWidget {
  const PlateChip({super.key, this.plate = '', this.region = '', this.size = PlateChipSize.md});
  final String plate;
  // '內地'、'香港'、'澳門'；空字串時按號碼自動判斷，其他值當判斷不了
  final String region;
  final PlateChipSize size;

  static const _mm = 440.0;
  static const _lefts = [15.5, 72.5, 151.5, 208.5, 265.5, 322.5, 379.5];

  static String shownOf(String plate) => plate.trim().isEmpty ? '待補充' : plate.trim();

  // 澳門車牌統一顯示成 XX-XX-XX（如 MA-12-34、M-12-34）
  static String formatMacau(String value) {
    final compact = value.trim().toUpperCase().replaceAll(RegExp(r'[\s\-]+'), '');
    final m = RegExp(r'^([A-Z]{1,2})(\d{2})(\d{2})$').firstMatch(compact);
    return m == null ? value.trim() : '${m[1]}-${m[2]}-${m[3]}';
  }

  // 香港車牌字母與數字間加一格（如 EF 1074、QR 1259）
  static String formatHk(String value) {
    final compact = value.trim().toUpperCase().replaceAll(RegExp(r'\s+'), '');
    final m = RegExp(r'^([A-Z]{1,2})(\d{1,4})$').firstMatch(compact);
    return m == null ? value.trim() : '${m[1]} ${m[2]}';
  }

  // 內地兩地牌補上分隔點（如 粵Z·C114港）
  static String formatMainland(String value) {
    final compact = value.trim().toUpperCase().replaceAll(RegExp(r'[\s·•.\-]'), '').replaceFirst(RegExp('^粤'), '粵');
    final m = RegExp(r'^([粵][A-Z])([A-Z0-9]{4}[港澳])$').firstMatch(compact);
    return m == null ? value.trim() : '${m[1]}·${m[2]}';
  }

  static List<String> mainlandCharsOf(String value) {
    final compact = value.trim().toUpperCase().replaceAll(RegExp(r'[\s·•.\-]'), '').replaceFirst(RegExp('^粤'), '粵');
    final m = RegExp(r'^([粵])([A-Z])([A-Z0-9]{4})([港澳])$').firstMatch(compact);
    return m == null ? const [] : [m[1]!, m[2]!, ...m[3]!.split(''), m[4]!];
  }

  static PlateKind kindOf(String plate, [String region = '']) {
    if (region.isNotEmpty) return const {'內地': PlateKind.mainland, '香港': PlateKind.hk, '澳門': PlateKind.mo}[region] ?? PlateKind.unknown;
    if (plate.trim().isEmpty) return PlateKind.unknown;
    final text = shownOf(plate).toUpperCase();
    if (RegExp('^[一-龥]').hasMatch(text)) return PlateKind.mainland;
    if (RegExp(r'^M[A-Z]?[-\s]?\d{2}[-\s]?\d{2}$').hasMatch(text)) return PlateKind.mo;
    if (RegExp(r'^[A-Z0-9 ]{1,8}$').hasMatch(text)) return PlateKind.hk;
    return PlateKind.unknown;
  }

  static const _label = {PlateKind.mainland: '內地車牌', PlateKind.hk: '香港車牌', PlateKind.mo: '澳門車牌', PlateKind.unknown: '車牌'};

  @override
  Widget build(BuildContext context) {
    final raw = shownOf(plate), kind = kindOf(plate, region);
    final shown = switch (kind) {
      PlateKind.mo => formatMacau(raw),
      PlateKind.hk => formatHk(raw),
      PlateKind.mainland => formatMainland(raw),
      PlateKind.unknown => raw,
    };
    final chars = kind == PlateKind.mainland ? mainlandCharsOf(raw) : const <String>[];
    final isGa = chars.length == 7;

    if (isGa) {
      final (w, h, radius, rivetSize, latinFs, hanFs, dotSize) = switch (size) {
        PlateChipSize.sm => (76.0, 24.0, 3.0, 2.0, 14.5, 10.5, 2.2),
        PlateChipSize.md => (94.0, 30.0, 4.0, 2.6, 18.0, 13.0, 3.0),
        PlateChipSize.lg => (114.0, 36.0, 5.0, 3.2, 21.5, 15.5, 3.6),
      };
      return Semantics(
        label: '${_label[kind]} $shown',
        excludeSemantics: true,
        child: SizedBox(
          width: w,
          height: h,
          child: CustomPaint(
            painter: _PlateChipPainter(kind: kind, radius: radius, rivetSize: rivetSize, dotSize: dotSize, drawDot: true),
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                for (var i = 0; i < 7; i++)
                  Positioned(
                    left: _lefts[i] / _mm * w,
                    width: 45.0 / _mm * w,
                    top: h * 0.21,
                    height: h * 0.58,
                    child: Center(
                      child: Transform.scale(
                        scaleX: RegExp('[一-鿿]').hasMatch(chars[i]) ? 0.62 : 0.66,
                        child: Text(
                          chars[i],
                          maxLines: 1,
                          softWrap: false,
                          overflow: TextOverflow.visible,
                          textScaler: TextScaler.noScaling,
                          style: TextStyle(
                            fontFamily: RegExp('[一-鿿]').hasMatch(chars[i]) ? appSystemFont : 'DIN Alternate',
                            fontFamilyFallback: fontFallback,
                            fontSize: RegExp('[一-鿿]').hasMatch(chars[i]) ? hanFs : latinFs,
                            fontWeight: w700,
                            height: 1.0,
                            decoration: TextDecoration.none,
                            color: const Color(0xFFF5F5F5),
                            shadows: const [
                              Shadow(offset: Offset(0, -0.4), color: Color(0x59FFFFFF)),
                              Shadow(offset: Offset(0, 1.0), blurRadius: 1.0, color: Color(0xE6000000)),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      );
    }

    final (fs, h, hPad, radius, rivetSize) = switch (size) {
      PlateChipSize.sm => (11.0, 21.0, 10.0, 3.0, 2.0),
      PlateChipSize.md => (13.0, 26.0, 13.0, 4.0, 2.6),
      PlateChipSize.lg => (15.0, 31.0, 15.0, 5.0, 3.2),
    };
    final (fg, weight, scaleX) = switch (kind) {
      PlateKind.mainland => (const Color(0xFFF5F5F5), w800, 0.92),
      PlateKind.hk => (const Color(0xFF111111), w800, 0.88),
      PlateKind.mo => (const Color(0xFFF5F5F5), w800, 0.90),
      PlateKind.unknown => (C.ink3, w700, 1.0),
    };
    return Semantics(
      label: '${_label[kind]} $shown',
      excludeSemantics: true,
      child: CustomPaint(
        painter: _PlateChipPainter(kind: kind, radius: radius, rivetSize: rivetSize),
        child: SizedBox(
          height: h,
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: kind == PlateKind.unknown ? hPad - 3 : hPad),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                Transform.scale(
                  scaleX: scaleX,
                  child: Text(
                    shown,
                    maxLines: 1,
                    softWrap: false,
                    textScaler: TextScaler.noScaling,
                    style: ts(fs, weight: weight, color: fg, height: cssLineHeight(fs, 1.2), letterSpacing: fs * .04)
                        .copyWith(fontFamily: kind == PlateKind.mo ? 'DIN Alternate' : appSystemFont, fontFeatures: const [FontFeature.tabularFigures()]),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _PlateChipPainter extends CustomPainter {
  _PlateChipPainter({required this.kind, required this.radius, required this.rivetSize, this.dotSize = 0, this.drawDot = false});
  final PlateKind kind;
  final double radius;
  final double rivetSize;
  final double dotSize;
  final bool drawDot;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final rrect = RRect.fromRectAndRadius(rect, Radius.circular(radius));

    if (kind == PlateKind.unknown) {
      canvas.drawRRect(rrect, Paint()..color = C.mutedBg);
      canvas.drawRRect(
        RRect.fromRectAndRadius(rect.deflate(0.5), Radius.circular(radius)),
        Paint()..style = PaintingStyle.stroke..strokeWidth = 1..color = C.rule,
      );
      return;
    }

    // 柔和外陰影
    canvas.drawRRect(
      rrect.shift(const Offset(0, 1.2)),
      Paint()..color = const Color(0x45000000)..maskFilter = const MaskFilter.blur(BlurStyle.normal, 2.0),
    );

    canvas.save();
    canvas.clipRRect(rrect);

    // 金屬漸層底色
    final grad = switch (kind) {
      PlateKind.mainland => const LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFF282828), Color(0xFF0B0B0B), Color(0xFF151515)], stops: [0.0, 0.45, 1.0]),
      PlateKind.hk => const LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFFFFD83A), Color(0xFFF6C400), Color(0xFFEAB900)], stops: [0.0, 0.55, 1.0]),
      PlateKind.mo => const LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xFF282828), Color(0xFF0F0F0F), Color(0xFF181818)], stops: [0.0, 0.48, 1.0]),
      PlateKind.unknown => const LinearGradient(colors: [C.mutedBg, C.mutedBg]),
    };
    canvas.drawRect(rect, Paint()..shader = grad.createShader(rect));

    // 斜向反光光澤
    final sheen = LinearGradient(
      begin: Alignment.topLeft,
      end: Alignment.bottomRight,
      colors: kind == PlateKind.hk
          ? const [Color(0x61FFFFFF), Color(0x1AFFFFFF), Color(0x00FFFFFF)]
          : const [Color(0x38FFFFFF), Color(0x0FFFFFFF), Color(0x00FFFFFF)],
      stops: const [0.0, 0.34, 0.37],
    );
    canvas.drawRect(rect, Paint()..shader = sheen.createShader(rect));

    // 內框或外邊框
    if (kind == PlateKind.mainland || kind == PlateKind.mo) {
      final rimColor = kind == PlateKind.mainland ? const Color(0xFFF2F2F2) : const Color(0xD9D7DADE);
      canvas.drawRRect(
        RRect.fromRectAndRadius(rect.deflate(1.5), Radius.circular((radius - 1.5).clamp(1.0, radius))),
        Paint()..style = PaintingStyle.stroke..strokeWidth = 1.0..color = rimColor,
      );
    } else if (kind == PlateKind.hk) {
      canvas.drawRRect(
        RRect.fromRectAndRadius(rect.deflate(0.5), Radius.circular(radius)),
        Paint()..style = PaintingStyle.stroke..strokeWidth = 1.0..color = const Color(0x8C3C2D00),
      );
    }

    // 內地車牌分隔圓點（GA 36—2018 30.57% 處）
    if (drawDot && dotSize > 0) {
      final center = Offset(size.width * 0.3057, size.height / 2);
      canvas.drawCircle(center.translate(0, 0.6), dotSize / 2, Paint()..color = const Color(0xD9000000));
      canvas.drawCircle(center, dotSize / 2, Paint()..color = const Color(0xFFF5F5F5));
    }

    // 模擬真實金屬錨釘
    final r = rivetSize / 2;
    void drawRivet(Offset center) {
      final rivetRect = Rect.fromCircle(center: center, radius: r);
      canvas.drawCircle(center, r + 0.4, Paint()..color = const Color(0x8C000000));
      canvas.drawCircle(
        center,
        r,
        Paint()
          ..shader = const RadialGradient(
            center: Alignment(-0.3, -0.3),
            colors: [Color(0xFFF4F4F4), Color(0xFF7C7C7C)],
          ).createShader(rivetRect),
      );
    }

    if (kind == PlateKind.mainland && drawDot) {
      final x1 = size.width * 0.182, x2 = size.width * 0.796;
      final insetY = size.height <= 25 ? 3.4 : size.height >= 35 ? 5.2 : 4.4;
      drawRivet(Offset(x1, insetY));
      drawRivet(Offset(x2, insetY));
      drawRivet(Offset(x1, size.height - insetY));
      drawRivet(Offset(x2, size.height - insetY));
    } else if (kind == PlateKind.hk) {
      drawRivet(Offset(5.5, 4.6));
      drawRivet(Offset(size.width - 5.5, 4.6));
    } else if (kind == PlateKind.mo) {
      drawRivet(Offset(5.8, size.height / 2));
      drawRivet(Offset(size.width - 5.8, size.height / 2));
    }

    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant _PlateChipPainter old) =>
      old.kind != kind || old.radius != radius || old.rivetSize != rivetSize || old.dotSize != dotSize || old.drawDot != drawDot;
}
