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


def _is_only_legacy_daoju_expired(item: dict[str, Any]) -> bool:
    expired_acts = item.get("authExpiredActivities") or []
    return bool(expired_acts) and all("道聚城" in str(name) for name in expired_acts)


def format_batch_report(batch: dict[str, Any]) -> tuple[str, str]:
    """Build concise title and detailed Markdown report body for a cloud batch run."""
    accounts = batch.get("accounts") or []
    trigger = batch.get("trigger") or "schedule"
    trigger_label = "定时自动" if trigger == "schedule" else "手动触发"
    finished_at = batch.get("finishedAt") or ""

    total_accounts = len(accounts)
    core_expired_accounts = [
        a for a in accounts if a.get("authExpired") and not _is_only_legacy_daoju_expired(a)
    ]
    total_rewards = sum(len(a.get("rewards") or []) for a in accounts)
    total_success = sum(int(a.get("successCount") or 0) for a in accounts)

    if core_expired_accounts:
        title = f"DNF云端领奖提醒：{len(core_expired_accounts)}个账号登录态失效"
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
            expired_acts = [str(x) for x in (item.get("authExpiredActivities") or []) if str(x).strip()]
            if _is_only_legacy_daoju_expired(item):
                lines.append(
                    f"- **通道提示**：`{'、'.join(expired_acts)}` 需老版道聚城传统 `skey` 登录态（可在客户端「高级凭据 -> 同步道聚城域」后重新上传），其余活动已正常执行。"
                )
            elif expired_acts:
                lines.append(
                    f"- **状态告警**：以下活动登录态已过期（`{'、'.join(expired_acts)}`），请在客户端重新「QQ 一码双登」后上传托管。"
                )
            else:
                lines.append("- **状态告警**：Cookie 或助手登录态已过期，请在客户端重新「QQ 一码双登」后上传托管。")

        lines.append(
            f"- **执行统计**：成功 `{item.get('successCount', 0)}` · "
            f"已领 `{item.get('alreadyClaimedCount', 0)}` · "
            f"未达标 `{item.get('notQualifiedCount', 0)}` · "
            f"失败 `{item.get('errorCount', 0)}`"
        )

        rewards = [str(r) for r in (item.get("rewards") or []) if str(r).strip()]
        if rewards:
            lines.append(f"- **本次收获（共 {len(rewards)} 项）**：{'、'.join(rewards)}")

        success_details = item.get("successDetails") or []
        extra_success = [
            d for d in success_details if isinstance(d, dict) and not (d.get("rewards") or [])
        ]
        if extra_success:
            lines.append(f"- **成功执行明细（无商品名直发奖励/前置步骤，共 {len(extra_success)} 项）**：")
            for d in extra_success:
                act_name = str(d.get("activityName") or "").strip()
                step_name = str(d.get("stepName") or "").strip()
                msg = str(d.get("message") or "").strip()
                desc = f"{act_name} · {step_name}" if act_name else step_name
                if msg and msg not in ("请求成功", "ok"):
                    lines.append(f"  - {desc}：{msg}")
                else:
                    lines.append(f"  - {desc}")
        elif not rewards:
            lines.append("- **本次收获**：今日暂无新增奖励")

        lines.append("")

    return title, "\n".join(lines)
