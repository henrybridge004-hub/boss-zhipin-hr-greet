/**
 * 拉取推荐牛人列表
 */
const { evalOnPage } = require('./cdp');
const { alertRisk, classify, withTimeout } = require('./alert');

/**
 * 拉取某岗位的推荐牛人列表
 * @param {string} jobId 职位ID
 * @param {number} page 页码（从1开始）
 * @param {object} extraParams 额外筛选参数（可选）
 * @returns {Promise<Array>} 候选人列表
 */
async function fetchRecommendList(jobId, page = 1, extraParams = {}) {
  // 拼接查询参数
  const params = new URLSearchParams({
    jobId,
    page,
    ...extraParams
  });
  
  const js = `(async()=>{
    const r=await fetch('/wapi/zpjob/rec/geek/list?${params.toString()}',{credentials:'include'});
    const d=await r.json();
    return JSON.stringify(d);
  })()`;
  
  const result = await withTimeout(
    evalOnPage(js),
    40000,
    `geek/list 拉取第 ${page} 页`,
    { extra: `jobId=${jobId}` }
  );
  const data = JSON.parse(result);

  if (data.code !== 0) {
    // 命中风控/验证/频控 → 立刻钉钉 DING
    const reason = classify(data.code);
    if (reason) {
      alertRisk(reason, {
        extra: `拉取推荐列表第 ${page} 页失败：${data.message || '（无错误信息）'}`,
      });
    }
    throw new Error(`拉取失败：${data.message || '未知错误'}（code: ${data.code}）`);
  }
  
  return data.zpData?.geekList || [];
}

/**
 * 解析单个候选人的简历信息
 */
function parseCandidate(geek) {
  const card = geek.geekCard || {};
  
  // 教育经历
  const eduList = card.geekEdus || [];
  const edus = eduList.map(e => ({
    school: e.school || '',
    major: e.major || '',
    degree: e.degreeName || '',
    startDate: e.startDate || '',
    endDate: e.endDate || ''
  }));
  
  // 工作经历
  const workList = card.geekWorks || [];
  const works = workList.map(w => ({
    company: w.company || '',
    position: w.positionName || '',
    desc: w.responsibility || w.workDesc || '',
    startDate: w.startDate || '',
    endDate: w.endDate || ''
  }));
  
  return {
    name: card.geekName || '',
    gender: card.geekGender === 0 ? '女' : '男',
    age: card.ageDesc || '',
    degree: card.geekDegree || '',
    expectPosition: card.expectPositionName || '',
    expectCity: card.expectLocationName || '',
    expectSalary: card.salary || '',
    workYear: card.geekWorkYear || '',
    desc: card.geekDesc?.content || '',
    edus,
    works,
    // 打招呼需要的ID
    encryptGeekId: card.encryptGeekId || '',
    encryptJobId: card.encryptJobId || '',
    expectId: card.expectId || '',
    lid: card.lid || '',
    securityId: card.securityId || ''
  };
}

/**
 * 从完整候选人数据中提取"打招呼快照"（只保留必要字段）
 * 用于打招呼时直接读取，不再调列表接口
 */
function toGreetSnapshot(candidates) {
  return candidates.map(c => ({
    name: c.name,
    age: c.age,
    workYear: c.workYear,
    expectPosition: c.expectPosition,
    // 打招呼必需的字段
    encryptGeekId: c.encryptGeekId,
    encryptJobId: c.encryptJobId,
    expectId: c.expectId,
    lid: c.lid,
    securityId: c.securityId,
    // 给AI分析用的简要信息
    desc: (c.desc || '').slice(0, 200),
    edus: c.edus,
    works: c.works
  }));
}

module.exports = {
  fetchRecommendList,
  parseCandidate,
  toGreetSnapshot
};
