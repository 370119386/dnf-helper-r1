import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../domain/models/activity_models.dart';
import '../../../domain/models/run_models.dart';
import '../../app_controller.dart';
import '../../core/theme/app_theme.dart';
import 'activity_editor_sheet.dart';

class DashboardPage extends StatefulWidget {
  const DashboardPage({
    super.key,
    required this.controller,
    required this.onGoToAccount,
    required this.onGoToSniffer,
  });

  final AppController controller;
  final VoidCallback onGoToAccount;
  final VoidCallback onGoToSniffer;

  @override
  State<DashboardPage> createState() => _DashboardPageState();
}

class _DashboardPageState extends State<DashboardPage> {
  String _selectedCategory = '全部';
  String _logFilter = 'all'; // 'all' | 'success' | 'error'
  final ScrollController _logScrollController = ScrollController();

  @override
  void dispose() {
    _logScrollController.dispose();
    super.dispose();
  }

  List<String> _buildCategories(List<ActivityConfig> list) {
    final cats = <String>{'全部'};
    for (final a in list) {
      if (a.category.trim().isNotEmpty) cats.add(a.category.trim());
    }
    return cats.toList();
  }

  Future<void> _openEditor([ActivityConfig? existing]) async {
    final res = await ActivityEditorSheet.show(context, initial: existing);
    if (res != null) {
      await widget.controller.upsertActivity(res);
    }
  }

  Future<void> _confirmDelete(ActivityConfig activity) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('删除活动'),
        content: Text('确定删除「${activity.name}」吗？'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('取消'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: context.colors.danger,
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('删除'),
          ),
        ],
      ),
    );
    if (ok == true) {
      await widget.controller.deleteActivity(activity.id);
    }
  }

  void _openMobileLogSheet() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: Colors.transparent,
      builder: (_) => DraggableScrollableSheet(
        initialChildSize: 0.78,
        minChildSize: 0.45,
        maxChildSize: 0.95,
        expand: false,
        builder: (_, scrollCtrl) => ListenableBuilder(
          listenable: widget.controller,
          builder: (ctx, _) => _LiveConsolePanel(
            controller: widget.controller,
            logFilter: _logFilter,
            onFilterChanged: (f) => setState(() => _logFilter = f),
            scrollController: scrollCtrl,
            isBottomSheet: true,
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ctrl = widget.controller;
    final c = context.colors;

    return ListenableBuilder(
      listenable: ctrl,
      builder: (context, _) {
        final activities = ctrl.activities;
        final categories = _buildCategories(activities);
        if (!categories.contains(_selectedCategory)) {
          _selectedCategory = '全部';
        }
        final filtered = _selectedCategory == '全部'
            ? activities
            : activities.where((a) => a.category == _selectedCategory).toList();
        final enabledCount = activities.where((a) => a.enabled).length;
        final totalStepCount = activities
            .where((a) => a.enabled)
            .fold<int>(0, (acc, a) => acc + a.enabledStepCount);

        return LayoutBuilder(
          builder: (context, constraints) {
            final isSplitDesktop = constraints.maxWidth >= 960;
            final pad = constraints.maxWidth >= 600 ? 20.0 : 14.0;

            final activitySection = Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Category chips + create button
                Row(
                  children: [
                    Expanded(
                      child: SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: categories.map((cat) {
                            final selected = cat == _selectedCategory;
                            return Padding(
                              padding: const EdgeInsets.only(right: 8),
                              child: ChoiceChip(
                                label: Text(cat),
                                selected: selected,
                                showCheckmark: false,
                                labelStyle: TextStyle(
                                  fontSize: 12,
                                  fontWeight: selected
                                      ? FontWeight.w600
                                      : FontWeight.w500,
                                  color: selected ? c.gold : c.textSecondary,
                                ),
                                selectedColor: c.goldSoft,
                                side: BorderSide(
                                  color: selected
                                      ? c.gold.withValues(alpha: 0.45)
                                      : c.border,
                                ),
                                onSelected: (_) =>
                                    setState(() => _selectedCategory = cat),
                              ),
                            );
                          }).toList(),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton.icon(
                      onPressed: () => _openEditor(),
                      icon: const Icon(Icons.add_rounded, size: 16),
                      label: const Text('新建'),
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 8,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Expanded(
                  child: filtered.isEmpty
                      ? _EmptyActivitiesCard(onGoToSniffer: widget.onGoToSniffer)
                      : ListView.separated(
                          padding: EdgeInsets.only(
                            bottom: isSplitDesktop ? 16 : 84,
                          ),
                          itemCount: filtered.length,
                          separatorBuilder: (_, _) =>
                              const SizedBox(height: 10),
                          itemBuilder: (_, idx) {
                            final activity = filtered[idx];
                            return _ActivityCard(
                              activity: activity,
                              running: ctrl.isRunning,
                              onToggle: (v) =>
                                  ctrl.toggleActivity(activity.id, v),
                              onRunSingle: () => ctrl.runSingle(activity.id),
                              onEdit: () => _openEditor(activity),
                              onDelete: () => _confirmDelete(activity),
                            );
                          },
                        ),
                ),
              ],
            );

            return Stack(
              children: [
                Padding(
                  padding: EdgeInsets.all(pad),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      _HeroBanner(
                        controller: ctrl,
                        enabledCount: enabledCount,
                        totalStepCount: totalStepCount,
                        compact: constraints.maxWidth < 600,
                        onGoToAccount: widget.onGoToAccount,
                        onGoToSniffer: widget.onGoToSniffer,
                      ),
                      if (ctrl.latestSummary != null) ...[
                        const SizedBox(height: 12),
                        _SummaryStrip(summary: ctrl.latestSummary!),
                      ],
                      const SizedBox(height: 14),
                      Expanded(
                        child: isSplitDesktop
                            ? Row(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  Expanded(flex: 7, child: activitySection),
                                  const SizedBox(width: 16),
                                  Expanded(
                                    flex: 5,
                                    child: _LiveConsolePanel(
                                      controller: ctrl,
                                      logFilter: _logFilter,
                                      onFilterChanged: (f) =>
                                          setState(() => _logFilter = f),
                                      scrollController: _logScrollController,
                                      isBottomSheet: false,
                                    ),
                                  ),
                                ],
                              )
                            : activitySection,
                      ),
                    ],
                  ),
                ),
                // Mobile floating console dock bar
                if (!isSplitDesktop && (ctrl.isRunning || ctrl.logs.isNotEmpty))
                  Positioned(
                    left: 14,
                    right: 14,
                    bottom: 12,
                    child: _MobileLogDockBar(
                      controller: ctrl,
                      onTap: _openMobileLogSheet,
                    ),
                  ),
              ],
            );
          },
        );
      },
    );
  }
}

class _HeroBanner extends StatelessWidget {
  const _HeroBanner({
    required this.controller,
    required this.enabledCount,
    required this.totalStepCount,
    required this.compact,
    required this.onGoToAccount,
    required this.onGoToSniffer,
  });

  final AppController controller;
  final int enabledCount;
  final int totalStepCount;
  final bool compact;
  final VoidCallback onGoToAccount;
  final VoidCallback onGoToSniffer;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final auth = controller.auth;
    final loggedIn = auth?.loggedIn == true;
    final running = controller.isRunning;
    final progress = (controller.totalSteps > 0)
        ? (controller.completedSteps / controller.totalSteps).clamp(0.0, 1.0)
        : null;

    return Container(
      padding: EdgeInsets.all(compact ? 16 : 20),
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: c.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            runAlignment: WrapAlignment.center,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 12,
            runSpacing: 12,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    crossAxisAlignment: WrapCrossAlignment.center,
                    spacing: 10,
                    runSpacing: 6,
                    children: [
                      Text(
                        '一键领奖大厅',
                        style: TextStyle(
                          fontSize: compact ? 18 : 20,
                          fontWeight: FontWeight.w700,
                          color: c.textPrimary,
                          letterSpacing: -0.3,
                        ),
                      ),
                      if (loggedIn)
                        StatusPill(
                          label:
                              '${auth?.account.nickname ?? 'QQ ${auth?.account.uin ?? ''}'} 已就绪',
                          color: c.success,
                          backgroundColor: c.successSoft,
                          icon: Icons.check_circle_rounded,
                          onTap: onGoToAccount,
                        )
                      else
                        StatusPill(
                          label: '未登录 QQ · 去扫码',
                          color: c.warn,
                          backgroundColor: c.warnSoft,
                          icon: Icons.qr_code_rounded,
                          onTap: onGoToAccount,
                        ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    '已启用 $enabledCount 个活动 · 共 $totalStepCount 个执行步骤，本地直连腾讯官方接口',
                    style: TextStyle(fontSize: 12.5, color: c.textSecondary),
                  ),
                ],
              ),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (!compact) ...[
                    OutlinedButton.icon(
                      onPressed: onGoToSniffer,
                      icon: const Icon(Icons.radar_rounded, size: 16),
                      label: const Text('采集新活动'),
                    ),
                    const SizedBox(width: 10),
                  ],
                  if (running)
                    FilledButton.icon(
                      style: FilledButton.styleFrom(
                        backgroundColor: c.danger,
                        foregroundColor: Colors.white,
                      ),
                      onPressed: controller.stopRun,
                      icon: const Icon(Icons.stop_rounded, size: 18),
                      label: const Text('中止执行'),
                    )
                  else
                    FilledButton.icon(
                      onPressed: enabledCount == 0 ? null : controller.runAll,
                      icon: const Icon(Icons.play_arrow_rounded, size: 19),
                      label: const Text('一键全部领取'),
                    ),
                ],
              ),
            ],
          ),
          if (running) ...[
            const SizedBox(height: 14),
            ClipRRect(
              borderRadius: BorderRadius.circular(999),
              child: LinearProgressIndicator(
                value: progress,
                minHeight: 6,
                color: c.gold,
                backgroundColor: c.surfaceElevated,
              ),
            ),
            const SizedBox(height: 6),
            Row(
              children: [
                Expanded(
                  child: Text(
                    controller.currentActivityName.isNotEmpty
                        ? '正在执行：${controller.currentActivityName}'
                        : '正在初始化任务批次...',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 12, color: c.textSecondary),
                  ),
                ),
                Text(
                  '${controller.completedSteps} / ${controller.totalSteps}',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: c.gold,
                    fontFeatures: const [FontFeature.tabularFigures()],
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

class _SummaryStrip extends StatelessWidget {
  const _SummaryStrip({required this.summary});

  final RunSummary summary;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: c.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              _MetricCell(
                label: '领取成功',
                value: summary.successCount,
                color: c.success,
              ),
              _MetricCell(
                label: '今日已领',
                value: summary.alreadyClaimedCount,
                color: c.info,
              ),
              _MetricCell(
                label: '资格不足',
                value: summary.notQualifiedCount,
                color: c.warn,
              ),
              _MetricCell(
                label: '异常',
                value: summary.errorCount,
                color: c.danger,
              ),
            ],
          ),
          if (summary.rewards.isNotEmpty) ...[
            const SizedBox(height: 10),
            const Divider(height: 1),
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: summary.rewards.take(12).map((r) {
                return Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: c.successSoft,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(
                      color: c.success.withValues(alpha: 0.25),
                    ),
                  ),
                  child: Text(
                    r,
                    style: TextStyle(
                      fontSize: 11.5,
                      color: c.success,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                );
              }).toList(),
            ),
          ],
        ],
      ),
    );
  }
}

class _MetricCell extends StatelessWidget {
  const _MetricCell({
    required this.label,
    required this.value,
    required this.color,
  });

  final String label;
  final int value;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: TextStyle(fontSize: 11, color: c.textMuted)),
          const SizedBox(height: 2),
          Text(
            '$value',
            style: TextStyle(
              fontSize: 19,
              fontWeight: FontWeight.w700,
              color: color,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
        ],
      ),
    );
  }
}

class _ActivityCard extends StatelessWidget {
  const _ActivityCard({
    required this.activity,
    required this.running,
    required this.onToggle,
    required this.onRunSingle,
    required this.onEdit,
    required this.onDelete,
  });

  final ActivityConfig activity;
  final bool running;
  final ValueChanged<bool> onToggle;
  final VoidCallback onRunSingle;
  final VoidCallback onEdit;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Material(
      color: c.surface,
      borderRadius: BorderRadius.circular(15),
      child: InkWell(
        onTap: onEdit,
        borderRadius: BorderRadius.circular(15),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(15),
            border: Border.all(
              color: activity.enabled ? c.border : c.border.withValues(alpha: 0.5),
            ),
          ),
          child: Opacity(
            opacity: activity.enabled ? 1.0 : 0.62,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Transform.scale(
                  scale: 0.86,
                  alignment: Alignment.topLeft,
                  child: Switch(
                    value: activity.enabled,
                    activeThumbColor: c.gold,
                    onChanged: onToggle,
                  ),
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        crossAxisAlignment: WrapCrossAlignment.center,
                        spacing: 8,
                        runSpacing: 4,
                        children: [
                          Text(
                            activity.name,
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w600,
                              color: c.textPrimary,
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 7,
                              vertical: 2,
                            ),
                            decoration: BoxDecoration(
                              color: c.surfaceElevated,
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(
                              activity.category,
                              style: TextStyle(
                                fontSize: 11,
                                color: c.textSecondary,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (activity.description.isNotEmpty) ...[
                        const SizedBox(height: 4),
                        Text(
                          activity.description,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 12,
                            height: 1.4,
                            color: c.textSecondary,
                          ),
                        ),
                      ],
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Icon(
                            Icons.layers_outlined,
                            size: 13,
                            color: c.textMuted,
                          ),
                          const SizedBox(width: 4),
                          Text(
                            '${activity.enabledStepCount}/${activity.steps.length} 步骤',
                            style: TextStyle(fontSize: 11.5, color: c.textMuted),
                          ),
                          if (activity.url.isNotEmpty) ...[
                            const SizedBox(width: 12),
                            InkWell(
                              onTap: () async {
                                final uri = Uri.tryParse(activity.url);
                                if (uri != null) {
                                  await launchUrl(
                                    uri,
                                    mode: LaunchMode.externalApplication,
                                  );
                                }
                              },
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    '官网页',
                                    style: TextStyle(
                                      fontSize: 11.5,
                                      color: c.info,
                                    ),
                                  ),
                                  const SizedBox(width: 2),
                                  Icon(
                                    Icons.open_in_new_rounded,
                                    size: 12,
                                    color: c.info,
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 4),
                Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    IconButton.filledTonal(
                      tooltip: '单独执行',
                      style: IconButton.styleFrom(
                        backgroundColor: c.goldSoft,
                        foregroundColor: c.gold,
                        minimumSize: const Size(36, 36),
                      ),
                      onPressed: running ? null : onRunSingle,
                      icon: const Icon(Icons.play_arrow_rounded, size: 19),
                    ),
                    PopupMenuButton<String>(
                      padding: EdgeInsets.zero,
                      iconSize: 18,
                      icon: Icon(Icons.more_horiz_rounded, color: c.textMuted),
                      onSelected: (value) {
                        if (value == 'edit') onEdit();
                        if (value == 'delete') onDelete();
                      },
                      itemBuilder: (_) => const [
                        PopupMenuItem(value: 'edit', child: Text('编辑步骤')),
                        PopupMenuItem(value: 'delete', child: Text('删除活动')),
                      ],
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _LiveConsolePanel extends StatelessWidget {
  const _LiveConsolePanel({
    required this.controller,
    required this.logFilter,
    required this.onFilterChanged,
    required this.scrollController,
    required this.isBottomSheet,
  });

  final AppController controller;
  final String logFilter;
  final ValueChanged<String> onFilterChanged;
  final ScrollController scrollController;
  final bool isBottomSheet;

  String _fmtTime(String iso) {
    final dt = DateTime.tryParse(iso)?.toLocal();
    if (dt == null) return '';
    return '${dt.hour.toString().padLeft(2, '0')}:'
        '${dt.minute.toString().padLeft(2, '0')}:'
        '${dt.second.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final filteredLogs = controller.logs.where((e) {
      if (logFilter == 'success') return e.level == RunLogLevel.success;
      if (logFilter == 'error') {
        return e.level == RunLogLevel.error || e.level == RunLogLevel.warn;
      }
      return true;
    }).toList();

    return Container(
      decoration: BoxDecoration(
        color: c.surface,
        borderRadius: isBottomSheet
            ? const BorderRadius.vertical(top: Radius.circular(22))
            : BorderRadius.circular(16),
        border: Border.all(color: c.border),
      ),
      child: Column(
        children: [
          if (isBottomSheet) ...[
            const SizedBox(height: 10),
            Container(
              width: 38,
              height: 4,
              decoration: BoxDecoration(
                color: c.border,
                borderRadius: BorderRadius.circular(999),
              ),
            ),
          ],
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 12, 10),
            child: Row(
              children: [
                Icon(Icons.terminal_rounded, size: 17, color: c.success),
                const SizedBox(width: 8),
                Text(
                  '实时执行日志',
                  style: TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w700,
                    color: c.textPrimary,
                  ),
                ),
                if (controller.isRunning) ...[
                  const SizedBox(width: 8),
                  SizedBox(
                    width: 12,
                    height: 12,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: c.gold,
                    ),
                  ),
                ],
                const Spacer(),
                _LogFilterTab(
                  label: '全部',
                  active: logFilter == 'all',
                  onTap: () => onFilterChanged('all'),
                ),
                const SizedBox(width: 4),
                _LogFilterTab(
                  label: '成功',
                  active: logFilter == 'success',
                  onTap: () => onFilterChanged('success'),
                ),
                const SizedBox(width: 4),
                _LogFilterTab(
                  label: '异常',
                  active: logFilter == 'error',
                  onTap: () => onFilterChanged('error'),
                ),
                IconButton(
                  tooltip: '清空日志',
                  icon: Icon(
                    Icons.cleaning_services_outlined,
                    size: 16,
                    color: c.textMuted,
                  ),
                  onPressed: controller.clearLogs,
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: filteredLogs.isEmpty
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(
                        '点击「一键全部领取」后，接口战报与步骤日志将实时展示在此处',
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 12.5, color: c.textMuted),
                      ),
                    ),
                  )
                : ListView.builder(
                    controller: scrollController,
                    padding: const EdgeInsets.all(14),
                    itemCount: filteredLogs.length,
                    itemBuilder: (_, i) {
                      final entry = filteredLogs[i];
                      final color = switch (entry.level) {
                        RunLogLevel.success => c.success,
                        RunLogLevel.warn => c.warn,
                        RunLogLevel.error => c.danger,
                        RunLogLevel.info => c.textSecondary,
                      };
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: Text.rich(
                          TextSpan(
                            style: const TextStyle(
                              fontSize: 12,
                              height: 1.45,
                              fontFamily: 'monospace',
                            ),
                            children: [
                              TextSpan(
                                text: '[${_fmtTime(entry.timestamp)}] ',
                                style: TextStyle(color: c.textMuted),
                              ),
                              if (entry.stepName != null)
                                TextSpan(
                                  text: '[${entry.stepName}] ',
                                  style: TextStyle(color: c.info),
                                ),
                              TextSpan(
                                text: entry.message,
                                style: TextStyle(color: color),
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

class _LogFilterTab extends StatelessWidget {
  const _LogFilterTab({
    required this.label,
    required this.active,
    required this.onTap,
  });

  final String label;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(8),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        decoration: BoxDecoration(
          color: active ? c.goldSoft : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 11.5,
            fontWeight: active ? FontWeight.w600 : FontWeight.w500,
            color: active ? c.gold : c.textMuted,
          ),
        ),
      ),
    );
  }
}

class _MobileLogDockBar extends StatelessWidget {
  const _MobileLogDockBar({
    required this.controller,
    required this.onTap,
  });

  final AppController controller;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final last = controller.logs.isNotEmpty ? controller.logs.last : null;
    return Material(
      color: c.surfaceElevated,
      elevation: 6,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: c.gold.withValues(alpha: 0.35)),
          ),
          child: Row(
            children: [
              if (controller.isRunning)
                SizedBox(
                  width: 15,
                  height: 15,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: c.gold,
                  ),
                )
              else
                Icon(Icons.terminal_rounded, size: 17, color: c.success),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  last?.message ?? '查看执行日志（${controller.logs.length} 条）',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12.5, color: c.textPrimary),
                ),
              ),
              const SizedBox(width: 8),
              Text(
                '展开',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: c.gold,
                ),
              ),
              Icon(Icons.keyboard_arrow_up_rounded, size: 18, color: c.gold),
            ],
          ),
        ),
      ),
    );
  }
}

class _EmptyActivitiesCard extends StatelessWidget {
  const _EmptyActivitiesCard({required this.onGoToSniffer});

  final VoidCallback onGoToSniffer;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.card_giftcard_rounded, size: 42, color: c.textMuted),
          const SizedBox(height: 10),
          Text(
            '当前分类下暂无活动',
            style: TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w600,
              color: c.textPrimary,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            '可前往「采集」打开任意官方活动页自动生成领奖步骤',
            style: TextStyle(fontSize: 12.5, color: c.textSecondary),
          ),
          const SizedBox(height: 14),
          OutlinedButton.icon(
            onPressed: onGoToSniffer,
            icon: const Icon(Icons.radar_rounded, size: 16),
            label: const Text('去采集活动'),
          ),
        ],
      ),
    );
  }
}
