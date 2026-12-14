export const source = 'https://api.open-meteo.com/v1/forecast?latitude=37.5665&longitude=126.9780&current=temperature_2m&timezone=Asia%2FSeoul';

export const errors = {
  timeout: '외부 응답 지연',
  auth: '접근 거부',
  rate_limit: '호출 제한',
  offline: '오프라인',
  http: 'HTTP 오류',
  schema_error: '응답 형식 변경',
};

export function kstDate(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Seoul'}).format(date);
}

export async function requestReading(request, url, timeout, normalize) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await request(url, {signal: controller.signal, cache: 'no-store'});
    if (!response.ok) {
      const code = {401: 'auth', 403: 'auth', 429: 'rate_limit'}[response.status] ?? 'http';
      throw new WeatherError(code, 'HTTP ' + response.status);
    }
    const raw = await response.text();
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new WeatherError('schema_error');
    }
    let reading;
    try {
      reading = normalize(payload);
    } catch {
      throw new WeatherError('schema_error');
    }
    return reading;
  } catch (error) {
    if (error instanceof WeatherError) throw error;
    throw new WeatherError(controller.signal.aborted ? 'timeout' : 'offline');
  } finally {
    clearTimeout(timer);
  }
}

export function readWeather(request = fetch, timeout = 8000, now = () => new Date()) {
  return requestReading(request, source, timeout, payload => {
    const time = payload?.current?.time;
    const value = payload?.current?.temperature_2m;
    const timestamp = typeof time === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(time)
      ? new Date(time + ':00+09:00') : new Date(NaN);
    if (!Number.isFinite(value) || payload?.current_units?.temperature_2m !== '°C' ||
        payload?.utc_offset_seconds !== 32400 || !Number.isFinite(+timestamp) ||
        kstDate(timestamp) !== time.slice(0, 10)) {
      throw new WeatherError('schema_error');
    }
    return {date: time.slice(0, 10), time, value, collectedAt: now().toISOString()};
  });
}

class WeatherError extends Error {
  constructor(code, detail) {
    super(detail ? errors[code] + ' · ' + detail : errors[code]);
    this.code = code;
  }
}

export function mergeRecords(...lists) {
  const days = new Map();
  for (const row of lists.flat()) {
    const existing = days.get(row.date);
    if (!existing || row.time > existing.time ||
        (row.time === existing.time && row.collectedAt >= existing.collectedAt)) {
      days.set(row.date, row);
    }
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export function changeFor(row, rows) {
  const midnight = Date.parse(row.date + 'T00:00:00Z');
  const yesterday = new Date(midnight - 86400000).toISOString().slice(0, 10);
  const previous = rows.find(item => item.date === yesterday);
  return previous ? Number((row.value - previous.value).toFixed(1)) : null;
}
