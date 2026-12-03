// 底部四個分頁：懸浮毛玻璃膠囊（iOS 26 Liquid Glass 風格；選中淡翡翠綠膠囊滑動跟隨＋圖示輕微彈跳）。
// 各分頁保留原來的狀態（和 uni-app switchTab 一樣）；尊重系統減少動態效果設定。
import 'dart:ui';
import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';
import '../business/support_unread.dart';
import '../ui/tokens.dart';

class TabItem {
  const TabItem(this.text, this.icon);
  final String text, icon;
  String get normal => 'assets/tabbar/$icon-normal.png';
  String get selected => 'assets/tabbar/$icon-selected.png';
}

const tabItems = [TabItem('首頁', 'home'), TabItem('牌照', 'vehicle'), TabItem('公司', 'company'), TabItem('我的', 'me')];

class BottomTabs extends StatelessWidget {
  const BottomTabs({super.key, required this.index, required this.onTap, this.badges = const {}});
  final int index;
  final ValueChanged<int> onTap;
  // 分頁紅點上的字（uni.setTabBarBadge）：分頁位置 → 字；「我的」分頁用來顯示線上客服的未讀數
  final Map<int, String> badges;

  @override
  Widget build(BuildContext context) {
    final bottom = MediaQuery.paddingOf(context).bottom;
    final bottomMargin = bottom > Shell.tabOuterBottomMin ? bottom : Shell.tabOuterBottomMin;
    final reduce = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    final pillDuration = reduce ? Duration.zero : const Duration(milliseconds: 240);
    final iconDuration = reduce ? Duration.zero : const Duration(milliseconds: 220);
    final count = tabItems.length;
    final alignX = count <= 1 ? 0.0 : -1.0 + (2.0 * index / (count - 1));
    return Padding(
      padding: EdgeInsets.fromLTRB(Shell.tabOuterHorizontal, 0, Shell.tabOuterHorizontal, bottomMargin),
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(Shell.tabRadius),
          boxShadow: const [
            BoxShadow(color: Shell.tabShadow, offset: Offset(0, 10), blurRadius: 28),
            BoxShadow(color: Shell.tabShadowClose, offset: Offset(0, 2), blurRadius: 6),
          ],
        ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(Shell.tabRadius),
          child: BackdropFilter(
            filter: ImageFilter.blur(sigmaX: 28, sigmaY: 28),
            child: Container(
              key: const ValueKey('tab-bar'),
              height: Shell.tabHeight,
              padding: const EdgeInsets.all(Shell.tabInnerPad),
              decoration: BoxDecoration(
                color: Shell.tabGlassFill,
                borderRadius: BorderRadius.circular(Shell.tabRadius),
                border: Border.all(color: Shell.tabBorder, width: 1),
              ),
              child: Stack(children: [
                // 選中膠囊背景：點擊分頁時平滑滑動跟隨
                AnimatedAlign(
                  duration: pillDuration,
                  curve: Curves.easeOutCubic,
                  alignment: Alignment(alignX, 0),
                  child: FractionallySizedBox(
                    widthFactor: 1 / count,
                    heightFactor: 1,
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        color: Shell.tabActiveBg,
                        borderRadius: BorderRadius.circular(Shell.tabActiveRadius),
                      ),
                    ),
                  ),
                ),
                Row(children: [
                  for (var i = 0; i < count; i++)
                    Expanded(
                      child: GestureDetector(
                        key: ValueKey('tab-$i'),
                        behavior: HitTestBehavior.opaque,
                        onTap: () => onTap(i),
                        child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                          Stack(clipBehavior: Clip.none, children: [
                            AnimatedScale(
                              scale: i == index ? 1.08 : 1.0,
                              duration: iconDuration,
                              curve: Curves.easeOutBack,
                              child: Image.asset(i == index ? tabItems[i].selected : tabItems[i].normal,
                                  width: Shell.tabIcon, height: Shell.tabIcon, filterQuality: FilterQuality.medium, gaplessPlayback: true),
                            ),
                            if (badges[i] != null) Positioned(top: -2, right: -4, child: TabBadge(badges[i]!)),
                          ]),
                          const SizedBox(height: Shell.tabSpacing),
                          AnimatedDefaultTextStyle(
                            duration: iconDuration,
                            curve: Curves.easeOut,
                            style: ts(Shell.tabFontSize, color: i == index ? C.tabSelected : C.tabText, weight: i == index ? FontWeight.w600 : FontWeight.w400, height: 1.25),
                            child: Text(tabItems[i].text, maxLines: 1),
                          ),
                        ]),
                      ),
                    ),
                ]),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}

// 有底部分頁的外殼：頁面鋪滿、底部分頁列以毛玻璃膠囊懸浮在上方，並補底部留白避免最後一項被遮住
class TabsShell extends StatefulWidget {
  const TabsShell(this.shell, {super.key});
  final StatefulNavigationShell shell;
  @override
  State<TabsShell> createState() => _TabsShellState();
}

class _TabsShellState extends State<TabsShell> {
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // 先載入八個圖示，第一次切換時不會閃一下
    for (final item in tabItems) {
      precacheImage(AssetImage(item.normal), context);
      precacheImage(AssetImage(item.selected), context);
    }
  }

  @override
  Widget build(BuildContext context) {
    final mq = MediaQuery.of(context);
    final floatBottom = (mq.padding.bottom > Shell.tabOuterBottomMin ? mq.padding.bottom : Shell.tabOuterBottomMin) + Shell.tabHeight + 12;
    return ColoredBox(
      color: C.paper,
      child: Stack(children: [
        Positioned.fill(
          child: MediaQuery(
            data: mq.copyWith(padding: mq.padding.copyWith(bottom: floatBottom)),
            child: widget.shell,
          ),
        ),
        // 「我的」分頁：客服回覆了有紅點（business/support_unread.dart）
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          child: ValueListenableBuilder<int>(
            valueListenable: SupportUnread.count,
            builder: (context, unread, _) => BottomTabs(
              index: widget.shell.currentIndex,
              onTap: (i) => widget.shell.goBranch(i),
              badges: {if (unread > 0) tabItems.length - 1: badgeText(unread)},
            ),
          ),
        ),
      ]),
    );
  }
}

// 分頁紅點：照 uni-app H5 的分頁紅點（tabBar.css .uni-tabbar__reddot.uni-tabbar__badge）：貼在圖示右上（上 2、右邊對齊後再往右移自身寬度的 40%），
// 高 16、最少寬 16、左右內距 2、圓角 16、紅底白字 12 號、置中不換行
class TabBadge extends StatelessWidget {
  const TabBadge(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Container(
        key: const ValueKey('tab-badge'),
        constraints: const BoxConstraints(minWidth: 16),
        height: 16,
        padding: const EdgeInsets.symmetric(horizontal: 2),
        decoration: BoxDecoration(color: C.tabBadge, borderRadius: BorderRadius.circular(16)),
        child: Center(widthFactor: 1, child: Text(text, softWrap: false, style: ts(12, color: C.card, height: 16 / 12))),
      );
}
