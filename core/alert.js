/**
 * 风控告警：撞上验证/风控时立刻通过钉钉 DING 通知
 *
 * 触发范围（任一命中即告警）：
 *  - 风控码：1001 / 1002 / 4001 / 4003 / 403
 *  - 登录/签名：7（登录失效）、8（签名校验失败）
 *  - 频控：1（查看太频繁）
 *  - 服务端静默挂起：eval 超时（12-05 实证过的软限流特征）
 *  - 页面出现验证码/滑块
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const OPEN_DING_ID = process.env.BOSS_ALERT_DING_USER || '';

const ALERT_CODES = {
  1: '操作太频繁（code 1）',
  7: '登录态失效，需重新登录（code 7）',
  8: '请求签名校验失败（code 8）',
  1001: '风控拦截：账号异常或被限制（code 1001）',
  1002: '风控拦截：需要验证（code 1002）',
  4001: '风控拦截：权限不足（code 4001）',
  4003: '风控拦截：禁止操作（code 4003）',
  403: '风控拦截：403 禁止',
};

let _sent = false;

function classify(code) {
  return ALERT_CODES[Number(code)] || null;
}

/**
 * 发送 DING。内容先落 UTF-8 临时文件再由 PowerShell 读入，
 * 避免 Windows 下 cmd/shell 传中文参数出现乱码。
 */
function ding(title, body) {
  if (!OPEN_DING_ID) {
    console.error('[ALERT] 未配置 BOSS_ALERT_DING_USER，跳过 DING 通知');
    return false;
  }
  const content = [
    `【BOSS招聘·${title}】`,
    body,
    `时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`,
  ].join('\n');

  const tmp = path.join(os.tmpdir(), `boss-alert-${Date.now()}.txt`);
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    const psScript = `$c = Get-Content -Raw -Encoding UTF8 -LiteralPath '${tmp}'; dws ding +send-personal --users ${OPEN_DING_ID} --content $c --type app --yes | Out-String`;
    // EncodedCommand 传 base64(UTF-16LE)，彻底避开 Windows 命令行转义与中文编码问题
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    // 本机 shell 是 pwsh 7（powershell.exe 不在 PATH），保留 powershell.exe 回退
    let r = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      encoding: 'utf8',
      timeout: 45000,
    });
    if (r.error && r.error.code === 'ENOENT') {
      r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
        encoding: 'utf8',
        timeout: 45000,
      });
    }
    const out = (r.stdout || '') + (r.stderr || '');
    const ok = /"success"\s*:\s*true/.test(out);
    if (!ok) console.error('[ALERT] DING 发送未确认成功：', out.slice(0, 300));
    return ok;
  } catch (e) {
    console.error('[ALERT] DING 发送异常：', e.message);
    return false;
  } finally {
    try { fs.unlinkSync(tmp); } catch (_) { }
  }
}

/**
 * 风控告警。同一进程只发一次，避免连环刷屏。
 * @param {string} reason 触发原因
 * @param {object} ctx    上下文（岗位、候选人、批次等）
 */
function alertRisk(reason, ctx = {}) {
  if (_sent) return false;
  _sent = true;

  const lines = [`原因：${reason}`];
  if (ctx.job) lines.push(`岗位：${ctx.job}`);
  if (ctx.batch) lines.push(`批次：${ctx.batch}`);
  if (ctx.done) lines.push(`本批已完成：${ctx.done}`);
  if (ctx.candidate) lines.push(`触发候选人：${ctx.candidate}`);
  if (ctx.extra) lines.push(ctx.extra);
  lines.push('脚本已自动停止，请人工检查浏览器页面是否弹出验证。');

  return ding('风控告警', lines.join('\n'));
}

/**
 * 带超时的 promise 包装。超时视为服务端软限流，触发告警并退出进程，
 * 避免 12-05 那种 node 进程永久挂死。
 */
async function withTimeout(promise, ms, label, ctx = {}) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`TIMEOUT:${ms}`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } catch (e) {
    if (String(e.message).startsWith('TIMEOUT:')) {
      console.error(`[ALERT] ${label} 超时 ${ms}ms，判定为服务端软限流`);
      alertRisk(`${label} 超时 ${ms}ms（疑似服务端静默限流）`, ctx);
      process.exit(9);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { ding, alertRisk, classify, withTimeout, ALERT_CODES };
