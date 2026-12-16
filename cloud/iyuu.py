"""IYUU WeChat push client and Markdown report formatter."""

from __future__ import annotations

import re
from typing import Any

import httpx

_TOKEN_SPLIT_RE = re.compile(r"[\s,;，；]+")


def parse_iyuu_tokens(raw: str) -> list[str]:
    """Parse one or more IYUU tokens separated by commas/whitespace/semicolons, preserving order."""
    seen: set[str] = set()
    tokens: list[str] = []
    for part in _TOKEN_SPLIT_RE.split((raw or "").strip()):
        tok = part.strip()
        if tok and tok not in seen:
            seen.add(tok)
            tokens.append(tok)
    return tokens


def group_reports_by_iyuu_token(
    entries_with_reports: list[tuple[dict[str, Any], dict[str, Any]]],
    default_token: str = "",
) -> dict[str, list[dict[str, Any]]]:
    """Group account reports by account IYUU token(s). Empty token skips pushing."""
    del default_token  # Kept for signature compatibility; unconfigured accounts do not push.
    grouped: dict[str, list[dict[str, Any]]] = {}
    for entry, report in entries_with_reports:
        acc_tokens = parse_iyuu_tokens(str(entry.get("iyuuToken") or ""))
        for tok in acc_tokens:
            grouped.setdefault(tok, []).append(report)
    return grouped


async def send_iyuu_message(token: str, title: str, desp: str) -> dict[str, Any]:
    """Send notification to WeChat via IYUU (https://iyuu.cn/<TOKEN>.send)."""
    clean_token = token.strip()
    if not clean_token:
        return {"ok": False, "statusCode": 0, "message": "未配置 IYUU Token"}

    url = f"https://iyuu.cn/{clean_token}.send"
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                url,
                data={"text": title[:100], "desp": desp},
            )
        text = resp.text.strip()
        parsed: Any = None
        try:
            parsed = resp.json()
        except Exception:
            parsed = None

        if isinstance(parsed, dict):
            errcode = parsed.get("errcode", parsed.get("code"))
            errmsg = str(
                parsed.get("errmsg") or parsed.get("msg") or parsed.get("message") or ""
            ).strip()
            ok = resp.status_code == 200 and (
                str(errcode) == "0" or errmsg.lower() == "ok" or "success" in errmsg.lower()
            )
            return {
                "ok": ok,
                "statusCode": resp.status_code,
                "message": errmsg or text[:200],
            }

        ok = resp.status_code == 200 and "success" in text.lower()
        return {
            "ok": ok,
            "statusCode": resp.status_code,
            "message": text[:200] or f"HTTP {resp.status_code}",
        }
    except Exception as exc:
        return {"ok": False, "statusCode": 0, "message": f"IYUU 请求异常：{exc}"}


def format_batch_report(batch: dict[str, Any]) -> tuple[str, str]:
    """Build concise title and Markdown report body for a cloud batch run."""
    accounts = batch.get("accounts") or []
    trigger = batch.get("trigger") or "schedule"
    trigger_label = "定时自动" if trigger == "schedule" else "手动触发"
    finished_at = batch.get("finishedAt") or ""

    total_accounts = len(accounts)
    expired_accounts = [a for a in accounts if a.get("authExpired")]
    total_rewards = sum(len(a.get("rewards") or []) for a in accounts)
    total_success = sum(int(a.get("successCount") or 0) for a in accounts)

    if expired_accounts:
        title = f"DNF云端领奖提醒：{len(expired_accounts)}个账号登录态失效"
    elif total_rewards > 0:
        title = f"DNF云端领奖战报：{total_accounts}号完成，获{total_rewards}项奖励"
    else:
        title = f"DNF云端领奖完成：{total_accounts}号成功{total_success}步"

    lines = [
        f"**触发方式**：{trigger_label}  ",
        f"**完成时间**：{finished_at} (UTC+8)  ",
        f"**托管账号**：{total_accounts} 个",
        "",
        "---",
        "",
    ]

    for item in accounts:
        label = item.get("label") or item.get("uin") or "未知账号"
        uin = item.get("uin") or ""
        role_desc = " · ".join(
            p for p in [item.get("areaName") or "", item.get("roleName") or ""] if p
        )
        header = f"### {label} ({uin})"
        if role_desc:
            header += f" `{role_desc}`"
        lines.append(header)

        if item.get("authExpired"):
            lines.append("- **状态告警**：Cookie 或助手登录态已过期，请在客户端重新「QQ 一码双登」后上传托管")

        lines.append(
            f"- **执行统计**：成功 `{item.get('successCount', 0)}` · "
            f"已领 `{item.get('alreadyClaimedCount', 0)}` · "
            f"未达标 `{item.get('notQualifiedCount', 0)}` · "
            f"失败 `{item.get('errorCount', 0)}`"
        )

        rewards = item.get("rewards") or []
        if rewards:
            preview = "、".join(str(r) for r in rewards[:12])
            if len(rewards) > 12:
                preview += f" 等共 {len(rewards)} 项"
            lines.append(f"- **本次收获**：{preview}")
        else:
            lines.append("- **本次收获**：今日暂无新增奖励")
        lines.append("")

    return title, "\n".join(lines)
