import {source, readWeather, mergeRecords, changeFor} from './weather.mjs?v=2';
import {advice, failureFiles, fixtureRoot, replayFixture} from './demo.mjs';

const byId = id => document.getElementById(id);
const storageKey = 'seoul-temperature-history-v1';
let records = [];
let archive = [];
let local = [];
let busy = false;
let demoRecords = [];
const fixtureCache = new Map();

const kstTimestamp = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

function notice(message) {
  byId('storage-note').hidden = false;
  byId('storage-note').textContent = message;
}

function temperature(value) {
  return value.toFixed(1);
}

function difference(value) {
  if (value === null) return '—';
  return (value > 0 ? '+' : '') + temperature(value) + ' °C';
}

function renderTrend(daily) {
  const chart = byId('trend-chart');
  const note = byId('trend-note');
  chart.hidden = !daily.length;
  if (!daily.length) {
    note.textContent = '보관된 기온이 아직 없습니다.';
    return;
  }

  const dayNumber = row => Date.parse(row.date) / 86400000;
  const latest = dayNumber(daily[0]);
  const recent = daily.filter(row => latest - dayNumber(row) < 7).reverse();
  chart.setAttribute('aria-label', recent.map(row => row.date + ' ' + temperature(row.value) + ' °C').join(', '));
  note.textContent = recent.length === 1 ? '다음 기록이 저장되면 추이를 비교할 수 있어요.' : '';
  const ctx = chart.getContext('2d');
  if (!ctx) return;
  const ink = getComputedStyle(chart).color;
  const values = recent.map(row => row.value);
  const low = Math.min(...values) - 0.5;
  const high = Math.max(...values) + 0.5;
  const first = dayNumber(recent[0]);
  const points = recent.map(row => ({
    row,
    x: first === latest ? 280 : 64 + 432 * (dayNumber(row) - first) / (latest - first),
    y: 109 - 66 * (row.value - low) / (high - low),
  }));

  ctx.clearRect(0, 0, chart.width, chart.height);
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.22;
  ctx.beginPath();
  ctx.moveTo(20, 124);
  ctx.lineTo(540, 124);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (const [index, point] of points.entries()) {
    const previous = points[index - 1];
    if (!previous || dayNumber(point.row) - dayNumber(previous.row) !== 1) {
      ctx.moveTo(point.x, point.y);
    } else {
      ctx.lineTo(point.x, point.y);
    }
  }
  ctx.stroke();
  ctx.textAlign = 'center';
  for (const {row, x, y} of points) {
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = 'bold 23px system-ui';
    ctx.fillText(temperature(row.value) + '°', x, y - 15);
    ctx.font = '20px system-ui';
    ctx.fillText(row.date.slice(5).replace('-', '.'), x, 156);
  }
}

function render(state, label, description, code = 'none') {
  const last = records[0];
  const publishedDays = new Set(archive.map(record => record.date));
  const daily = mergeRecords(archive, local.filter(record => !publishedDays.has(record.date)));
  const latestDaily = daily[0];
  const delta = latestDaily ? changeFor(latestDaily, daily) : null;
  byId('status').dataset.state = state;
  byId('status').dataset.errorCode = code;
  byId('guidance').textContent = advice[code] ?? '';
  byId('guidance').hidden = !advice[code];
  byId('status').textContent = label;
  byId('value').textContent = last ? temperature(last.value) : '—';
  byId('value-label').textContent = description;
  byId('time').textContent = last ? last.time.replace('T', ' ') + ' KST' : '—';
  byId('collected').textContent = last ? kstTimestamp.format(new Date(last.collectedAt)) + ' KST' : '—';
  byId('delta').textContent = difference(delta);
  byId('comparison').textContent = delta === null
    ? '연속된 KST 날짜의 기록이 필요합니다.'
    : latestDaily.date + ' 기준 · 일별 기록의 기온으로 계산';
  byId('count').textContent = daily.length + '일';
  renderTrend(daily);
  byId('announcement').textContent = label + '. ' + description;
  const body = byId('history');
  body.replaceChildren();
  if (!daily.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = 6;
    cell.textContent = '아직 저장된 기록이 없습니다.';
    return;
  }
  for (const record of daily) {
    const row = body.insertRow();
    const values = [
      record.date,
      record.time.replace('T', ' ') + ' KST',
      kstTimestamp.format(new Date(record.collectedAt)) + ' KST',
      temperature(record.value) + ' °C',
      difference(changeFor(record, daily)),
    ];
    for (const value of values) row.insertCell().textContent = value;
    const link = document.createElement('a');
    link.href = source;
    link.textContent = 'Open-Meteo';
    row.insertCell().append(link);
  }
}

function readLocal() {
  try {
    return JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  } catch {
    notice('브라우저에 저장된 기록을 읽을 수 없습니다.');
    return [];
  }
}

async function run(action) {
  if (busy) return;
  busy = true;
  byId('refresh').disabled = byId('simulate').disabled = byId('recover').disabled = true;
  try {
    await action();
  } finally {
    busy = false;
    byId('refresh').disabled = byId('simulate').disabled = byId('recover').disabled = false;
  }
}

async function refresh() {
  byId('refresh').textContent = '실시간 조회';
  render('idle', '조회 중', records.length ? '이전에 저장한 값' : 'Open-Meteo 응답을 기다리는 중입니다.');
  try {
    const record = await readWeather();
    local = mergeRecords(local, readLocal(), [record]);
    records = mergeRecords(archive, local);
    try {
      localStorage.setItem(storageKey, JSON.stringify(local));
    } catch {
      notice('브라우저 저장에 실패했습니다. 이번 조회는 현재 화면에서 확인할 수 있습니다.');
    }
    render('fresh', '조회 성공 · fresh', records[0] === record ? '가장 최근에 조회한 기온' : '가장 최근에 저장된 기온');
  } catch (error) {
    byId('refresh').textContent = '실시간 재시도';
    render(records.length ? 'stale' : 'error', error.message,
      records.length ? '오래된 값 (stale) · 마지막 정상값을 표시합니다.' : '저장된 정상값이 없습니다.',
      error.code ?? 'http');
  }
}

function showDemo(state, code, message, action = '') {
  const result = byId('demo-result');
  result.hidden = false;
  result.dataset.state = state;
  result.dataset.errorCode = code;
  byId('demo-status').textContent = message + ' · ' + state + ' / ' + code;
  byId('demo-value').textContent = demoRecords.length
    ? (state === 'stale' ? '마지막 정상값 (오래된 값) ' : '합성 정상값 ') + demoRecords[0].value + ' ' + demoRecords[0].unit
    : '';
  byId('demo-action').textContent = action;
  byId('recover').hidden = state !== 'stale';
  const list = byId('demo-history');
  list.replaceChildren();
  for (const row of demoRecords) {
    const item = document.createElement('li');
    const delta = changeFor(row, demoRecords);
    const change = delta === null ? '' : ' · 전일 대비 ' + (delta > 0 ? '+' : '') + delta + ' ' + row.unit;
    item.textContent = row.date + ' KST · ' + row.value + ' ' + row.unit + change;
    list.append(item);
  }
}

async function loadFixture(key) {
  if (!fixtureCache.has(key)) {
    const response = await fetch(new URL(key + '.json', fixtureRoot));
    if (!response.ok) throw new Error('공식 fixture를 불러올 수 없습니다.');
    fixtureCache.set(key, await response.json());
  }
  return fixtureCache.get(key);
}

async function addDemoRecord(key) {
  const row = await replayFixture(await loadFixture(key));
  demoRecords = mergeRecords(demoRecords, [row]);
}

async function simulate() {
  demoRecords = [];
  let fixture;
  try {
    await addDemoRecord('normal-d1-a');
    await addDemoRecord('normal-d1-b');
    fixture = await loadFixture(failureFiles[byId('scenario').value]);
  } catch {
    showDemo('error', 'fixture_load', '합성 자료 초기화 실패');
    return;
  }
  try {
    await replayFixture(fixture);
    showDemo('error', 'unexpected_success', '합성 요청이 정상으로 처리됐습니다.');
  } catch (error) {
    const retryAfter = fixture.transport.headers['retry-after'];
    const next = error.code === 'rate_limit' && retryAfter
      ? '외부 원천 안내에 따라 ' + retryAfter + '초 후 다시 요청하세요.'
      : advice[error.code];
    showDemo('stale', error.code, error.message, next);
  }
}

async function recover() {
  try {
    await addDemoRecord('recover-d2');
    showDemo('fresh', 'none', '정상 복구');
  } catch {
    showDemo('stale', 'recovery_failed', '복구 응답을 처리하지 못했습니다.', 'D2 복구를 다시 시도하세요.');
  }
}

byId('refresh').addEventListener('click', () => run(refresh));
byId('simulate').addEventListener('click', () => run(simulate));
byId('recover').addEventListener('click', () => run(recover));

await run(async () => {
  local = readLocal();
  try {
    const response = await fetch('./data/history.json', {cache: 'no-store'});
    if (!response.ok) throw new Error();
    archive = await response.json();
  } catch {
    notice('공개 일별 기록을 불러올 수 없습니다. 이 브라우저에서 저장한 기록을 표시합니다.');
  }
  records = mergeRecords(archive, local);
  render('idle', '조회 대기', records.length ? '가장 최근에 저장된 기온' : '기온을 확인하려면 실시간으로 조회하세요.');
});
