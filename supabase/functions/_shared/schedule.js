// 다음 확인 시각 계산. 안 바뀌는 페이지는 점점 드물게, 실패하면 점점 느리게 확인한다.

export const DAY_MIN = 24 * 60;

// quiet: 중요한 변화 없이 지나간 확인 횟수. 3번마다 간격이 2배(최대 하루)
export function nextIntervalMin(baseMin, quiet) {
  const k = Math.min(2, Math.floor(Math.max(0, quiet) / 3));   // 0, 1, 2 -> x1, x2, x4
  return Math.min(DAY_MIN, baseMin * 2 ** k);
}

// 읽기 실패 뒤 재시도: 30분, 1시간, 2시간 ... 최대 baseMin
export function retryDelayMin(failCount, baseMin) {
  return Math.min(baseMin, 30 * 2 ** Math.max(0, failCount - 1));
}

export function addMinutes(date, min) {
  return new Date(date.getTime() + min * 60_000);
}
