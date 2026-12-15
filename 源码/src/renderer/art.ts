import gateArt from './assets/title-gate.webp';
import dormArt from './assets/scene-dorm.webp';
import classroomArt from './assets/scene-classroom.webp';
import libraryArt from './assets/scene-library.webp';
import canteenArt from './assets/scene-canteen.webp';
import sportsArt from './assets/scene-sports.webp';
import clubArt from './assets/scene-club.webp';
import labArt from './assets/scene-lab.webp';
import officeArt from './assets/scene-office.webp';
import cityArt from './assets/scene-city.webp';
import homeArt from './assets/scene-home.webp';
import onlineArt from './assets/scene-online.webp';
import portraitChen from './assets/portrait-chen.webp';
import portraitZhao from './assets/portrait-zhao.webp';
import portraitLin from './assets/portrait-lin.webp';
import portraitSu from './assets/portrait-su.webp';
import portraitKe from './assets/portrait-ke.webp';
import portraitZhou from './assets/portrait-zhou.webp';
import portraitLover from './assets/portrait-lover.webp';
import portraitMom from './assets/portrait-mom.webp';
import portraitDad from './assets/portrait-dad.webp';
import portraitTeacher from './assets/portrait-teacher.webp';

/**
 * 原创视觉层：场景插画 + 角色立绘 + 线性图标。
 * 所有位图以 2x 尺寸随包分发，DOM 不做整体缩放，保证任意 DPI 下锐利。
 */

const SCENES: Record<string, string> = {
  gate: gateArt,
  dorm: dormArt,
  classroom: classroomArt,
  library: libraryArt,
  canteen: canteenArt,
  sports: sportsArt,
  club: clubArt,
  lab: labArt,
  office: officeArt,
  city: cityArt,
  home: homeArt,
  rental: homeArt,
  hall: clubArt,
  online: onlineArt
};

const PORTRAITS: Record<string, string> = {
  chen: portraitChen,
  zhao: portraitZhao,
  lin: portraitLin,
  su: portraitSu,
  ke: portraitKe,
  zhou: portraitZhou,
  lover: portraitLover,
  mom: portraitMom,
  dad: portraitDad,
  teacher: portraitTeacher,
  mentor: portraitTeacher,
  he: portraitZhao,
  xiaoman: portraitKe,
  laok: portraitZhou,
  family: portraitMom
};

const TIMES = new Set(['day', 'night', 'morning']);
const WEATHERS = new Set(['clear', 'rain', 'snow']);
const EXPRESSIONS = new Set(['neutral', 'smile', 'sad', 'tired', 'awkward', 'surprised', 'serious']);

function rainLayer(): string {
  const drops = Array.from({ length: 36 }, (_, i) => {
    const left = (i * 29 + 7) % 100;
    const delay = -((i % 19) * 0.11);
    const duration = 0.55 + (i % 6) * 0.07;
    return `<i style="left:${left}%;animation-delay:${delay.toFixed(2)}s;animation-duration:${duration.toFixed(2)}s"></i>`;
  }).join('');
  return `<div class="wx wx-rain" aria-hidden="true">${drops}</div><div class="wx-rain-mist" aria-hidden="true"></div>`;
}

function snowLayer(): string {
  const flakes = Array.from({ length: 40 }, (_, i) => {
    const left = (i * 37 + 11) % 100;
    const size = 2 + (i % 5);
    const delay = -((i % 23) * 0.7);
    const duration = 6 + (i % 7) * 1.3;
    const drift = ((i % 9) - 4) * 14;
    return `<i style="left:${left}%;width:${size}px;height:${size}px;animation-delay:${delay.toFixed(
      1
    )}s;animation-duration:${duration.toFixed(1)}s;--drift:${drift}px"></i>`;
  }).join('');
  return `<div class="wx wx-snow" aria-hidden="true">${flakes}</div>`;
}

/** 场景插画：位图 2x + 时间调色 + 天气粒子。仅标题图 eager，其余懒加载。 */
export function sceneSVG(
  scene?: string,
  time?: string,
  weather?: string,
  opts?: { eager?: boolean }
): string {
  const key = scene && SCENES[scene] ? scene : 'dorm';
  const t = time && TIMES.has(time) ? time : 'day';
  const w = weather && WEATHERS.has(weather) ? weather : 'clear';
  const eager = opts?.eager === true;
  const weatherHtml = w === 'rain' ? rainLayer() : w === 'snow' ? snowLayer() : '';
  return `<div class="scene-photo-wrap" data-time="${t}" data-weather="${w}" data-scene="${key}">
    <img class="scene-photo" src="${SCENES[key]}" alt="" draggable="false" loading="${
      eager ? 'eager' : 'lazy'
    }" decoding="async" fetchpriority="${eager ? 'high' : 'low'}" />
    <div class="scene-grade" aria-hidden="true"></div>
    ${weatherHtml}
    <div class="scene-vignette" aria-hidden="true"></div>
  </div>`;
}

/** 角色图片地址：立绘、关系头像、图鉴缩略图共用同一份资源表。 */
export function portraitSrc(character: string): string {
  return PORTRAITS[character] ?? PORTRAITS.chen;
}

/** 角色立绘：2x 位图 + 表情色调层。 */
export function portraitSVG(character: string, expression = 'neutral'): string {
  const src = portraitSrc(character);
  const expr = EXPRESSIONS.has(expression) ? expression : 'neutral';
  return `<span class="portrait-frame">
    <img class="portrait-img" src="${src}" alt="" draggable="false" loading="eager" fetchpriority="high" decoding="async" data-expr="${expr}" />
  </span>`;
}

const ICONS: Record<string, string> = {
  gallery:
    '<rect x="3.5" y="4.5" width="7" height="7" rx="1"/><rect x="13.5" y="4.5" width="7" height="7" rx="1"/><rect x="3.5" y="14.5" width="7" height="5" rx="1"/><rect x="13.5" y="14.5" width="7" height="5" rx="1"/>',
  save: '<path d="M4.5 4.5h11l4 4v11h-15z"/><path d="M8 4.5v5h7v-5"/><path d="M8 19.5v-6h8v6"/>',
  settings:
    '<circle cx="12" cy="12" r="3.2"/><path d="M12 3.2v2.1M12 18.7v2.1M20.8 12h-2.1M5.3 12H3.2M18.2 5.8l-1.5 1.5M7.3 16.7l-1.5 1.5M18.2 18.2l-1.5-1.5M7.3 7.3 5.8 5.8"/>',
  energy: '<path d="M13.5 2.5 5.5 13h5l-1 8.5L18.5 10h-5z"/>',
  pressure: '<path d="M3.5 12h3l2.2-6 3.2 12 2.4-8 2.7 2h4"/>',
  focus: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
  money: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 7.5 12 12l3.5-4.5M12 12v6M8.8 12.5h6.4M8.8 15.5h6.4"/>',
  fullscreen: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  ledger: '<path d="M5 4.5h14v15H5z"/><path d="M8 8.5h8M8 12h8M8 15.5h5"/>',
  relation: '<circle cx="9" cy="10" r="3"/><circle cx="16.5" cy="9" r="2.2"/><path d="M3.8 19c.5-3.2 2.6-5 5.2-5s4.7 1.8 5.2 5"/><path d="M14 13.5c2.4-.4 4.5 1 5 4.2"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.2l3.4 2"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  film: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4"/>'
};

export function iconSVG(name: string): string {
  const body = ICONS[name] ?? ICONS.film;
  return `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export const ART = { sceneSVG, portraitSVG, portraitSrc, iconSVG };
