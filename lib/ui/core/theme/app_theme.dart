import 'package:material_ui/material_ui.dart';

class AppColors extends ThemeExtension<AppColors> {
  const AppColors({
    required this.canvas,
    required this.rail,
    required this.surface,
    required this.surfaceElevated,
    required this.border,
    required this.cardShadow,
    required this.textPrimary,
    required this.textSecondary,
    required this.textMuted,
    required this.accent,
    required this.accentSoft,
    required this.success,
    required this.successSoft,
    required this.info,
    required this.infoSoft,
    required this.warn,
    required this.warnSoft,
    required this.danger,
    required this.dangerSoft,
  });

  final Color canvas;
  final Color rail;
  final Color surface;
  final Color surfaceElevated;
  final Color border;
  final Color cardShadow;
  final Color textPrimary;
  final Color textSecondary;
  final Color textMuted;
  final Color accent;
  final Color accentSoft;
  final Color success;
  final Color successSoft;
  final Color info;
  final Color infoSoft;
  final Color warn;
  final Color warnSoft;
  final Color danger;
  final Color dangerSoft;

  /// Backwards-compatible alias pointing to primary accent.
  Color get gold => accent;
  Color get goldSoft => accentSoft;

  /// 鸿蒙智家 / 米家柔和科技浅色（清透瓷白卡片 + 冰雾画布 + 96 DPI 高可读对比）
  static const light = AppColors(
    canvas: Color(0xFFF2F5FA),
    rail: Color(0xFFFFFFFF),
    surface: Color(0xFFFFFFFF),
    surfaceElevated: Color(0xFFF3F6FB),
    border: Color(0xFFE7EDF5),
    cardShadow: Color(0x0B1E2E4A),
    textPrimary: Color(0xFF151E2E),
    textSecondary: Color(0xFF526075),
    textMuted: Color(0xFF7B889B),
    accent: Color(0xFF1668FF),
    accentSoft: Color(0x161668FF),
    success: Color(0xFF0FA968),
    successSoft: Color(0x160FA968),
    info: Color(0xFF0891B2),
    infoSoft: Color(0x160891B2),
    warn: Color(0xFFE08214),
    warnSoft: Color(0x18E08214),
    danger: Color(0xFFE5484D),
    dangerSoft: Color(0x16E5484D),
  );

  /// 鸿蒙智家柔和深空夜色（通透冷灰卡片 + 柔光科技蓝）
  static const dark = AppColors(
    canvas: Color(0xFF0E131B),
    rail: Color(0xFF151B26),
    surface: Color(0xFF161D28),
    surfaceElevated: Color(0xFF202837),
    border: Color(0xFF283244),
    cardShadow: Color(0x32000000),
    textPrimary: Color(0xFFEEF3FA),
    textSecondary: Color(0xFF9BA7B8),
    textMuted: Color(0xFF788496),
    accent: Color(0xFF4D8EFF),
    accentSoft: Color(0x264D8EFF),
    success: Color(0xFF22C58B),
    successSoft: Color(0x2222C58B),
    info: Color(0xFF38BDF8),
    infoSoft: Color(0x2238BDF8),
    warn: Color(0xFFF59E0B),
    warnSoft: Color(0x22F59E0B),
    danger: Color(0xFFF43F5E),
    dangerSoft: Color(0x22F43F5E),
  );

  @override
  AppColors copyWith({
    Color? canvas,
    Color? rail,
    Color? surface,
    Color? surfaceElevated,
    Color? border,
    Color? cardShadow,
    Color? textPrimary,
    Color? textSecondary,
    Color? textMuted,
    Color? accent,
    Color? accentSoft,
    Color? success,
    Color? successSoft,
    Color? info,
    Color? infoSoft,
    Color? warn,
    Color? warnSoft,
    Color? danger,
    Color? dangerSoft,
  }) {
    return AppColors(
      canvas: canvas ?? this.canvas,
      rail: rail ?? this.rail,
      surface: surface ?? this.surface,
      surfaceElevated: surfaceElevated ?? this.surfaceElevated,
      border: border ?? this.border,
      cardShadow: cardShadow ?? this.cardShadow,
      textPrimary: textPrimary ?? this.textPrimary,
      textSecondary: textSecondary ?? this.textSecondary,
      textMuted: textMuted ?? this.textMuted,
      accent: accent ?? this.accent,
      accentSoft: accentSoft ?? this.accentSoft,
      success: success ?? this.success,
      successSoft: successSoft ?? this.successSoft,
      info: info ?? this.info,
      infoSoft: infoSoft ?? this.infoSoft,
      warn: warn ?? this.warn,
      warnSoft: warnSoft ?? this.warnSoft,
      danger: danger ?? this.danger,
      dangerSoft: dangerSoft ?? this.dangerSoft,
    );
  }

  @override
  AppColors lerp(ThemeExtension<AppColors>? other, double t) {
    if (other is! AppColors) return this;
    return AppColors(
      canvas: Color.lerp(canvas, other.canvas, t)!,
      rail: Color.lerp(rail, other.rail, t)!,
      surface: Color.lerp(surface, other.surface, t)!,
      surfaceElevated: Color.lerp(surfaceElevated, other.surfaceElevated, t)!,
      border: Color.lerp(border, other.border, t)!,
      cardShadow: Color.lerp(cardShadow, other.cardShadow, t)!,
      textPrimary: Color.lerp(textPrimary, other.textPrimary, t)!,
      textSecondary: Color.lerp(textSecondary, other.textSecondary, t)!,
      textMuted: Color.lerp(textMuted, other.textMuted, t)!,
      accent: Color.lerp(accent, other.accent, t)!,
      accentSoft: Color.lerp(accentSoft, other.accentSoft, t)!,
      success: Color.lerp(success, other.success, t)!,
      successSoft: Color.lerp(successSoft, other.successSoft, t)!,
      info: Color.lerp(info, other.info, t)!,
      infoSoft: Color.lerp(infoSoft, other.infoSoft, t)!,
      warn: Color.lerp(warn, other.warn, t)!,
      warnSoft: Color.lerp(warnSoft, other.warnSoft, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
      dangerSoft: Color.lerp(dangerSoft, other.dangerSoft, t)!,
    );
  }
}

extension AppColorsContext on BuildContext {
  AppColors get colors =>
      Theme.of(this).extension<AppColors>() ?? AppColors.light;
}

class AppTheme {
  static const String _primaryFont = 'MiSans';

  static const List<String> _fontFallback = [
    'MiSans',
    'PingFang SC',
    'Noto Sans CJK SC',
    'Microsoft YaHei UI',
    'sans-serif',
  ];

  static ThemeData light() => _build(Brightness.light, AppColors.light);
  static ThemeData dark() => _build(Brightness.dark, AppColors.dark);

  static ThemeData _build(Brightness brightness, AppColors c) {
    final isDark = brightness == Brightness.dark;
    final colorScheme = ColorScheme(
      brightness: brightness,
      primary: c.accent,
      onPrimary: Colors.white,
      secondary: c.success,
      onSecondary: Colors.white,
      error: c.danger,
      onError: Colors.white,
      surface: c.surface,
      onSurface: c.textPrimary,
      outline: c.border,
      surfaceContainerHighest: c.surfaceElevated,
    );

    final baseTextTheme =
        (isDark ? Typography.whiteMountainView : Typography.blackMountainView)
            .apply(
      fontFamily: _primaryFont,
      fontFamilyFallback: _fontFallback,
      bodyColor: c.textPrimary,
      displayColor: c.textPrimary,
    );

    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      fontFamily: _primaryFont,
      fontFamilyFallback: _fontFallback,
      textTheme: baseTextTheme,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: c.canvas,
      extensions: [c],
      dividerColor: c.border,
      dividerTheme: DividerThemeData(color: c.border, thickness: 1, space: 1),
      cardTheme: CardThemeData(
        color: c.surface,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
        ),
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: c.canvas,
        foregroundColor: c.textPrimary,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        titleTextStyle: TextStyle(
          fontFamily: _primaryFont,
          fontFamilyFallback: _fontFallback,
          color: c.textPrimary,
          fontSize: 18,
          fontWeight: FontWeight.w700,
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: c.surface,
        indicatorColor: c.accentSoft,
        elevation: 0,
        height: 64,
        labelTextStyle: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return TextStyle(
            fontFamily: _primaryFont,
            fontFamilyFallback: _fontFallback,
            fontSize: 12,
            fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
            color: selected ? c.accent : c.textSecondary,
          );
        }),
        iconTheme: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return IconThemeData(
            size: 22,
            color: selected ? c.accent : c.textSecondary,
          );
        }),
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.all(Colors.white),
        trackColor: WidgetStateProperty.resolveWith((states) {
          if (states.contains(WidgetState.selected)) return c.accent;
          return isDark ? const Color(0xFF333B4D) : const Color(0xFFD3D9E2);
        }),
        trackOutlineColor: WidgetStateProperty.all(Colors.transparent),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: c.surfaceElevated,
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        hintStyle: TextStyle(color: c.textMuted, fontSize: 13),
        labelStyle: TextStyle(color: c.textSecondary, fontSize: 13),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide.none,
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide(color: c.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide(color: c.accent, width: 1.5),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: c.accent,
          foregroundColor: Colors.white,
          elevation: 0,
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(999),
          ),
          textStyle: TextStyle(
            fontFamily: _primaryFont,
            fontFamilyFallback: _fontFallback,
            fontSize: 14,
            fontWeight: FontWeight.w500,
          ),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: c.textPrimary,
          backgroundColor: c.surface,
          side: BorderSide(color: c.border),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(999),
          ),
          textStyle: TextStyle(
            fontFamily: _primaryFont,
            fontFamilyFallback: _fontFallback,
            fontSize: 13,
            fontWeight: FontWeight.w500,
          ),
        ),
      ),
      segmentedButtonTheme: SegmentedButtonThemeData(
        style: ButtonStyle(
          backgroundColor: WidgetStateProperty.resolveWith((states) {
            if (states.contains(WidgetState.selected)) return c.accentSoft;
            return c.surface;
          }),
          foregroundColor: WidgetStateProperty.resolveWith((states) {
            if (states.contains(WidgetState.selected)) return c.accent;
            return c.textSecondary;
          }),
          side: WidgetStateProperty.all(BorderSide(color: c.border, width: 1)),
          shape: WidgetStateProperty.all(
            RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
          ),
          textStyle: WidgetStateProperty.all(
            TextStyle(
              fontFamily: _primaryFont,
              fontFamilyFallback: _fontFallback,
              fontSize: 13,
              fontWeight: FontWeight.w500,
            ),
          ),
        ),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: c.surfaceElevated,
        selectedColor: c.accentSoft,
        side: BorderSide(color: c.border, width: 1),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(999),
        ),
        labelStyle: TextStyle(
          fontFamily: _primaryFont,
          fontFamilyFallback: _fontFallback,
          fontSize: 13,
          fontWeight: FontWeight.w500,
          color: c.textSecondary,
        ),
        secondaryLabelStyle: TextStyle(
          fontFamily: _primaryFont,
          fontFamilyFallback: _fontFallback,
          fontSize: 13,
          fontWeight: FontWeight.w500,
          color: c.accent,
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: c.surface,
        elevation: 8,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(24),
        ),
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: isDark ? c.surfaceElevated : const Color(0xFF1F2937),
        contentTextStyle: TextStyle(
          fontFamily: _primaryFont,
          fontFamilyFallback: _fontFallback,
          color: Colors.white,
          fontSize: 13,
        ),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
        ),
      ),
    );
  }
}

/// 鸿蒙智家 / 米家柔和圆角悬浮卡片（轻盈微描边 + 桌面端柔光 Hover 反馈）
class SoftCard extends StatefulWidget {
  const SoftCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.radius = 20,
    this.color,
    this.gradient,
    this.borderColor,
    this.shadows,
    this.onTap,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final double radius;
  final Color? color;
  final Gradient? gradient;
  final Color? borderColor;
  final List<BoxShadow>? shadows;
  final VoidCallback? onTap;

  @override
  State<SoftCard> createState() => _SoftCardState();
}

class _SoftCardState extends State<SoftCard> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final bg = widget.gradient == null ? (widget.color ?? c.surface) : null;
    final interactive = widget.onTap != null;
    final activeHover = interactive && _hovered;

    final resolvedBorder = activeHover
        ? c.accent.withValues(alpha: 0.28)
        : (widget.borderColor ?? c.border);

    final shadows = widget.shadows ??
        (activeHover
            ? [
                BoxShadow(
                  color: c.accent.withValues(alpha: 0.10),
                  blurRadius: 22,
                  offset: const Offset(0, 8),
                ),
                BoxShadow(
                  color: c.cardShadow,
                  blurRadius: 10,
                  offset: const Offset(0, 2),
                ),
              ]
            : [
                BoxShadow(
                  color: c.cardShadow,
                  blurRadius: 18,
                  offset: const Offset(0, 4),
                ),
              ]);

    final cardBody = AnimatedContainer(
      key: ValueKey(Theme.of(context).brightness),
      duration: const Duration(milliseconds: 160),
      curve: Curves.easeOut,
      decoration: BoxDecoration(
        color: bg,
        gradient: widget.gradient,
        borderRadius: BorderRadius.circular(widget.radius),
        border: Border.all(color: resolvedBorder, width: 1),
        boxShadow: shadows,
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(widget.radius),
        child: Material(
          color: Colors.transparent,
          child: widget.onTap == null
              ? Padding(padding: widget.padding, child: widget.child)
              : InkWell(
                  onTap: widget.onTap,
                  borderRadius: BorderRadius.circular(widget.radius),
                  hoverColor: c.accent.withValues(alpha: 0.025),
                  splashColor: c.accent.withValues(alpha: 0.06),
                  child: Padding(padding: widget.padding, child: widget.child),
                ),
        ),
      ),
    );

    if (!interactive) return cardBody;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: cardBody,
    );
  }
}

class StatusPill extends StatelessWidget {
  const StatusPill({
    super.key,
    required this.label,
    required this.color,
    required this.backgroundColor,
    this.icon,
    this.onTap,
  });

  final String label;
  final Color color;
  final Color backgroundColor;
  final IconData? icon;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final child = Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: backgroundColor,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 13, color: color),
            const SizedBox(width: 5),
          ],
          Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: color,
              height: 1.25,
            ),
          ),
        ],
      ),
    );
    if (onTap == null) return child;
    return Material(
      color: Colors.transparent,
      borderRadius: BorderRadius.circular(999),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(999),
        child: child,
      ),
    );
  }
}
