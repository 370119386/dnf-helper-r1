/// Tencent g_tk / bkn (Times33 hash) algorithm.
/// Matches JavaScript 32-bit bitwise semantics used across qq.com / game.qq.com APIs.
int computeGtk(String skeyOrPSkey) {
  var hash = 5381;
  for (var i = 0; i < skeyOrPSkey.length; i++) {
    final shifted = (hash << 5).toSigned(32);
    hash = (hash + shifted + skeyOrPSkey.codeUnitAt(i)).toSigned(32);
  }
  return hash & 0x7fffffff;
}

/// Tencent pt4_auth hash33 algorithm (initial seed = 0).
int computeHash33(String str) {
  var hash = 0;
  for (var i = 0; i < str.length; i++) {
    final shifted = (hash << 5).toSigned(32);
    hash = (hash + shifted + str.codeUnitAt(i)).toSigned(32);
  }
  return hash & 0x7fffffff;
}

/// Clean Tencent uin cookie value like "o0123456789" into "123456789".
String? normalizeUin(String? rawUin) {
  if (rawUin == null) return null;
  final trimmed = rawUin
      .trim()
      .replaceFirst(RegExp(r'^o', caseSensitive: false), '')
      .replaceFirst(RegExp(r'^0+'), '');
  return RegExp(r'^\d{5,15}$').hasMatch(trimmed) ? trimmed : null;
}

/// Pick best key for g_tk calculation (prefers p_skey > skey > rv2).
String? pickGtkSecret(Map<String, String> cookies) {
  for (final key in const ['p_skey', 'skey', 'rv2']) {
    final val = cookies[key]?.trim();
    if (val != null && val.isNotEmpty) return val;
  }
  return null;
}

/// Replace `{{variable}}` placeholders in templates.
String interpolateTemplate(String input, Map<String, String> variables) {
  return input.replaceAllMapped(RegExp(r'\{\{\s*([a-zA-Z0-9_]+)\s*\}\}'), (m) {
    final key = m.group(1) ?? '';
    return variables[key] ?? '';
  });
}

/// Build Tencent QQ public avatar URL from uin.
String? getQqAvatarUrl(String? uin) {
  if (uin == null || uin.trim().isEmpty) return null;
  return 'https://q1.qlogo.cn/g?b=qq&nk=${Uri.encodeQueryComponent(uin)}&s=100';
}
