import {readFile, writeFile, rename} from 'node:fs/promises';
import {kstDate, mergeRecords, readWeather} from '../weather.mjs';

const path = new URL('../data/history.json', import.meta.url);
const temporary = new URL('../data/.history-' + process.pid + '.tmp', import.meta.url);
const records = JSON.parse(await readFile(path, 'utf8'));
const record = await readWeather();
if (record.date !== kstDate()) {
  throw new Error('오늘 KST 날짜의 응답을 받을 때까지 다시 시도해 주세요. 수신 날짜 ' + record.date);
}
await writeFile(temporary, JSON.stringify(mergeRecords(records, [record]), null, 2) + '\n');
await rename(temporary, path);
console.log(record);
