/**
 * 自动打招呼
 */
const { evalOnPage } = require('./cdp');
const { alertRisk, classify, withTimeout } = require('./alert');

// 风控类错误码（遇到这些立刻停止，避免火上浇油）
const RISK_CODES = new Set([
  1001,   // 账号异常/被限制
  1002,   // 需要验证
  4001,   // 权限不足
  4003,   // 禁止操作
  403,    // 禁止
]);

/**
 * 判断是否是风控类错误
 */
function isRiskCode(code) {
  return RISK_CODES.has(Number(code));
}

/**
 * 给单个候选人打招呼
 * @param {object} candidate 候选人对象（需要包含encryptGeekId等字段）
 * @returns {Promise<{success: boolean, code: number, message: string, isRisk: boolean}>}
 */
async function greetCandidate(candidate) {
  // 打招呼前校验：必须有这些字段
  if (!candidate.encryptGeekId || !candidate.expectId) {
    return {
      success: false,
      code: -2,
      message: '候选人缺少打招呼必需的字段（encryptGeekId/expectId）',
      isRisk: false
    };
  }

  const js = `(async()=>{
    const pd=new URLSearchParams({
      gid:'${candidate.encryptGeekId}',
      jid:'${candidate.encryptJobId || ''}',
      expectId:'${candidate.expectId}',
      lid:'${candidate.lid || ''}',
      securityId:'${candidate.securityId || ''}'
    });
    const r=await fetch('/wapi/zpjob/chat/start',{
      method:'POST',
      credentials:'include',
      headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:pd.toString()
    });
    const d=await r.json();
    return JSON.stringify(d);
  })()`;
  
  try {
    // 40 秒超时：12-05 实证服务端软限流会静默挂起，不返回也不报错
    const result = await withTimeout(
      evalOnPage(js),
      40000,
      `chat/start 打招呼（${candidate.name || candidate.encryptGeekId}）`,
      { job: candidate.__job, candidate: candidate.name }
    );
    const data = JSON.parse(result);
    const code = Number(data.code);

    // 命中风控/验证/频控 → 立刻钉钉 DING
    const reason = classify(code);
    if (reason) {
      alertRisk(reason, {
        job: candidate.__job,
        candidate: candidate.name,
        extra: `错误信息：${data.message || '（无）'}`,
      });
    }

    return {
      success: code === 0,
      code: code,
      message: data.message || (code === 0 ? '成功' : '失败'),
      isRisk: isRiskCode(code)
    };
  } catch (e) {
    return {
      success: false,
      code: -1,
      message: e.message.slice(0, 100),
      isRisk: false
    };
  }
}

/**
 * 随机等待（安全模式：10-15秒，模拟真人思考时间）
 * @param {number} minMs 最小间隔（毫秒）
 * @param {number} maxMs 最大间隔（毫秒）
 */
async function randomWait(minMs = 10000, maxMs = 15000) {
  const wait = minMs + Math.floor(Math.random() * (maxMs - minMs));
  await new Promise(r => setTimeout(r, wait));
  return wait;
}

module.exports = {
  greetCandidate,
  randomWait,
  isRiskCode,
  RISK_CODES
};
