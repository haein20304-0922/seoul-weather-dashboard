import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {failureFiles, fixtureRoot, replayFixture} from '../demo.mjs';
import {changeFor, kstDate, mergeRecords, readWeather} from '../weather.mjs';

const load = async file => JSON.parse(await readFile(new URL(file + '.json', fixtureRoot)));

test('ALEPH 공식 자료 SHA-256', async () => {
  const manifest = await load('../asset-manifest');
  for (const entry of manifest.files) {
    const data = await readFile(new URL('../' + entry.path, fixtureRoot));
    assert.equal(data.length, entry.bytes, entry.path);
    assert.equal(createHash('sha256').update(data).digest('hex'), entry.sha256, entry.path);
  }
});

test('T04-C12–C19 · 공식 실패 다섯 유형과 D2 복구', async () => {
  const first = await replayFixture(await load('normal-d1-a'));
  const second = await replayFixture(await load('normal-d1-b'));
  const baseline = mergeRecords([first], [second]);
  assert.equal(first.value, 100);
  assert.deepEqual(baseline.map(row => row.value), [105]);
  for (const [code, file] of Object.entries(failureFiles)) {
    const fixture = await load(file);
    assert.equal(code, fixture.expected.error_code);
    await assert.rejects(replayFixture(fixture), {code});
    assert.equal(baseline[0].value, fixture.expected.stored_value);
    assert.equal(baseline.length, fixture.expected.row_count);
  }
  for (const file of ['normal-d2', 'recover-d2']) {
    const fixture = await load(file);
    const recovered = await replayFixture(fixture);
    const history = mergeRecords(baseline, [recovered]);
    assert.equal(history.length, fixture.expected.row_count);
    assert.equal(recovered.value, fixture.expected.stored_value);
    assert.equal(changeFor(recovered, history), fixture.expected.delta);
  }
});

test('T04-C20–C21 · 모의 시계로 KST 자정 전 3회, 자정 후 1회', async t => {
  const times = ['2000-01-01T23:30', '2000-01-01T23:45', '2000-01-01T23:59', '2000-01-02T00:00'];
  let history = [];
  const counts = [history.length];
  for (const [index, time] of times.entries()) {
    const clock = new Date(time + ':00+09:00');
    const response = Response.json({
      utc_offset_seconds: 32400,
      current_units: {temperature_2m: '°C'},
      current: {time, temperature_2m: index + 1},
    });
    const row = await readWeather(async () => response, 100, () => clock);
    assert.equal(row.date, kstDate(clock));
    history = mergeRecords(history, [row]);
    counts.push(history.length);
  }
  assert.deepEqual(counts, [0, 1, 1, 1, 2]);
  assert.equal(history[1].value, 3);
  assert.equal(changeFor(history[0], history), 1);
  t.diagnostic('기록 행 수 ' + counts.join(' → '));
});
