// Archangel showcase: emblem (same geometry as the app), intro that docks into the brand, EN/RU, tour, theme compare.

// ---------- emblem: port of src/renderer/src/components/Emblem.tsx ----------
const S = [95, 98], W = [58, 50];
const lerp = (a, b, t) => a + (b - a) * t;
const PRIMARIES = [
  ...Array.from({ length: 9 }, (_, i) => { const t = i / 8; return [lerp(S[0], W[0], t), lerp(S[1], W[1], t), lerp(62, -12, t), lerp(30, 60, t), lerp(6, 8.5, t)]; }),
  [W[0], W[1], -30, 58, 8.5], [W[0], W[1], -50, 50, 8], [W[0] + 2, W[1] + 2, -70, 38, 7],
];
const COVERTS = Array.from({ length: 6 }, (_, i) => { const t = i / 5; return [lerp(S[0], W[0], t), lerp(S[1], W[1], t), lerp(48, -28, t), lerp(18, 30, t), lerp(5.5, 7, t)]; });
const feather = (len, w) => `M0 0 C${-len * .3} ${-w} ${-len * .8} ${-w * .9} ${-len} 0 C${-len * .8} ${w * .45} ${-len * .3} ${w * .5} 0 0Z`;

function emblem(id) {
  const g = `g${id}`, f = `f${id}`, gl = `l${id}`;
  const feathers = (list, sw) => list.map(([x, y, a, l, w]) =>
    `<path d="${feather(l, w)}" transform="translate(${x} ${y}) rotate(${-a})" fill="url(#${f})" stroke="url(#${g})" stroke-width="${sw}"/>`).join('');
  const wing = `<g class="ae-wing">${feathers(PRIMARIES, 1.1)}${feathers(COVERTS, 1)}
    <path d="M${S[0]} ${S[1]} Q${S[0] - 14} ${W[1] + 14} ${W[0]} ${W[1]}" fill="none" stroke="url(#${g})" stroke-width="2.6" stroke-linecap="round"/></g>`;
  return `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F7E3A6"/><stop offset=".55" stop-color="#E2BE6A"/><stop offset="1" stop-color="#A9792A"/></linearGradient>
      <linearGradient id="${f}" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#E9C97A" stop-opacity=".55"/><stop offset="1" stop-color="#3A3470" stop-opacity=".35"/></linearGradient>
      <radialGradient id="${gl}" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#F7E3A6" stop-opacity=".55"/><stop offset="1" stop-color="#F7E3A6" stop-opacity="0"/></radialGradient>
    </defs>
    <circle cx="100" cy="86" r="34" fill="url(#${gl})"/>
    ${wing}
    <g transform="translate(200 0) scale(-1 1)">${wing}</g>
    <g class="ae-halo"><ellipse cx="100" cy="36" rx="24" ry="7.5" fill="none" stroke="url(#${g})" stroke-width="3.2"/></g>
    <g class="ae-core">
      <path d="M100 96 L106 104 L104.5 176 L100 190 L95.5 176 L94 104 Z" fill="url(#${g})"/>
      <path d="M100 106 L100 174" stroke="#7A5616" stroke-width="1.2" stroke-linecap="round"/>
      <path d="M78 96 Q100 88 122 96 L122 100 Q100 93 78 100 Z" fill="url(#${g})"/>
      <rect x="97.2" y="66" width="5.6" height="25" rx="2" fill="url(#${g})"/>
      <path d="M100 44 L103.5 56.5 L116 60 L103.5 63.5 L100 76 L96.5 63.5 L84 60 L96.5 56.5 Z" fill="#FBEFC6" stroke="url(#${g})" stroke-width="1"/>
    </g>
  </svg>`;
}

const introEl = document.getElementById('intro');
const introEmblem = document.getElementById('introEmblem');
const brandEmblem = document.getElementById('brandEmblem');
introEmblem.innerHTML = emblem('i');
brandEmblem.innerHTML = emblem('b');

// ---------- intro: unfold (CSS), then fly the emblem into the brand slot ----------
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
let introFinished = false;
function finishIntro() {
  if (introFinished) return;
  introFinished = true;
  document.body.classList.remove('intro-on');
  introEl.classList.add('done');
}
function dock() {
  if (introFinished) return;
  const from = introEmblem.getBoundingClientRect();
  const to = brandEmblem.getBoundingClientRect();
  const s = to.width / from.width;
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  introEl.classList.add('docking');
  introEmblem.classList.add('fly');
  introEmblem.style.transform = `translate(${dx}px, ${dy}px) scale(${s})`;
  setTimeout(finishIntro, 900);
}
if (reduce) finishIntro();
else {
  setTimeout(dock, 2100);
  introEl.addEventListener('click', finishIntro);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') finishIntro(); }, { once: true });
}

// ---------- EN / RU ----------
const ru = {
  skip: 'Нажмите, чтобы пропустить',
  source: 'Исходный код на GitHub',
  heroTitle: 'Смотрите, как работает Claude Code.',
  heroLede: 'Archangel — приложение для Windows к уже установленному у вас Claude Code. Оно показывает, что делает Claude, что он изменил и сколько осталось от лимита, в одном окне.',
  download: 'Скачать для Windows',
  ctaNote: 'Бесплатно и с открытым кодом. Нужен установленный Claude Code, в который вы вошли.',
  altMain: 'Главное окно Archangel: лимиты, диалог, журнал команд и изменённые файлы',
  tourTitle: 'Всё в одном окне',
  tourLede: 'Наведите на раздел, чтобы увидеть, где он находится.',
  usageT: 'Лимиты', usageD: 'Использование за 5 часов и за неделю со временем сброса — ровно так, как сообщает Claude Code. Без оценок.',
  chatT: 'Диалог', chatD: 'Ответы в реальном времени, каждый вызов инструмента, индикатор контекста и выбор модели.',
  logT: 'Журнал команд', logD: 'Каждая команда оболочки с выводом, ошибками и кодом завершения.',
  filesT: 'Изменённые файлы', filesD: 'Все файлы, которые Claude изменил в этом сеансе. Нажмите на файл, чтобы увидеть diff.',
  sessionsT: 'Сеансы', sessionsD: 'Прошлые диалоги в этой папке. Выберите любой и продолжайте с того же места.',
  permT: 'Ничего не запускается без вас',
  permD: 'Когда Claude хочет выполнить команду или изменить файл, Archangel показывает, что именно он сделает. Разрешите или запретите. Уведомление и звук подскажут, что он ждёт, даже если окно в фоне.',
  altPerm: 'Окно с запросом разрешения на команду PowerShell',
  diffT: 'Каждое изменение построчно',
  diffD: 'Archangel запоминает файл таким, каким он был до первого изменения Claude. Откройте любой изменённый файл и посмотрите полный diff с того момента.',
  altDiff: 'Diff файла notes.js: одна строка удалена, одна добавлена',
  slashT: 'Все команды — через слеш',
  slashD: 'Введите /, чтобы увидеть все команды вашего Claude Code, включая навыки и плагины. Меняйте модель прямо в диалоге и открывайте любой прошлый сеанс с полной историей.',
  altSlash: 'Меню команд со слешем: compact, usage, code-review и другие',
  themesT: 'Ночь или Рассвет',
  themesD: 'Потяните линию, чтобы сравнить две темы.',
  altNight: 'Archangel в теме «Ночь»', altDawn: 'Archangel в теме «Рассвет»',
  compareAria: 'Переключение между темами «Ночь» и «Рассвет»',
  langT: 'Русский и английский',
  langD: 'Весь интерфейс мгновенно переключается между языками. Уведомления, звуки, папка по умолчанию, модель, режим разрешений и тема — в настройках, и они сохраняются после перезапуска.',
  altSettings: 'Настройки Archangel на русском',
  getT: 'Как начать',
  s1T: 'Установите Claude Code', s1D: 'Следуйте инструкции Anthropic, затем проверьте, что claude -p "say hi" отвечает в терминале.',
  s2T: 'Запустите установщик', s2D: 'Скачайте Archangel-Setup.exe. Если SmartScreen предупредит, выберите «Подробнее», затем «Выполнить в любом случае».',
  s3T: 'Выберите папку и спросите', s3D: 'Укажите папку проекта, напишите, что нужно сделать, и смотрите, как это происходит.',
  req: 'Windows 10 или 11. Новая сборка выходит после каждого изменения.',
  disclaimer: 'Archangel — независимый проект с открытым кодом. Он не создан и не одобрен Anthropic. Claude и Claude Code — продукты Anthropic.',
};
const en = {};
document.querySelectorAll('[data-i18n]').forEach((el) => { en[el.dataset.i18n] = el.textContent; });
document.querySelectorAll('[data-i18n-alt]').forEach((el) => { en[el.dataset.i18nAlt] = el.alt; });
document.querySelectorAll('[data-i18n-aria]').forEach((el) => { en[el.dataset.i18nAria] = el.getAttribute('aria-label'); });
const titles = { en: document.title, ru: 'Archangel — приложение для Claude Code на Windows' };

function applyLang(lang) {
  const d = lang === 'ru' ? ru : en;
  document.documentElement.lang = lang;
  document.title = titles[lang];
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = d[el.dataset.i18n] ?? en[el.dataset.i18n]; });
  document.querySelectorAll('[data-i18n-alt]').forEach((el) => { el.alt = d[el.dataset.i18nAlt] ?? en[el.dataset.i18nAlt]; });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', d[el.dataset.i18nAria] ?? en[el.dataset.i18nAria]); });
  document.querySelectorAll('img[data-src-ru]').forEach((img) => { img.src = img.dataset[lang === 'ru' ? 'srcRu' : 'srcEn']; });
  document.querySelectorAll('.lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
}
function setLang(lang, animate = true) {
  localStorage.setItem('archangel-lang', lang);
  if (!animate || reduce) return applyLang(lang);
  document.body.classList.add('swapping');
  setTimeout(() => { applyLang(lang); requestAnimationFrame(() => document.body.classList.remove('swapping')); }, 280);
}
document.querySelectorAll('.lang button').forEach((b) => b.addEventListener('click', () => {
  if (b.getAttribute('aria-pressed') !== 'true') setLang(b.dataset.lang);
}));
const saved = localStorage.getItem('archangel-lang') || (navigator.language.startsWith('ru') ? 'ru' : 'en');
if (saved === 'ru') applyLang('ru');

// ---------- tour: legend highlights an area of the screenshot ----------
const legendButtons = document.querySelectorAll('#legend button');
const hots = document.querySelectorAll('#tourShot .hot');
function showArea(area) {
  legendButtons.forEach((b) => b.classList.toggle('on', b.dataset.area === area));
  hots.forEach((h) => h.classList.toggle('on', h.dataset.area === area));
}
legendButtons.forEach((b) => {
  b.addEventListener('mouseenter', () => showArea(b.dataset.area));
  b.addEventListener('focus', () => showArea(b.dataset.area));
  b.addEventListener('click', () => showArea(b.dataset.area));
});
document.getElementById('legend').addEventListener('mouseleave', () => showArea(null));

// ---------- theme compare ----------
const compare = document.getElementById('compare');
compare.querySelector('.compare-range').addEventListener('input', (e) => compare.style.setProperty('--pos', `${e.target.value}%`));
