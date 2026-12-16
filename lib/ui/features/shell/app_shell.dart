import 'package:material_ui/material_ui.dart';

import '../../app_controller.dart';
import '../../core/theme/app_theme.dart';
import '../account/account_page.dart';
import '../dashboard/dashboard_page.dart';
import '../sniffer/sniffer_page.dart';

class AppShell extends StatefulWidget {
  const AppShell({super.key, required this.controller});

  final AppController controller;

  @override
  State<AppShell> createState() => _AppShellState();
}

class _AppShellState extends State<AppShell> {
  int _tabIndex = 0;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final ctrl = widget.controller;

    final pages = [
      DashboardPage(
        controller: ctrl,
        onGoToAccount: () => setState(() => _tabIndex = 2),
        onGoToSniffer: () => setState(() => _tabIndex = 1),
      ),
      SnifferPage(controller: ctrl),
      AccountPage(controller: ctrl),
    ];

    return LayoutBuilder(
      builder: (context, constraints) {
        final isDesktop = constraints.maxWidth >= 780;

        if (isDesktop) {
          return Scaffold(
            body: Row(
              children: [
                _DesktopSidebar(
                  controller: ctrl,
                  selectedIndex: _tabIndex,
                  onSelect: (idx) => setState(() => _tabIndex = idx),
                ),
                VerticalDivider(width: 1, color: c.border),
                Expanded(
                  child: IndexedStack(
                    index: _tabIndex,
                    children: pages,
                  ),
                ),
              ],
            ),
          );
        }

        // Mobile / Android / Narrow Window layout
        return Scaffold(
          appBar: AppBar(
            titleSpacing: 16,
            title: Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(8),
                  child: Image.asset(
                    'assets/icon.png',
                    width: 28,
                    height: 28,
                    fit: BoxFit.cover,
                  ),
                ),
                const SizedBox(width: 10),
                const Text('DNF 领奖助手'),
              ],
            ),
            actions: [
              ListenableBuilder(
                listenable: ctrl,
                builder: (_, _) {
                  final mode = ctrl.settings.themeMode;
                  final icon = switch (mode) {
                    'light' => Icons.light_mode_outlined,
                    'system' => Icons.contrast_rounded,
                    _ => Icons.dark_mode_outlined,
                  };
                  return IconButton(
                    tooltip: '切换主题',
                    icon: Icon(icon, size: 20, color: c.textSecondary),
                    onPressed: ctrl.toggleThemeMode,
                  );
                },
              ),
              const SizedBox(width: 4),
            ],
          ),
          body: IndexedStack(
            index: _tabIndex,
            children: pages,
          ),
          bottomNavigationBar: Container(
            decoration: BoxDecoration(
              border: Border(top: BorderSide(color: c.border)),
            ),
            child: NavigationBar(
              selectedIndex: _tabIndex,
              onDestinationSelected: (idx) => setState(() => _tabIndex = idx),
              destinations: const [
                NavigationDestination(
                  icon: Icon(Icons.card_giftcard_outlined),
                  selectedIcon: Icon(Icons.card_giftcard_rounded),
                  label: '领奖',
                ),
                NavigationDestination(
                  icon: Icon(Icons.radar_outlined),
                  selectedIcon: Icon(Icons.radar_rounded),
                  label: '采集',
                ),
                NavigationDestination(
                  icon: Icon(Icons.person_outline_rounded),
                  selectedIcon: Icon(Icons.person_rounded),
                  label: '账号',
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _DesktopSidebar extends StatelessWidget {
  const _DesktopSidebar({
    required this.controller,
    required this.selectedIndex,
    required this.onSelect,
  });

  final AppController controller;
  final int selectedIndex;
  final ValueChanged<int> onSelect;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Container(
      width: 224,
      color: c.surface,
      padding: const EdgeInsets.fromLTRB(14, 18, 14, 16),
      child: ListenableBuilder(
        listenable: controller,
        builder: (context, _) {
          final auth = controller.auth;
          final loggedIn = auth?.loggedIn == true;
          final modeLabel = switch (controller.settings.themeMode) {
            'light' => '浅色模式',
            'system' => '跟随系统',
            _ => '暗黑模式',
          };
          final modeIcon = switch (controller.settings.themeMode) {
            'light' => Icons.light_mode_outlined,
            'system' => Icons.contrast_rounded,
            _ => Icons.dark_mode_outlined,
          };

          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Brand header
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 6),
                child: Row(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(11),
                      child: Image.asset(
                        'assets/icon.png',
                        width: 36,
                        height: 36,
                        fit: BoxFit.cover,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'DNF 领奖助手',
                            style: TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w700,
                              color: c.textPrimary,
                              letterSpacing: -0.2,
                            ),
                          ),
                          Text(
                            'Windows · Android',
                            style: TextStyle(fontSize: 11, color: c.textMuted),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 22),

              _SidebarNavItem(
                icon: Icons.card_giftcard_rounded,
                label: '一键领奖',
                selected: selectedIndex == 0,
                badge: controller.isRunning ? '运行中' : null,
                onTap: () => onSelect(0),
              ),
              const SizedBox(height: 4),
              _SidebarNavItem(
                icon: Icons.radar_rounded,
                label: '活动采集',
                selected: selectedIndex == 1,
                badge: controller.capturedRequests.isNotEmpty
                    ? '${controller.capturedRequests.length}'
                    : null,
                onTap: () => onSelect(1),
              ),
              const SizedBox(height: 4),
              _SidebarNavItem(
                icon: Icons.person_rounded,
                label: '账号与设置',
                selected: selectedIndex == 2,
                onTap: () => onSelect(2),
              ),

              const Spacer(),

              // Quick account status pill
              InkWell(
                onTap: () => onSelect(2),
                borderRadius: BorderRadius.circular(12),
                child: Container(
                  padding: const EdgeInsets.all(11),
                  decoration: BoxDecoration(
                    color: c.surfaceElevated,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: c.border),
                  ),
                  child: Row(
                    children: [
                      Container(
                        width: 8,
                        height: 8,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: loggedIn ? c.success : c.warn,
                        ),
                      ),
                      const SizedBox(width: 9),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              loggedIn
                                  ? (auth?.account.nickname ??
                                      'QQ ${auth?.account.uin ?? ''}')
                                  : '未登录 QQ',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w600,
                                color: c.textPrimary,
                              ),
                            ),
                            Text(
                              loggedIn
                                  ? (auth?.account.roleName.isNotEmpty == true
                                      ? '${auth!.account.areaName} · ${auth.account.roleName}'
                                      : '点击绑定领奖角色')
                                  : '点击去扫码双登',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style:
                                  TextStyle(fontSize: 11, color: c.textMuted),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 8),

              // Theme switch
              InkWell(
                onTap: controller.toggleThemeMode,
                borderRadius: BorderRadius.circular(10),
                child: Padding(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  child: Row(
                    children: [
                      Icon(modeIcon, size: 16, color: c.textSecondary),
                      const SizedBox(width: 8),
                      Text(
                        modeLabel,
                        style: TextStyle(fontSize: 12, color: c.textSecondary),
                      ),
                      const Spacer(),
                      Text(
                        'v2.0',
                        style: TextStyle(fontSize: 11, color: c.textMuted),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _SidebarNavItem extends StatelessWidget {
  const _SidebarNavItem({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
    this.badge,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;
  final String? badge;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Material(
      color: selected ? c.goldSoft : Colors.transparent,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
          child: Row(
            children: [
              Icon(
                icon,
                size: 19,
                color: selected ? c.gold : c.textSecondary,
              ),
              const SizedBox(width: 11),
              Expanded(
                child: Text(
                  label,
                  style: TextStyle(
                    fontSize: 13.5,
                    fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                    color: selected ? c.gold : c.textPrimary,
                  ),
                ),
              ),
              if (badge != null)
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                  decoration: BoxDecoration(
                    color: c.goldSoft,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    badge!,
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w600,
                      color: c.gold,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
