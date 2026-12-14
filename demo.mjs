import {kstDate, requestReading} from './weather.mjs';

export const fixtureRoot = new URL('./fixtures/aleph-t04/fixtures/', import.meta.url);
export const failureFiles = {
  timeout: 'timeout',
  auth: 'auth-401',
  rate_limit: 'rate-429',
  offline: 'offline',
  schema_error: 'schema-break',
};

export const advice = {
  timeout: '잠시 기다린 뒤 다시 조회하세요.',
  auth: '공개 API의 접근 조건과 요청 주소를 확인한 뒤 다시 조회하세요.',
  rate_limit: '연속 요청을 멈추고 잠시 뒤 다시 조회하세요.',
  offline: '네트워크 연결을 확인한 뒤 다시 조회하세요.',
  schema_error: '데이터 제공자의 응답 형식이 바뀌었는지 확인하세요.',
  http: '데이터 제공자의 서비스 상태를 확인한 뒤 다시 조회하세요.',
};

export function replayFixture(fixture) {
  const {transport, payload} = fixture;
  const replay = async (_, {signal}) => {
    if (transport.mode === 'offline') throw new TypeError('Fixture offline');
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, transport.delay_ms);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(signal.reason);
      }, {once: true});
    });
    return new Response(JSON.stringify(payload), {status: transport.status, headers: transport.headers});
  };

  return requestReading(replay, fixtureRoot, transport.deadline_ms, reading => {
    const fetched = new Date(reading.fetched_at);
    if (!Number.isFinite(reading.normalized_value) || reading.unit !== 'pt' ||
        reading.signal_id !== 'aleph-demo-index' || reading.record_timezone !== 'Asia/Seoul' ||
        !Number.isFinite(+fetched) || reading.record_date !== kstDate(fetched)) {
      throw new TypeError('Invalid fixture reading');
    }
    return {
      date: reading.record_date,
      value: reading.normalized_value,
      unit: reading.unit,
      time: reading.fetched_at,
      collectedAt: reading.fetched_at,
    };
  });
}
