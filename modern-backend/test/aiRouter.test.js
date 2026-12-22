const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const {
  applyCommonFilters,
  applyTaskDateOverlap,
  asksForFreshInformation,
  briefingMetrics,
  classifyAssistantMode,
  createAiRouter,
  formatBriefingSummary,
  formatConciseTaskList,
  formatDashboardSummary,
  formatNewsSummary,
  formatTeamSummary,
  isNewsQuestion,
  isTextSummaryRequest,
  mergeDashboardFilters,
  newsQueryVariants,
  rankRelevantSearchResults,
  researchSearchQueries,
  resolveContextualQuestion,
  selectEmployeeByName,
  shouldSearchExternal,
  taskMetrics,
} = require('../aiRouter');
const { detectWorkDataset, detectWorkIntent, isHypotheticalOrCalculation, isWorkScoreQuestion, SCORE_REDIRECT_ANSWER, signSession, verifySession } = require('../lib/aiSecurity');

const SECRET = 'router-test-session-secret-with-32-characters';

function fakeSupabase() {
  return {
    from(table) {
      if (table === 'Users') {
        const query = {
          select() { return query; },
          eq() { return query; },
          neq() { return query; },
          or() { return query; },
          limit() { return query; },
          async maybeSingle() {
            return {
              data: { ID: 'user-1', Username: 'staff', Name: 'Staff One', Role: 'Admin', Department: 'IT' },
              error: null,
            };
          },
          then(resolve) {
            resolve({
              data: [{ ID: 'user-1', Username: 'staff', Name: 'Staff One', Role: 'Admin', Department: 'IT' }],
              error: null,
            });
          },
        };
        return query;
      }
      const genericQuery = {
        select() { return genericQuery; },
        eq() { return genericQuery; },
        gte() { return genericQuery; },
        lte() { return genericQuery; },
        or() { return genericQuery; },
        order() { return genericQuery; },
        range() { return genericQuery; },
        limit() { return genericQuery; },
        then(resolve) {
          resolve({ data: [], error: null, count: 0 });
        },
      };
      return genericQuery;
    },
  };
}

async function withServer(run, customEnv = {}, supabase = fakeSupabase()) {
  const app = express();
  app.use(express.json({ limit: '128kb' }));
  app.use('/api/ai', createAiRouter({
    supabase,
    env: {
      AI_SESSION_SECRET: SECRET,
      THAILLM_API_KEY: 'test-key',
      THAILLM_API_URL: 'https://thaillm.or.th/api/v1/chat/completions',
      ...customEnv,
    },
  }));
  const server = app.listen(0);
  try {
    await new Promise(resolve => server.once('listening', resolve));
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('AI session endpoint rejects selector-shaped credentials', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/ai/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: { selector: 'not-a-string' },
        password: { selector: 'not-a-string' },
      }),
    });
    assert.equal(response.status, 400);
  });
});

test('AI session endpoint issues a signed subject-only token', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/ai/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'staff', password: 'encoded-password' }),
    });
    assert.equal(response.status, 200);
    const payload = await response.json();
    const session = verifySession(payload.data.token, SECRET);
    assert.equal(session.sub, 'user-1');
    assert.deepEqual(Object.keys(session).sort(), ['exp', 'iat', 'sub', 'v']);
    assert.equal(session.exp - session.iat, 10 * 365 * 24 * 60 * 60);
    assert.equal(payload.data.expiresIn, 10 * 365 * 24 * 60 * 60);
  });
});

test('AI session endpoint never issues a session without a password', async () => {
  let lookups = 0;
  const supabase = { from() { lookups += 1; return fakeSupabase().from('Users'); } };
  await withServer(async (baseUrl) => {
    for (const body of [
      { userId: 'user-1' },
      { userId: 1 },
      { username: 'staff' },
      { userId: 'user-1', username: 'staff' },
      { userId: 'user-1', username: 'staff', password: '' },
      { userId: 'user-1', username: 'staff', password: null },
      { userId: 'user-1', username: 'staff', password: { selector: 'not-a-string' } },
      { userId: 'user-1', password: 'encoded-password' },
      {},
    ]) {
      const response = await fetch(`${baseUrl}/api/ai/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const label = JSON.stringify(body);
      assert.equal(response.status, 400, label);
      assert.deepEqual(await response.json(), { status: 'error', code: 'invalid_credentials' }, label);
    }
  }, {}, supabase);
  assert.equal(lookups, 0);
});

test('AI session endpoint checks the username and password together', async () => {
  const account = { ID: 'user-1', Username: '1001', Password: 'right-password' };
  const supabase = {
    from() {
      const filters = {};
      const query = {
        select() { return query; },
        eq(column, value) { filters[column] = value; return query; },
        async maybeSingle() {
          const matches = Object.entries(filters).every(([column, value]) => account[column] === value);
          return { data: matches ? { ID: account.ID } : null, error: null };
        },
      };
      return query;
    },
  };
  await withServer(async (baseUrl) => {
    const signIn = body => fetch(`${baseUrl}/api/ai/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal((await signIn({ username: '1001', password: 'wrong-password' })).status, 401);
    assert.equal((await signIn({ username: 'someone-else', password: 'right-password' })).status, 401);
    // The user ID is ignored, so it cannot turn a wrong password into a session.
    assert.equal((await signIn({ userId: 'user-1', username: '1001', password: 'wrong-password' })).status, 401);
    assert.equal((await signIn({ username: '1001', password: 'right-password' })).status, 200);
    assert.equal((await signIn({ username: 1001, password: 'right-password' })).status, 200);
  }, {}, supabase);
});

test('a session issued before passwords became mandatory keeps working', async () => {
  const token = signSession({ sub: 'user-1' }, SECRET, 10 * 365 * 24 * 60 * 60);
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'คะแนนของฉันเท่าไหร่' }] }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.answer, SCORE_REDIRECT_ANSWER);
  });
});

test('AI chat endpoint rejects requests without a signed session', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }] }),
    });
    assert.equal(response.status, 401);
  });
});

test('AI status endpoint identifies the deployed freshness-guard build', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/ai`);
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.build, '2026-12-22-password-only-session-v8');
    assert.equal(payload.model, 'qwen3.6-35b-a3b');
    assert.equal(payload.capabilities.includes('freshness-guard'), true);
    assert.equal(payload.capabilities.includes('data-agent-planner'), true);
  });
});

test('server metrics use all queried rows rather than a displayed sample', () => {
  const metrics = taskMetrics([
    { Status: 'เสร็จสิ้น', DueDate: '2026-01-01' },
    { Status: 'กำลังทำ', DueDate: '2026-12-31' },
    { Status: 'กำลังทำ', DueDate: '2020-01-01' },
  ], 3);
  assert.equal(metrics.total, 3);
  assert.equal(metrics.byStatus['เสร็จสิ้น'], 1);
  assert.equal(metrics.byStatus['กำลังทำ'], 2);
  assert.equal(metrics.overdue, 1);
  assert.equal(metrics.isComplete, true);
});

test('today task list returns only concise pending headings grouped by status', () => {
  const answer = formatConciseTaskList({
    question: 'งานของผมวันนี้มีอะไรบ้าง',
    dataset: 'tasks',
    tasks: {
      metrics: {
        total: 3,
        byStatus: { 'เสร็จสิ้น': 1, 'ยังไม่เริ่ม': 2 },
      },
      items: [
        { status: 'เสร็จสิ้น', detail: 'งานที่เสร็จแล้ว พร้อมรายละเอียดจำนวนมาก' },
        { status: 'ยังไม่เริ่ม', detail: 'สร้าง API /api/admin/users สำหรับเพิ่มผู้ใช้ใหม่ (ตรวจสอบ payload)' },
        { status: 'ยังไม่เริ่ม', detail: 'แก้ไข CRM fields ของ Visit และแสดงรูป proof จาก private bucket' },
      ],
    },
  });

  assert.match(answer, /งานค้าง: 2 งาน/);
  assert.match(answer, /สร้าง API \/api\/admin\/users/);
  assert.match(answer, /แก้ไข CRM fields ของ Visit/);
  assert.doesNotMatch(answer, /งานที่เสร็จแล้ว/);
  assert.doesNotMatch(answer, /ตรวจสอบ payload/);
  assert.doesNotMatch(answer, /private bucket/);
});

test('dashboard filters only narrow a chatbot query and can be explicitly bypassed', () => {
  const base = { status: 'กำลังทำ' };
  const dashboard = { department: 'HR', staffName: 'Test User', year: '2569' };
  assert.deepEqual(mergeDashboardFilters(base, dashboard, 'สรุปงานทั้งหมด'), {
    status: 'กำลังทำ', department: 'HR', staffName: 'Test User', fromDate: '2026-01-01', toDate: '2026-12-31',
  });
  assert.deepEqual(mergeDashboardFilters(base, dashboard, 'สรุปทุกแผนก ไม่ใช้ตัวกรอง'), base);
  assert.deepEqual(
    mergeDashboardFilters(base, dashboard, 'สรุปคะแนนสะสมของฉันทุกช่วงเวลาตั้งแต่เริ่มบันทึก'),
    base
  );
});

test('team summary lists per-person briefing counts and never a score', () => {
  const summary = formatTeamSummary({
    teamFilters: {},
    teamMetrics: {
      members: [{
        name: 'แพท (ณัฐนันท์ ปาแก้ว)',
        received: { completed: 1, inProgress: 0, notStarted: 0 },
        assigned: { completed: 43, inProgress: 2, notStarted: 7 },
      }],
    },
  });
  assert.doesNotMatch(summary, /คะแนน/);
  assert.match(summary, /👤 แพท \(ณัฐนันท์ ปาแก้ว\)/);
  assert.match(summary, /รับมอบ 1 \| มอบหมาย 43/);
  assert.match(summary, /บรีฟดำเนินการ: รับมอบ 0 \| มอบหมาย 2/);
  assert.match(summary, /บรีฟยังไม่เริ่ม: รับมอบ 0 \| มอบหมาย 7/);
});

test('employee aliases can be resolved to an exact user ID despite a Thai title', () => {
  const employee = selectEmployeeByName([
    { ID: 'employee-pat', Name: 'นางสาว ณัฐนันท์ ปาแก้ว' },
    { ID: 'employee-other', Name: 'ธัญญา แสงเมือง' },
  ], 'ณัฐนันท์ ปาแก้ว');
  assert.deepEqual(employee, { ID: 'employee-pat', Name: 'นางสาว ณัฐนันท์ ปาแก้ว' });
  assert.equal(selectEmployeeByName([{ ID: 'one', Name: 'สมชาย ใจดี' }], 'คนที่ไม่มี'), null);
});

test('RBAC denial explains that Staff can query only their own account data', () => {
  const summary = formatDashboardSummary({
    appliedFilters: { staffAccessDenied: true, staffUnavailable: true, staffName: 'พนักงานคนอื่น' },
  }, { Role: 'Staff', Name: 'ผู้ทดสอบ', Department: 'Marketing' });
  assert.match(summary, /ไม่มีสิทธิ์เข้าถึงข้อมูลพนักงาน/);
  assert.match(summary, /Staff ดูได้เฉพาะข้อมูลของตนเอง/);
  assert.match(summary, /งานค้างของฉัน/);
  assert.doesNotMatch(summary, /คะแนน/);
});

test('CatLog AI routes dashboard, briefing, and team questions to different trusted datasets', () => {
  assert.equal(detectWorkDataset('แพทมีงานทั้งหมดเท่าไหร่'), 'tasks');
  assert.equal(detectWorkDataset('งานในหน้าบรีฟทั้งหมดมีกี่งาน'), 'briefings');
  assert.equal(detectWorkDataset('สรุปบรีฟทีมของฉัน'), 'team');
  assert.equal(detectWorkDataset('แพทรับมอบบรีฟเสร็จกี่งาน'), 'team');
  assert.equal(detectWorkIntent('หน้าบรีฟมีเท่าไหร่'), 'summary');
});

test('briefing summary uses exact visible rows and does not fall back to task totals', () => {
  const rows = [
    { Status: 'เสร็จสิ้น', PostStatus: 'โพสแล้ว', DueDate: '2026-07-01' },
    { Status: 'กำลังทำ', PostStatus: 'ยังไม่โพส', DueDate: '2020-01-01' },
    { Status: 'รอดำเนินการ', PostStatus: null, DueDate: '2099-01-01' },
  ];
  const metrics = briefingMetrics(rows, true);
  const summary = formatBriefingSummary({
    dataset: 'briefings', intent: 'summary', appliedFilters: {}, briefings: { metrics },
  }, { Role: 'Admin', Department: '' });
  assert.equal(metrics.total, 3);
  assert.equal(metrics.overdue, 1);
  assert.match(summary, /บรีฟทั้งหมด: 3 งาน/);
  assert.match(summary, /กำลังทำ: 1 งาน/);
  assert.match(summary, /ยังไม่โพส: 2 งาน/);
});

test('long pasted summaries do not trigger internal work queries or web search', () => {
  const request = `ช่วยสรุปข้อความต่อไปนี้:\n${'เนื้อหาการประชุมและรายการงาน '.repeat(40)}`;
  assert.equal(isTextSummaryRequest(request), true);
  assert.equal(shouldSearchExternal(request), false);
  assert.equal(shouldSearchExternal('ค้นหาข่าว AI ล่าสุดในไทย'), true);
});

test('current-year price questions are forced through fresh web search', () => {
  const question = 'ทำไมแรมถึงแพงขึ้นปีนี้';
  assert.equal(asksForFreshInformation(question), true);
  assert.equal(shouldSearchExternal(question), true);
});

test('RAM research puts the current year first and adds market-specific searches', () => {
  const queries = researchSearchQueries('ทำไมแรมแพง', {
    gregorianYear: 2026,
    buddhistYear: 2569,
  });
  assert.match(queries[0], /^2026 2569 /);
  assert.equal(queries.some(query => /TrendForce DRAM/i.test(query)), true);
  assert.equal(queries.every(query => !/2023/.test(query)), true);
});

test('flexible router separates WorkLogs, calculations, research, and general chat', () => {
  assert.equal(classifyAssistantMode('งานทั้งหมดของฉันมีกี่งาน'), 'worklogs');
  assert.equal(classifyAssistantMode('ถ้ามีงาน 800 งาน ทำวันละ 5 งาน อีกกี่วันจะครบ 1000'), 'calculation');
  assert.equal(classifyAssistantMode('ทำไมแรมแพง'), 'research');
  assert.equal(classifyAssistantMode('อธิบายหลักการเขียนโปรแกรมเชิงวัตถุ'), 'general');
  assert.equal(isHypotheticalOrCalculation('ถ้ามีงาน 800 งาน ทำวันละ 5 งาน อีกกี่วันจะครบ 1000'), true);
  assert.equal(detectWorkIntent('ถ้ามีงาน 800 งาน ทำวันละ 5 งาน อีกกี่วันจะครบ 1000'), 'none');
});

test('task date ranges use Daily Summary overlap semantics', () => {
  const calls = [];
  const query = {
    gte(column, value) { calls.push(['gte', column, value]); return query; },
    lte(column, value) { calls.push(['lte', column, value]); return query; },
    or(value) { calls.push(['or', value]); return query; },
    not(column, operator, value) { calls.push(['not', column, operator, value]); return query; },
    eq(column, value) { calls.push(['eq', column, value]); return query; },
  };
  applyTaskDateOverlap(query, { fromDate: '2026-07-22', toDate: '2026-07-22' });
  assert.deepEqual(calls, [
    ['lte', 'StartDate', '2026-07-22'],
    ['or', 'DueDate.gte.2026-07-22,and(DueDate.is.null,StartDate.gte.2026-07-22)'],
  ]);
});

test('data agent compares multiple employees by briefing counts only', () => {
  const summary = formatTeamSummary({
    agentPlan: { action: 'compare' },
    teamFilters: { fromDate: '2026-07-01', toDate: '2026-07-31', staffNames: ['แพท', 'เหมี่ยว'] },
    teamMetrics: {
      members: [
        { name: 'แพท', received: { completed: 1, inProgress: 0, notStarted: 0 }, assigned: { completed: 4, inProgress: 2, notStarted: 1 } },
        { name: 'เหมี่ยว', received: { completed: 2, inProgress: 0, notStarted: 0 }, assigned: { completed: 5, inProgress: 1, notStarted: 0 } },
      ],
    },
  });
  assert.match(summary, /พนักงาน แพท, เหมี่ยว/);
  assert.match(summary, /👤 เหมี่ยว\n- บรีฟเสร็จสิ้น: รับมอบ 2 \| มอบหมาย 5/);
  assert.doesNotMatch(summary, /คะแนน|ขาดอีก/);
});

test('work score questions are recognised; general score questions are not', () => {
  for (const question of ['คะแนน', 'คะแนนของฉันเท่าไหร่', 'แพทมีคะแนนสะสมเดือนนี้เท่าไหร่', 'สรุปคะแนนทีมของฉัน', 'ผมขาดอีกกี่แต้ม', 'my score this month']) {
    assert.equal(isWorkScoreQuestion(question), true, question);
  }
  for (const question of ['คะแนนสอบ TOEIC 600 ถือว่าดีไหม', 'ผมได้ 900 คะแนน TOEIC ถือว่าดีไหม', 'ทีมฟุตบอลไทยได้กี่แต้มเมื่อคืน', 'งานค้างของฉัน', 'สรุปงานทั้งหมดของฉัน', '', null]) {
    assert.equal(isWorkScoreQuestion(question), false, String(question));
  }
});

test('AI chat endpoint answers a score question with a fixed redirect and never calls the model', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let modelCalls = 0;
    globalThis.fetch = async (url, options) => {
      if (typeof url === 'string' && url.includes('thaillm.or.th')) {
        modelCalls += 1;
        return { ok: true, json: async () => ({ choices: [{ message: { content: 'คุณมี 120 คะแนน' } }] }) };
      }
      return originalFetch(url, options);
    };

    await withServer(async (baseUrl) => {
      const sessionRes = await fetch(`${baseUrl}/api/ai/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'staff', password: 'encoded-password' }),
      });
      const { data: { token } } = await sessionRes.json();
      const chatRes = await fetch(`${baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'คะแนนสะสมของฉันเดือนนี้เท่าไหร่' }] }),
      });
      assert.equal(chatRes.status, 200);
      const chatData = await chatRes.json();
      assert.equal(chatData.data.answer, SCORE_REDIRECT_ANSWER);
      assert.equal(chatData.data.deterministic, true);
      assert.equal(modelCalls, 0);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('short follow-up questions retain the previous current-year web topic', () => {
  const question = resolveContextualQuestion([
    { role: 'user', content: 'ทำไมราคาแรมถึงแพงขึ้นปีนี้' },
    { role: 'assistant', content: 'คำตอบก่อนหน้า' },
    { role: 'user', content: 'ทำไม เพราะ AI' },
  ]);
  assert.match(question, /ราคาแรมถึงแพงขึ้นปีนี้/);
  assert.match(question, /ทำไม เพราะ AI/);
  assert.equal(asksForFreshInformation(question), true);
  assert.equal(shouldSearchExternal(question), true);
});

test('web results are ranked by question relevance before being sent to the model', () => {
  const ranked = rankRelevantSearchResults('ข่าวเศรษฐกิจไทยล่าสุด', [
    { title: 'ตารางฟุตบอล', snippet: 'ผลการแข่งขัน', url: 'https://example.com/football' },
    { title: 'เศรษฐกิจไทย', snippet: 'ข่าวเศรษฐกิจไทยประจำวันนี้', url: 'https://www.bot.or.th/news' },
    { title: 'ข่าวเศรษฐกิจโลก', snippet: 'วิเคราะห์เศรษฐกิจ', url: 'https://example.org/economy' },
  ]);
  assert.equal(ranked[0].url, 'https://www.bot.or.th/news');
  assert.equal(ranked.some(item => item.url.includes('football')), false);
});

test('news questions expand into event searches instead of generic category pages', () => {
  assert.equal(isNewsQuestion('ข่าวสะเทือนขวัญไทยล่าสุดคือข่าวอะไร'), true);
  const variants = newsQueryVariants('ข่าวสะเทือนขวัญไทยล่าสุดคือข่าวอะไร');
  assert.equal(variants.some(value => value.includes('ฆาตกรรม')), true);
  assert.equal(variants.some(value => value.includes('เพลิงไหม้')), true);
});

test('news summary includes publication date, source, location, and reported casualties', () => {
  const summary = formatNewsSummary([{
    title: 'ไฟไหม้ร้านเหล้า ย่านลาดพร้าว ยอดผู้เสียชีวิตพุ่ง 27 ศพ',
    snippet: 'เจ้าหน้าที่รายงานเหตุเพลิงไหม้ มีผู้เสียชีวิต 27 คน บาดเจ็บ 63 คน',
    source: 'สำนักข่าวทดสอบ',
    publishedAt: '2026-07-12T18:58:00.000Z',
    url: 'https://example.com/news/fire',
  }], { gregorianDate: '2026-07-20', gregorianYear: 2026, buddhistYear: 2569 });
  assert.match(summary, /13\/07\/2026 \(พ\.ศ\. 2569\)/);
  assert.match(summary, /สำนักข่าวทดสอบ/);
  assert.match(summary, /สถานที่ที่ระบุ: ลาดพร้าว/);
  assert.match(summary, /เสียชีวิต 27 คน/);
  assert.match(summary, /บาดเจ็บ 63 คน/);
});

test('news summary merges duplicate incident coverage and lists sources at the end', () => {
  const summary = formatNewsSummary([
    {
      title: 'ไฟไหม้โรงเบียร์ลาดพร้าว ยอดเสียชีวิต 34 ศพ',
      snippet: 'เหตุไฟไหม้โรงเบียร์ ณ ลาดพร้าว มีผู้เสียชีวิต 34 คน บาดเจ็บ 77 คน',
      source: 'สำนักข่าวหนึ่ง', publishedAt: '2026-07-19T10:00:00.000Z', url: 'https://example.com/fire-1', category: 'fire',
    },
    {
      title: 'อัปเดตเพลิงไหม้โรงเบียร์ ณ ลาดพร้าว ดับ 33',
      snippet: 'เจ้าหน้าที่ติดตามเหตุโรงเบียร์ลาดพร้าวและตรวจสอบสาเหตุ',
      source: 'สำนักข่าวสอง', publishedAt: '2026-07-18T10:00:00.000Z', url: 'https://example.com/fire-2', category: 'fire',
    },
    {
      title: 'จับผู้ต้องสงสัยคดีฆาตกรรมในจังหวัดเชียงใหม่',
      snippet: 'ตำรวจจับผู้ต้องสงสัยในคดีฆาตกรรมที่จังหวัดเชียงใหม่',
      source: 'สำนักข่าวสาม', publishedAt: '2026-07-17T10:00:00.000Z', url: 'https://example.com/crime-1', category: 'murder',
    },
  ], { gregorianDate: '2026-07-20', gregorianYear: 2026, buddhistYear: 2569 });
  assert.match(summary, /2 เหตุการณ์ จาก 3 แหล่งข่าว/);
  assert.match(summary, /สรุปรวมจาก 2 แหล่ง/);
  assert.match(summary, /ยืนยันโดย: สำนักข่าวหนึ่ง, สำนักข่าวสอง/);
  assert.ok(summary.indexOf('**แหล่งข้อมูล**') > summary.indexOf('ยอดสูงสุดที่รายงาน'));
});

test('AI ping endpoint returns ok and timestamp without authentication', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/ai/ping`);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.ok, true);
    assert.equal(typeof data.ts, 'number');
  });
});

test('AI chat endpoint calls ThaiLLM with default model qwen3.6-35b-a3b', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let capturedBody = null;
    let capturedHeaders = null;
    globalThis.fetch = async (url, options) => {
      if (typeof url === 'string' && url.includes('thaillm.or.th')) {
        capturedBody = JSON.parse(options.body);
        capturedHeaders = options.headers;
        return {
          ok: true,
          json: async () => ({
            choices: [{
              message: {
                content: '<think>คิดคำตอบ</think>สวัสดีครับ มีอะไรให้ช่วยไหมครับ',
              },
            }],
            usage: { total_tokens: 42 },
          }),
        };
      }
      return originalFetch(url, options);
    };

    await withServer(async (baseUrl) => {
      const sessionRes = await fetch(`${baseUrl}/api/ai/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'staff', password: 'encoded-password' }),
      });
      const sessionData = await sessionRes.json();
      const token = sessionData.data.token;

      const chatRes = await fetch(`${baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'สวัสดี' }],
        }),
      });

      assert.equal(chatRes.status, 200);
      const chatData = await chatRes.json();
      assert.equal(chatData.status, 'success');
      assert.equal(chatData.data.answer, 'สวัสดีครับ มีอะไรให้ช่วยไหมครับ');
      assert.equal(chatData.data.thinking, null);
      assert.equal(capturedBody.model, 'qwen3.6-35b-a3b');
      assert.equal(capturedHeaders.Authorization, 'Bearer test-key');
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AI chat endpoint respects configured THAILLM_MODEL in env', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let capturedModel = null;
    globalThis.fetch = async (url, options) => {
      if (typeof url === 'string' && url.includes('thaillm.or.th')) {
        const body = JSON.parse(options.body);
        capturedModel = body.model;
        return {
          ok: true,
          json: async () => ({
            choices: [{
              message: {
                content: '<think>การคิด</think>ผลการวิเคราะห์',
              },
            }],
          }),
        };
      }
      return originalFetch(url, options);
    };

    await withServer(async (baseUrl) => {
      const sessionRes = await fetch(`${baseUrl}/api/ai/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'staff', password: 'encoded-password' }),
      });
      const sessionData = await sessionRes.json();
      const token = sessionData.data.token;

      const chatRes = await fetch(`${baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'วิเคราะห์ระบบ' }],
        }),
      });

      assert.equal(chatRes.status, 200);
      const chatData = await chatRes.json();
      assert.equal(chatData.status, 'success');
      assert.equal(chatData.data.answer, 'ผลการวิเคราะห์');
      assert.equal(chatData.data.thinking, 'การคิด');
      assert.equal(capturedModel, 'Typhoon-S-ThaiLLM-8B');
    }, {
      THAILLM_MODEL: 'Typhoon-S-ThaiLLM-8B',
      THAILLM_EXPOSE_THINKING: 'true',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AI chat endpoint returns 503 when upstream provider fails and no fallback exists', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      if (typeof url === 'string' && url.includes('thaillm.or.th')) {
        return {
          ok: false,
          status: 502,
        };
      }
      return originalFetch(url, options);
    };

    await withServer(async (baseUrl) => {
      const sessionRes = await fetch(`${baseUrl}/api/ai/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'staff', password: 'encoded-password' }),
      });
      const sessionData = await sessionRes.json();
      const token = sessionData.data.token;

      const chatRes = await fetch(`${baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'สวัสดีตอนเช้า' }],
        }),
      });

      assert.equal(chatRes.status, 503);
      const data = await chatRes.json();
      assert.equal(data.code, 'provider_error');
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AI chat endpoint processes calculation mode with model', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let capturedSystemPrompt = '';
    globalThis.fetch = async (url, options) => {
      if (typeof url === 'string' && url.includes('thaillm.or.th')) {
        const body = JSON.parse(options.body);
        capturedSystemPrompt = body.messages[0].content;
        return {
          ok: true,
          json: async () => ({
            choices: [{
              message: {
                content: '5 * 10 = 50',
              },
            }],
          }),
        };
      }
      return originalFetch(url, options);
    };

    await withServer(async (baseUrl) => {
      const sessionRes = await fetch(`${baseUrl}/api/ai/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'staff', password: 'encoded-password' }),
      });
      const sessionData = await sessionRes.json();
      const token = sessionData.data.token;

      const chatRes = await fetch(`${baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'ถ้ามี 5 กล่อง กล่องละ 10 ชิ้น ทั้งหมดมีกี่ชิ้น' }],
        }),
      });

      assert.equal(chatRes.status, 200);
      const data = await chatRes.json();
      assert.equal(data.status, 'success');
      assert.equal(data.data.answer, '5 * 10 = 50');
      assert.match(capturedSystemPrompt, /assistantMode/);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AI chat endpoint strips untagged English reasoning process and keeps only Thai answer', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      if (typeof url === 'string' && url.includes('thaillm.or.th')) {
        return {
          ok: true,
          json: async () => ({
            choices: [{
              message: {
                content: `Here's a thinking process:\n\nAnalyze User Input:\n- User asks who is Mr. Pen\n- Formulate Response in Thai\n</think>\n\nหากหมายถึงตัวผม: ผมคือ CatLog AI ผู้ช่วยภาษาไทยสำหรับระบบ WorkLogs`,
              },
            }],
          }),
        };
      }
      return originalFetch(url, options);
    };

    await withServer(async (baseUrl) => {
      const sessionRes = await fetch(`${baseUrl}/api/ai/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'staff', password: 'encoded-password' }),
      });
      const sessionData = await sessionRes.json();
      const token = sessionData.data.token;

      const chatRes = await fetch(`${baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'นายเป็นใคร' }],
        }),
      });

      assert.equal(chatRes.status, 200);
      const data = await chatRes.json();
      assert.equal(data.status, 'success');
      assert.equal(data.data.answer, 'หากหมายถึงตัวผม: ผมคือ CatLog AI ผู้ช่วยภาษาไทยสำหรับระบบ WorkLogs');
      assert.doesNotMatch(data.data.answer, /thinking process/i);
      assert.doesNotMatch(data.data.answer, /Analyze User/i);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
