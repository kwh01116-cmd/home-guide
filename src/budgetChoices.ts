// 찾기 예산 선택지: 살 수 있는 상한 근처만 고르게 한다.
//
// 예산을 0부터 넓게 열어 두면 실제로 선호하지 않는 낮은 금액까지
// 선택 범위에 들어온다. 상한을 첫 선택지로 두고, 아래 선택지는
// 상한의 약 10%씩 낮추되 상한의 70% 아래로는 내려가지 않는다.
// 더 낮거나 높은 금액은 직접 입력으로만 정한다.

export function budgetChoicesForCeiling(ceilingMan: number): number[] {
  if (!Number.isFinite(ceilingMan) || ceilingMan <= 0) return [];

  const ceiling = Math.round(ceilingMan);
  const stepMan = Math.max(1_000, Math.round((ceiling * 0.1) / 500) * 500);
  const floorMan = ceiling * 0.7;
  const choices = [ceiling];

  for (let i = 1; i <= 3; i += 1) {
    const lowered = Math.floor((ceiling - stepMan * i) / 500) * 500;
    if (lowered > 0 && lowered >= floorMan && !choices.includes(lowered)) {
      choices.push(lowered);
    }
  }

  return choices;
}
