// 무기 목록. 값을 바꾸면 게임 밸런스가 바로 바뀝니다.
// fire: auto(누르고 있으면 연사) semi(한 번에 한 발) burst(점사) charge(충전 후 발사)
//       melee(근접) throw(투척, 날아가는 시간 있음) beam(지속 광선)
// dmg: 한 발 피해, rate: 분당 발사 수, mag: 탄창(빔은 연료 100), reload: 재장전 ms
// range: 사거리(m), spread: 조준 허용 범위(화면 너비 대비), speed: 투척 속도(m/s)
const CATS = ['전체', 'AR', 'SMG', '권총', '산탄', '저격', '중화기', '근접', '투척', '활', '특수'];

const WEAPONS = [
  { id: 'pulse', name: '펄스 AR', cat: 'AR', fire: 'auto', dmg: 9, rate: 600, mag: 30, reload: 1800, range: 30, spread: .02, color: '#ff5a47', desc: '균형 잡힌 기본 돌격소총. 처음이라면 이것부터.' },
  { id: 'burst', name: '트라이버스트 AR', cat: 'AR', fire: 'burst', burst: 3, cd: 420, dmg: 11, rate: 900, mag: 24, reload: 1900, range: 32, spread: .015, color: '#ff7a3d', desc: '한 번 누르면 3발 점사. 반동 없이 정확해요.' },
  { id: 'heavy', name: '헤비 AR', cat: 'AR', fire: 'auto', dmg: 16, rate: 380, mag: 20, reload: 2300, range: 35, spread: .015, color: '#ff3d5e', desc: '느리지만 한 발이 묵직한 돌격소총.' },
  { id: 'carbine', name: '택티컬 카빈', cat: 'AR', fire: 'auto', dmg: 7, rate: 800, mag: 35, reload: 1600, range: 25, spread: .025, color: '#ffa13d', desc: '가볍고 빠른 연사. 재장전도 짧아요.' },
  { id: 'scout', name: '스카우트 AR', cat: 'AR', fire: 'semi', dmg: 22, rate: 300, mag: 12, reload: 1700, range: 45, spread: .01, color: '#ffd23d', desc: '단발 정밀 소총. 멀리 있는 상대를 노려요.' },
  { id: 'smg', name: '레이저 SMG', cat: 'SMG', fire: 'auto', dmg: 6, rate: 1000, mag: 40, reload: 1500, range: 15, spread: .035, color: '#34d1ff', desc: '근거리에서 쏟아붓는 초고속 연사.' },
  { id: 'pistol', name: '듀얼 피스톨', cat: '권총', fire: 'semi', dmg: 13, rate: 400, mag: 16, reload: 1300, range: 20, spread: .02, color: '#7ee0ff', desc: '양손 권총. 빠르게 연타하세요.' },
  { id: 'revolver', name: '포톤 리볼버', cat: '권총', fire: 'semi', dmg: 34, rate: 110, mag: 6, reload: 2000, range: 30, spread: .012, color: '#ffe27a', desc: '여섯 발, 한 발 한 발이 강력해요.' },
  { id: 'shotgun', name: '플라즈마 샷건', cat: '산탄', fire: 'semi', dmg: 45, rate: 70, mag: 6, reload: 2400, range: 8, spread: .08, falloff: true, color: '#ff8f5a', desc: '가까울수록 아픈 산탄. 조준 범위가 넓어요.' },
  { id: 'rail', name: '레일건', cat: '저격', fire: 'charge', charge: 1200, dmg: 75, mag: 4, reload: 2600, range: 80, spread: .004, color: '#b4f0ff', desc: '버튼을 1.2초 눌러 충전한 뒤 떼면 발사.' },
  { id: 'sniper', name: '스나이퍼 빔', cat: '저격', fire: 'semi', dmg: 55, rate: 50, mag: 5, reload: 2500, range: 70, spread: .006, zoom: 2, color: '#d6f5ff', desc: '2배 확대 조준경이 달린 저격총.' },
  { id: 'minigun', name: '미니건', cat: '중화기', fire: 'auto', spin: 900, dmg: 6, rate: 1400, mag: 120, reload: 3500, range: 25, spread: .04, color: '#ff6b3d', desc: '0.9초 예열 후 무시무시하게 연사해요.' },
  { id: 'launcher', name: '플라즈마 런처', cat: '중화기', fire: 'throw', dmg: 60, rate: 50, mag: 2, reload: 2800, range: 30, spread: .05, speed: 15, color: '#ff4fd8', desc: '느리게 날아가는 플라즈마 구체. 맞으면 큰 피해.' },
  { id: 'saber', name: '광선검', cat: '근접', fire: 'melee', dmg: 40, rate: 110, range: 2.2, spread: .12, color: '#4fa3ff', desc: '상대에게 바짝 붙어서 베어요. 2m 안쪽.' },
  { id: 'twin', name: '쌍광선검', cat: '근접', fire: 'melee', dmg: 24, rate: 200, range: 2, spread: .14, color: '#ff4f6d', desc: '양손 광선검. 빠른 연속 베기.' },
  { id: 'spear', name: '광선창', cat: '근접', fire: 'melee', dmg: 34, rate: 90, range: 3.2, spread: .08, color: '#5affd0', desc: '근접 무기 중 가장 긴 3m 찌르기.' },
  { id: 'hammer', name: '에너지 해머', cat: '근접', fire: 'melee', dmg: 70, rate: 45, range: 2, spread: .16, color: '#ffb13d', desc: '느리지만 한 방에 체력 70.' },
  { id: 'whip', name: '레이저 채찍', cat: '근접', fire: 'melee', dmg: 20, rate: 150, range: 4, spread: .1, color: '#e47aff', desc: '4m까지 닿는 채찍. 맞은 상대가 잠깐 느려져요.', status: 'freeze' },
  { id: 'shuriken', name: '표창', cat: '투척', fire: 'throw', dmg: 18, rate: 240, mag: 3, reload: 1200, range: 15, spread: .03, speed: 20, color: '#c8d0d4', desc: '세 개를 빠르게 던져요. 날아가는 시간이 있어요.' },
  { id: 'kunai', name: '쿠나이', cat: '투척', fire: 'throw', dmg: 28, rate: 140, mag: 4, reload: 1500, range: 18, spread: .02, speed: 25, color: '#9fb0b8', desc: '빠르고 정확한 투척 단검.' },
  { id: 'disc', name: '부메랑 디스크', cat: '투척', fire: 'throw', dmg: 30, rate: 60, mag: 1, reload: 900, range: 14, spread: .05, speed: 12, color: '#3dffc5', desc: '던지면 돌아오는 빛의 원반. 재장전이 짧아요.' },
  { id: 'bow', name: '에너지 활', cat: '활', fire: 'charge', charge: 800, dmg: 50, mag: 1, reload: 400, range: 40, spread: .01, color: '#a6ff5a', desc: '0.8초 당겼다가 놓으면 발사.' },
  { id: 'xbow', name: '광자 석궁', cat: '활', fire: 'semi', dmg: 38, rate: 80, mag: 1, reload: 1100, range: 35, spread: .01, color: '#d0ff7a', desc: '충전 없이 바로 쏘는 한 발 석궁.' },
  { id: 'flame', name: '화염 방사기', cat: '특수', fire: 'beam', dps: 40, mag: 100, drain: 25, reload: 2500, range: 6, spread: .07, status: 'burn', color: '#ff7a1a', desc: '6m까지 뿜는 진짜 불길. 맞은 상대가 3초간 불타요.' },
  { id: 'freeze', name: '프리즈 빔', cat: '특수', fire: 'beam', dps: 18, mag: 100, drain: 20, reload: 2500, range: 12, spread: .04, status: 'freeze', color: '#8fe8ff', desc: '차가운 냉기를 뿜어요. 맞은 상대가 얼어붙어 3초간 느려져요.' },
  { id: 'tesla', name: '테슬라 코일', cat: '특수', fire: 'beam', dps: 30, mag: 100, drain: 30, reload: 2200, range: 10, spread: .06, color: '#c9a6ff', desc: '보라색 번개가 가까운 상대에게 튀어요.' },
];

const WMAP = Object.fromEntries(WEAPONS.map(w => [w.id, w]));
