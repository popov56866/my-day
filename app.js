(() => {
  // ---------- Настройки Supabase: ищем под любым из привычных имён ----------
  const cfg = window.MY_DAY_CONFIG || window.SUPABASE_CONFIG || window.CONFIG || window.config || {};
  const supaUrl = cfg.supabaseUrl || cfg.url || cfg.SUPABASE_URL || '';
  const supaKey = cfg.supabaseKey || cfg.key || cfg.anonKey || cfg.SUPABASE_ANON_KEY || '';
  const client = (window.supabase && supaUrl && supaKey) ? window.supabase.createClient(supaUrl, supaKey) : null;

  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ymd = (y, m, d) => y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  const today = () => { const d = new Date(); return ymd(d.getFullYear(), d.getMonth(), d.getDate()); };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const money = n => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n) + ' ₽';
  const fmt = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  const fmtDate = ds => new Date(ds + 'T00:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  // Текущий момент в формате YYYY-MM-DDTHH:MM по локальным часам устройства
  const nowKey = () => new Date().toLocaleString('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(' ', 'T');
  const blank = () => ({ tasks: [], workouts: [], transactions: [], notesList: [], goals: [], goalChecks: {}, completedDays: [], categories: { income: [], expense: [] }, purchases: [], shopPriceMode: false, piggyEntries: [], piggyEnvelopes: [] });

  const PREP = 15, DURATION = 30, MAX_CATS = 10;
  let state = blank(), user = null, register = false, month = new Date();
  let remaining = DURATION, exercise = 0, phase = 'idle', running = false;
  let audioCtx = null, radioAudio = null, currentStation = 0;
  let noteId = null, noteSaveTimer = null, finType = 'expense';
  let dayDate = null, dayMarkConfirm = false, todayConfirm = false, noteDelConfirm = false, hintTimer = null;
  let reminderModalBuilt = false;
  let weatherView = null, weatherData = null, shopSaveTimer = null, pigSaveTimer = null;
  // Подтверждение удаления в копилке: храним id строки, которую ждёт второй клик
  let pigEnvConfirmId = null, pigEnvConfirmTimer = null;
  let pigHistConfirmId = null, pigHistConfirmTimer = null;

  // Комплекс от расслабляющих к интенсивным
  const exercises = [
    'Круги плечами',
    'Махи руками',
    'Наклоны в стороны',
    'Боковые наклоны к полу',
    'Бег на месте',
    'Скручивания на пресс',
    'Велосипед на пресс',
    'Планка на предплечьях',
    'Берпи'
  ];
  const stations = [
    { name: 'Record', url: 'https://radiorecord.hostingradio.ru/rr_main96.aacp' },
    { name: 'Rap Hits', url: 'https://radiorecord.hostingradio.ru/rap96.aacp' },
    { name: 'Рекорд 00-х', url: 'https://radiorecord.hostingradio.ru/200096.aacp' },
    { name: 'Chill-Out', url: 'https://radiorecord.hostingradio.ru/chil96.aacp' },
    { name: 'Rock', url: 'https://radiorecord.hostingradio.ru/rock96.aacp' },
    { name: 'Deep', url: 'https://radiorecord.hostingradio.ru/deep96.aacp' },
    { name: 'Ambient', url: 'https://radiorecord.hostingradio.ru/ambient96.aacp' }
  ];
  const WCODES = {0:'Ясно',1:'Преимущественно ясно',2:'Переменная облачность',3:'Пасмурно',45:'Туман',48:'Изморозь',51:'Морось',53:'Морось',55:'Морось',56:'Ледяная морось',57:'Ледяная морось',61:'Небольшой дождь',63:'Дождь',65:'Сильный дождь',66:'Ледяной дождь',67:'Ледяной дождь',71:'Небольшой снег',73:'Снег',75:'Сильный снег',77:'Снежные зёрна',80:'Ливень',81:'Ливень',82:'Сильный ливень',85:'Снегопад',86:'Снегопад',95:'Гроза',96:'Гроза с градом',99:'Гроза с градом'};

  // ---------- Хранилище ----------
  async function save() {
    if (!user || !client) return;
    const { error } = await client.from('my_day_data').upsert({ user_id: user.id, data: state, updated_at: new Date().toISOString() });
    if (error) console.error(error);
  }
  function sanitizeGoals() {
    const seen = new Set();
    const fixed = [];
    (state.goals || []).forEach(g => {
      let item = g;
      if (typeof g === 'string') item = { id: uid(), text: g };
      else if (g && typeof g === 'object') {
        if (!g.text && !g.id) return; // битая запись вида undefined
        item = { id: g.id || uid(), text: g.text || g.description || g.title || g.name || '' };
      } else return;
      item.text = String(item.text).trim();
      if (!item.text || seen.has(item.id)) return;
      seen.add(item.id);
      fixed.push(item);
    });
    state.goals = fixed;
    if (state.goalChecks && typeof state.goalChecks === 'object') {
      const ids = new Set(state.goals.map(g => g.id));
      for (const k in state.goalChecks) state.goalChecks[k] = (state.goalChecks[k] || []).filter(x => ids.has(x));
    }
  }
  function migrate() {
    if (!state.categories) state.categories = { income: [], expense: [] };
    if (!state.categories.income) state.categories.income = [];
    if (!state.categories.expense) state.categories.expense = [];
    // Задачи: старый формат {текст: {done}} → новый массив с датой, временем и флагом напоминания
    if (state.tasks && !Array.isArray(state.tasks)) {
      const converted = [];
      for (const text in state.tasks) {
        if (!text || text === 'undefined') continue;
        converted.push({ id: uid(), text, done: !!(state.tasks[text] && state.tasks[text].done), date: today(), time: null, notified: false });
      }
      state.tasks = converted;
    }
    if (!Array.isArray(state.tasks)) state.tasks = [];
    state.tasks.forEach(t => {
      if (!t.id) t.id = uid();
      if (!t.date) t.date = today();
      if (t.time === undefined) t.time = null;
      if (t.notified === undefined) t.notified = false;
    });
    // Заметки: старый формат без заголовка → первая строка становится заголовком
    if (!Array.isArray(state.notesList)) state.notesList = [];
    state.notesList.forEach(n => {
      if (!n.id) n.id = uid();
      if (n.title === undefined) {
        const text = n.text || '';
        const nl = text.indexOf('\n');
        if (nl > 0) {
          n.title = text.slice(0, nl).trim();
          n.text = text.slice(nl + 1);
        } else {
          n.title = text.trim() || 'Без названия';
          n.text = nl === -1 && text.trim() ? '' : (n.text || '');
        }
        if (!n.title) n.title = 'Без названия';
      }
      if (!n.date) n.date = '—';
    });
    // Покупки: список с ценами и режим подсчёта
    if (!Array.isArray(state.purchases)) state.purchases = [];
    state.purchases.forEach(p => {
      if (!p.id) p.id = uid();
      if (p.done === undefined) p.done = false;
      if (p.price === undefined) p.price = 0;
    });
    if (state.shopPriceMode === undefined) state.shopPriceMode = false;
    // Копилка: пополнения и конверты
    if (!Array.isArray(state.piggyEntries)) state.piggyEntries = [];
    state.piggyEntries.forEach(e => {
      if (!e.id) e.id = uid();
      if (!e.date) e.date = today();
      e.amount = Number(e.amount) || 0;
    });
    if (!Array.isArray(state.piggyEnvelopes)) state.piggyEnvelopes = [];
    state.piggyEnvelopes.forEach(e => {
      if (!e.id) e.id = uid();
      e.name = String(e.name || 'Конверт').trim() || 'Конверт';
      e.pct = Math.max(0, Math.min(100, Number(e.pct) || 0));
    });
    // Если проценты когда-то превышали 100 — приводим к допустимому виду
    let pctSum = state.piggyEnvelopes.reduce((s, e) => s + e.pct, 0);
    if (pctSum > 100) {
      for (const e of state.piggyEnvelopes) {
        const over = pctSum - 100;
        if (over <= 0) break;
        const cut = Math.min(e.pct, over);
        e.pct = Math.round((e.pct - cut) * 10) / 10;
        pctSum = Math.round((pctSum - cut) * 10) / 10;
      }
    }
    sanitizeGoals();
  }
  async function load() {
    if (client) {
      const { data, error } = await client.from('my_day_data').select('data').eq('user_id', user.id).maybeSingle();
      if (error) { console.error(error); }
      state = { ...blank(), ...(data?.data || {}) };
    }
    migrate();
    renderAll();
  }
  function showApp() {
    $('auth').classList.add('hidden');
    $('app').classList.remove('hidden');
    $('today-label').textContent = new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  async function enter(u) {
    if (user) return;
    user = u;
    showApp();
    restorePage();
    await load();
    checkReminders();
  }
  function resetToAuth() {
    user = null;
    state = blank();
    phase = 'idle'; running = false; remaining = DURATION; exercise = 0;
    noteId = null; dayDate = null;
    updateBadge();
    updateDueBanner();
    $('app').classList.add('hidden');
    $('auth').classList.remove('hidden');
  }

  // ---------- Вход ----------
  $('toggle-auth').onclick = () => {
    register = !register;
    $('auth-title').textContent = register ? 'Регистрация' : 'Войти';
    $('auth-submit').textContent = register ? 'Создать аккаунт' : 'Войти';
    $('toggle-auth').textContent = register ? 'Уже есть аккаунт? Войти' : 'Нет аккаунта? Зарегистрироваться';
    $('auth-message').textContent = '';
  };
  $('auth-form').onsubmit = async e => {
    e.preventDefault();
    if (!client) { $('auth-message').textContent = 'Не удалось подключиться к Supabase. Проверь config.js.'; return; }
    const email = $('email').value, password = $('password').value;
    $('auth-submit').disabled = true;
    const result = register ? await client.auth.signUp({ email, password }) : await client.auth.signInWithPassword({ email, password });
    $('auth-submit').disabled = false;
    if (result.error) { $('auth-message').textContent = result.error.message; return; }
    if (result.data.session) enter(result.data.user);
    else $('auth-message').textContent = 'Проверь почту и подтверди регистрацию, затем войди.';
  };
  $('logout').onclick = async () => { if (client) await client.auth.signOut(); resetToAuth(); };

  async function initAuth() {
    if (!client) return;
    const { data } = await client.auth.getSession();
    if (data?.session?.user) enter(data.session.user);
    client.auth.onAuthStateChange((ev, session) => {
      if (session?.user) enter(session.user);
      else if (ev === 'SIGNED_OUT') resetToAuth();
    });
  }

  // ---------- Навигация ----------
  const PAGES = ['home','tasks','workout','calendar','finance','radio','notes','weather','shopping','piggy'];
  function openPage(p) {
    if (!PAGES.includes(p)) p = 'home';
    document.querySelectorAll('.page').forEach(el => el.classList.add('hidden'));
    $('page-' + p).classList.remove('hidden');
    $('back-home').classList.toggle('hidden', p === 'home');
    $('today-label').classList.toggle('hidden', p === 'home');
    if (location.hash !== '#' + p) history.replaceState(null, '', '#' + p);
    localStorage.setItem('md_page', p);
    window.scrollTo(0, 0);
    if (p === 'weather' && $('w-temp').textContent === '—') $('weather-refresh').click();
    if (p === 'tasks') {
      if (!$('task-date').value) $('task-date').value = today();
      renderTasks();
    }
    if (p === 'shopping') renderShopping();
    if (p === 'piggy') renderPiggy();
  }
  function restorePage() {
    const h = (location.hash || '').replace('#', '');
    const saved = localStorage.getItem('md_page');
    openPage(PAGES.includes(h) ? h : (PAGES.includes(saved) ? saved : 'home'));
  }
  window.addEventListener('hashchange', () => {
    const h = (location.hash || '').replace('#', '');
    if (PAGES.includes(h)) openPage(h);
  });
  document.querySelectorAll('.tile').forEach(t => t.onclick = () => openPage(t.dataset.page));
  $('back-home').onclick = () => openPage('home');

  // ---------- Звук ----------
  function beep(times) {
    try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime;
    for (let i = 0; i < times; i++) {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.connect(g); g.connect(audioCtx.destination);
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, t0 + i * 0.45);
      g.gain.exponentialRampToValueAtTime(0.25, t0 + i * 0.45 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.45 + 0.35);
      o.start(t0 + i * 0.45); o.stop(t0 + i * 0.45 + 0.4);
    }
  }

  // ---------- Планер ----------
  function taskSortKey(t) { return (t.date || '9999') + 'T' + (t.time || '23:59'); }
  // Задачи с напоминанием, время которых наступило (или прошло), но не выполнены
  function dueTasks() {
    const nk = nowKey();
    return state.tasks.filter(t => !t.done && t.time && (t.date + 'T' + t.time) <= nk);
  }
  // Красный счётчик на плитке «Планер» на главной
  function updateBadge() {
    const tile = document.querySelector('.tile[data-page="tasks"]');
    if (!tile) return;
    let b = tile.querySelector('.tile-badge');
    const n = dueTasks().length;
    if (!n) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('span');
      b.className = 'tile-badge';
      b.style.cssText = 'position:absolute;top:6px;right:8px;background:#f08080;color:#3a1414;border-radius:999px;min-width:20px;height:20px;line-height:20px;font-size:12px;font-weight:800;text-align:center;padding:0 5px;box-shadow:0 2px 8px rgba(240,128,128,.5)';
      tile.style.position = 'relative';
      tile.appendChild(b);
    }
    b.textContent = n;
  }
  // Красная полоса сверху: видна в ЛЮБОЙ вкладке, пока есть невыполненные задачи со временем
  function updateDueBanner() {
    let el = document.getElementById('due-banner');
    const list = dueTasks();
    if (!user || !list.length) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'due-banner';
      el.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:55;background:#4a1f1f;color:#ffb3b3;padding:10px 16px;font-size:14px;font-weight:600;text-align:center;cursor:pointer;box-shadow:0 2px 12px rgba(0,0,0,.5)';
      el.onclick = () => openPage('tasks');
      document.body.appendChild(el);
    }
    el.textContent = '🔔 Пора выполнять: ' + list.map(t => t.text).join(' · ') + ' (нажми, чтобы открыть планер)';
  }
  // Всплывающая карточка «Пора выполнять»
  function buildReminderModal() {
    reminderModalBuilt = true;
    const overlay = document.createElement('div');
    overlay.id = 'reminder-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(5,10,6,.78);display:none;place-items:center;padding:18px;z-index:60';
    const panel = document.createElement('div');
    panel.style.cssText = 'width:min(100%,430px);max-height:86vh;overflow:auto;background:#151d18;border:1px solid #a5ef6b;border-radius:20px;padding:22px;box-shadow:0 0 30px rgba(165,239,107,.25);animation:modalIn .3s ease both';
    panel.innerHTML = '<h2 style="margin:0 0 12px;font-size:19px">Пора выполнять</h2><div id="reminder-list" style="display:grid;gap:8px;margin-bottom:16px"></div><button id="reminder-ok" style="width:100%;padding:12px;border:0;border-radius:12px;background:#a5ef6b;color:#14200f;font-weight:800;cursor:pointer;font-size:15px">Понял</button>';
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    overlay.querySelector('#reminder-ok').onclick = () => { overlay.style.display = 'none'; };
  }
  function showReminderModal(list) {
    if (!list.length) return;
    if (!reminderModalBuilt) buildReminderModal();
    const el = document.getElementById('reminder-list');
    el.innerHTML = '';
    list.forEach(t => {
      const d = document.createElement('div');
      d.style.cssText = 'background:#0d140f;border:1px solid #314237;border-radius:11px;padding:11px';
      d.innerHTML = '<b style="color:#f0a0a0">' + esc(t.text) + '</b><div style="color:#8e9b91;font-size:13px;margin-top:2px">' + fmtDate(t.date) + ' · ' + t.time + '</div>';
      el.appendChild(d);
    });
    document.getElementById('reminder-overlay').style.display = 'grid';
  }
  function renderTasks() {
    const list = $('task-list'); list.innerHTML = '';
    const nk = nowKey();
    const items = [...state.tasks].sort((a, b) => taskSortKey(a).localeCompare(taskSortKey(b)));
    let done = 0;
    items.forEach(t => {
      if (t.done) done++;
      const div = document.createElement('div');
      const overdue = !t.done && (t.date + 'T' + (t.time || '23:59')) <= nk;
      div.className = 'task' + (t.done ? ' done' : '') + (overdue ? ' overdue' : '');
      const when = t.time ? fmtDate(t.date) + ' · ' + t.time : (t.date === today() ? 'Сегодня' : fmtDate(t.date));
      const bell = t.time && !t.done ? ' 🔔' : '';
      div.innerHTML = '<input type="checkbox" data-id="' + esc(t.id) + '"' + (t.done ? ' checked' : '') + '><span>' + esc(t.text) + '</span><small class="task-when">' + when + bell + '</small><button class="task-del" data-id="' + esc(t.id) + '" title="Удалить задачу">&#10005;</button>';
      list.appendChild(div);
    });
    $('task-count').textContent = done + ' из ' + items.length + ' выполнено';
    updateBadge();
    updateDueBanner();
  }
  $('task-add').onclick = () => {
    const v = $('task-input').value.trim();
    if (!v) { $('task-msg').textContent = 'Введи текст задачи'; return; }
    const date = $('task-date').value || today();
    const time = $('task-time').value || null;
    state.tasks.push({ id: uid(), text: v, done: false, date, time, notified: false });
    $('task-input').value = '';
    $('task-msg').textContent = time ? 'Напоминание прозвенит ' + fmtDate(date) + ' в ' + time + ' (если сайт открыт)' : 'Задача на ' + (date === today() ? 'сегодня' : fmtDate(date));
    save(); renderTasks();
    checkReminders();
  };
  $('task-input').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('task-add').click(); } };
  $('task-list').addEventListener('change', e => {
    if (!e.target.matches('input')) return;
    const t = state.tasks.find(x => x.id === e.target.dataset.id);
    if (t) { t.done = e.target.checked; if (t.done) t.notified = true; save(); renderTasks(); }
  });
  $('task-list').addEventListener('click', e => {
    const b = e.target.closest('.task-del');
    if (!b) return;
    state.tasks = state.tasks.filter(t => t.id !== b.dataset.id);
    save(); renderTasks();
  });
  // Проверка напоминаний: звук + карточка в момент наступления, полоса и счётчик — постоянно
  function checkReminders() {
    if (!user) { updateDueBanner(); return; }
    const nk = nowKey();
    const fired = [];
    state.tasks.forEach(t => {
      if (t.done || !t.time || t.notified) return;
      if (t.date + 'T' + t.time <= nk) {
        t.notified = true;
        fired.push(t);
      }
    });
    updateBadge();
    updateDueBanner();
    if (fired.length) {
      beep(1);
      showReminderModal(fired);
      save();
      if (!$('page-tasks').classList.contains('hidden')) renderTasks();
    }
  }
  // Проверяем каждые 5 секунд + при возврате во вкладку (браузер замедляет таймеры в фоне)
  setInterval(checkReminders, 5000);
  window.addEventListener('focus', () => { if (user) checkReminders(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && user) checkReminders(); });

  // ---------- Зарядка ----------
  function renderWorkout() {
    const markedToday = state.workouts.some(w => w.date === today());
    $('w-done').disabled = markedToday;
    if (phase === 'idle') {
      $('ex-name').textContent = 'Нажми «Начать»';
      $('ex-timer').textContent = fmt(DURATION);
      $('ex-status').textContent = markedToday ? 'Сегодня уже отмечена' : exercises.length + ' упражнений ждут тебя';
    } else if (phase === 'prep') {
      $('ex-name').textContent = 'Подготовка: ' + exercises[exercise];
      $('ex-timer').textContent = fmt(remaining);
      $('ex-status').textContent = 'Упражнение начнётся автоматически';
    } else {
      $('ex-name').textContent = exercises[exercise];
      $('ex-timer').textContent = fmt(remaining);
      $('ex-status').textContent = 'Упражнение идёт';
    }
    $('w-skip').disabled = phase !== 'prep';
    $('w-next').disabled = phase === 'idle';
    $('workout-list').innerHTML = exercises.map((e, i) =>
      '<li class="' + (phase !== 'idle' && i < exercise ? 'done' : '') + '">' + esc(e) + '</li>').join('');
    const bar = $('ex-progress');
    if (bar) bar.style.width = (phase === 'idle' ? 0 : Math.round((exercise + (phase === 'prep' ? 0.5 : 1)) / exercises.length * 100)) + '%';
  }
  function tick() {
    if (!running) return;
    remaining--;
    if (remaining <= 0) {
      if (phase === 'prep') { phase = 'run'; remaining = DURATION; beep(1); }
      else {
        beep(2);
        if (exercise < exercises.length - 1) { exercise++; phase = 'prep'; remaining = PREP; }
        else { beep(3); running = false; phase = 'idle'; state.workouts.push({ date: today() }); save(); }
      }
    }
    renderWorkout();
  }
  $('w-start').onclick = () => {
    if (phase === 'idle') { exercise = 0; phase = 'prep'; remaining = PREP; running = true; }
    else running = true;
    renderWorkout();
  };
  $('w-pause').onclick = () => { running = !running; renderWorkout(); };
  $('w-skip').onclick = () => { if (phase === 'prep') { phase = 'run'; remaining = DURATION; renderWorkout(); } };
  $('w-next').onclick = () => {
    if (phase === 'idle') return;
    if (exercise < exercises.length - 1) { exercise++; phase = 'prep'; remaining = PREP; running = false; }
    else { running = false; phase = 'idle'; }
    renderWorkout();
  };
  $('w-done').onclick = () => {
    state.workouts.push({ date: today() });
    save(); renderWorkout();
  };
  setInterval(tick, 1000);

  // ---------- Цели ----------
  function dayChecks(ds) { return state.goalChecks[ds] || []; }
  function toggleGoalCheck(ds, id) {
    const arr = new Set(dayChecks(ds));
    arr.has(id) ? arr.delete(id) : arr.add(id);
    state.goalChecks[ds] = [...arr];
    if (ds === today()) renderGoals();
  }
  function renderGoals() {
    const list = $('goals-list'); list.innerHTML = '';
    const checks = dayChecks(today());
    let done = 0;
    state.goals.forEach(g => {
      const c = checks.includes(g.id);
      if (c) done++;
      const div = document.createElement('div');
      div.className = 'goal' + (c ? ' done' : '');
      div.innerHTML = '<label><input type="checkbox" data-id="' + g.id + '"' + (c ? ' checked' : '') + '><span>' + esc(g.text) + '</span></label><button class="goal-del" data-id="' + g.id + '" title="Удалить цель">&#10005;</button>';
      list.appendChild(div);
    });
    $('goal-counter').textContent = done + ' из ' + state.goals.length + ' выполнено';
    const b = $('mark-today');
    b.disabled = state.goals.length === 0 || done < state.goals.length;
    if (!todayConfirm) b.textContent = 'Отметить день выполненным';
  }
  $('goal-add').onclick = () => {
    const v = $('goal-input').value.trim();
    if (!v) return;
    state.goals.push({ id: uid(), text: v });
    $('goal-input').value = '';
    save(); renderGoals();
  };
  $('goals-list').addEventListener('change', e => {
    if (!e.target.matches('input')) return;
    toggleGoalCheck(today(), e.target.dataset.id);
    save();
  });
  $('goals-list').addEventListener('click', e => {
    const b = e.target.closest('.goal-del');
    if (!b) return;
    const id = b.dataset.id;
    state.goals = state.goals.filter(g => g.id !== id);
    for (const k in state.goalChecks) state.goalChecks[k] = state.goalChecks[k].filter(x => x !== id);
    save(); renderGoals(); renderCalendar();
  });
  function markDay(ds, v) {
    const set = new Set(state.completedDays);
    v ? set.add(ds) : set.delete(ds);
    state.completedDays = [...set].sort();
  }
  $('mark-today').onclick = () => {
    const b = $('mark-today');
    if (!todayConfirm) {
      todayConfirm = true;
      b.textContent = 'Подтвердить отметку?';
      b.classList.add('confirming');
      setTimeout(() => { todayConfirm = false; b.classList.remove('confirming'); renderGoals(); }, 3500);
      return;
    }
    todayConfirm = false;
    b.classList.remove('confirming');
    markDay(today(), true);
    save(); renderGoals(); renderCalendar();
  };

  // ---------- Календарь ----------
  function renderCalendar() {
    const y = month.getFullYear(), m = month.getMonth();
    $('cal-month-label').textContent = month.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
    const grid = $('cal-grid'); grid.innerHTML = '';
    ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].forEach(d => {
      const el = document.createElement('div'); el.className = 'cal-dow'; el.textContent = d; grid.appendChild(el);
    });
    const offset = (new Date(y, m, 1).getDay() + 6) % 7;
    const dim = new Date(y, m + 1, 0).getDate();
    const t = today();
    for (let i = 0; i < offset; i++) {
      const el = document.createElement('div'); el.className = 'cal-day empty'; grid.appendChild(el);
    }
    for (let d = 1; d <= dim; d++) {
      const ds = ymd(y, m, d);
      const el = document.createElement('div');
      el.className = 'cal-day' + (state.completedDays.includes(ds) ? ' goal-done' : '') + (ds > t ? ' future' : '') + (ds === t ? ' today' : '');
      el.textContent = d;
      if (ds > t) el.onclick = () => calHint('День ещё не наступил — отметить нельзя');
      else el.onclick = () => openDay(ds);
      grid.appendChild(el);
    }
  }
  function calHint(msg) {
    const h = $('cal-hint');
    h.textContent = msg; h.classList.add('warn');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      h.textContent = 'Зелёный день — цели закрыты. Нажми на день, чтобы открыть меню.';
      h.classList.remove('warn');
    }, 2500);
  }
  $('cal-prev').onclick = () => { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); renderCalendar(); };
  $('cal-next').onclick = () => { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); renderCalendar(); };

  // ---------- Меню дня ----------
  function openDay(ds) {
    dayDate = ds; dayMarkConfirm = false;
    $('day-title').textContent = new Date(ds + 'T00:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
    renderDayGoals();
    updateDayMark();
    $('day-modal').classList.remove('hidden');
  }
  function updateDayMark() {
    const done = state.completedDays.includes(dayDate);
    const b = $('day-mark');
    b.textContent = done ? 'Снять отметку' : 'Отметить день выполненным';
    b.classList.toggle('success', done);
    b.classList.remove('confirming');
    b.disabled = state.goals.length === 0;
    $('day-empty-note').classList.toggle('hidden', state.goals.length > 0);
    const checks = dayChecks(dayDate);
    const nDone = state.goals.filter(g => checks.includes(g.id)).length;
    $('day-note').textContent = state.goals.length ? ('Выполнено целей: ' + nDone + ' из ' + state.goals.length) : '';
  }
  function renderDayGoals() {
    const list = $('day-goals'); list.innerHTML = '';
    const checks = dayChecks(dayDate);
    state.goals.forEach(g => {
      const div = document.createElement('div');
      div.className = 'day-goal';
      div.innerHTML = '<label><input type="checkbox" data-id="' + g.id + '"' + (checks.includes(g.id) ? ' checked' : '') + '><span>' + esc(g.text) + '</span></label>';
      list.appendChild(div);
    });
  }
  $('day-goals').addEventListener('change', e => {
    if (!e.target.matches('input')) return;
    toggleGoalCheck(dayDate, e.target.dataset.id);
    save(); updateDayMark();
  });
  $('day-mark').onclick = () => {
    const b = $('day-mark');
    if (!dayMarkConfirm) {
      dayMarkConfirm = true;
      b.textContent = 'Подтвердить?';
      b.classList.add('confirming');
      setTimeout(() => { if (dayDate) { dayMarkConfirm = false; updateDayMark(); } }, 3500);
      return;
    }
    dayMarkConfirm = false;
    const done = state.completedDays.includes(dayDate);
    markDay(dayDate, !done);
    save(); renderCalendar(); closeDay();
  };
  function closeDay() { $('day-modal').classList.add('hidden'); dayDate = null; }
  $('day-close').onclick = closeDay;
  $('day-modal').addEventListener('click', e => { if (e.target.id === 'day-modal') closeDay(); });

  // ---------- Финансы ----------
  function setType(t) {
    finType = t;
    document.querySelectorAll('#fin-type .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.type === t));
    renderCatSelect();
  }
  document.querySelectorAll('#fin-type .seg-btn').forEach(b => b.onclick = () => setType(b.dataset.type));
  function renderCatSelect() {
    const sel = $('fin-category'); sel.innerHTML = '';
    const cats = state.categories[finType] || [];
    if (!cats.length) {
      const o = document.createElement('option'); o.value = ''; o.textContent = '— добавь категорию ниже —';
      sel.appendChild(o); return;
    }
    cats.forEach(c => {
      const o = document.createElement('option'); o.value = c; o.textContent = c; sel.appendChild(o);
    });
  }
  $('fin-add-cat').onclick = () => {
    const name = $('fin-new-cat').value.trim();
    if (!name) { $('fin-msg').textContent = 'Введи название категории'; return; }
    if (name.length > 30) { $('fin-msg').textContent = 'Название — до 30 символов'; return; }
    const list = state.categories[finType];
    if (list.some(c => c.toLowerCase() === name.toLowerCase())) { $('fin-msg').textContent = 'Такая категория уже есть'; return; }
    if (list.length >= MAX_CATS) { $('fin-msg').textContent = 'Максимум 10 категорий для ' + (finType === 'income' ? 'доходов' : 'расходов'); return; }
    list.push(name);
    $('fin-new-cat').value = ''; $('fin-msg').textContent = '';
    save(); renderCatSelect();
  };
  $('fin-add').onclick = async () => {
    const amount = parseFloat($('fin-amount').value);
    if (!amount || amount <= 0) { $('fin-msg').textContent = 'Введи сумму'; return; }
    const cat = $('fin-category').value;
    if (!cat) { $('fin-msg').textContent = 'Выбери или добавь категорию'; return; }
    state.transactions.push({ id: uid(), date: today(), type: finType, amount, cat });
    $('fin-amount').value = ''; $('fin-msg').textContent = '';
    await save(); renderFin();
  };
  function renderFin() {
    let inc = 0, exp = 0;
    state.transactions.forEach(t => t.type === 'income' ? inc += t.amount : exp += t.amount);
    $('fin-income').textContent = money(inc);
    $('fin-expense').textContent = money(exp);
    $('fin-balance').textContent = money(inc - exp);
    renderCatSelect();
    renderHistory();
    renderFinStats();
  }
  function renderHistory() {
    const list = $('fin-history'); list.innerHTML = '';
    const items = [...state.transactions].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
    if (!items.length) { list.innerHTML = '<div class="muted">Пока нет операций</div>'; return; }
    items.slice(0, 40).forEach(t => {
      const row = document.createElement('div');
      row.className = 'fin-row';
      row.innerHTML = '<div><b class="' + (t.type === 'income' ? 'accent' : '') + '">' + (t.type === 'income' ? '+' : '−') + money(t.amount) + '</b><div class="muted">' + esc(t.cat || 'Без категории') + ' · ' + t.date + '</div></div><button class="fin-del" data-id="' + t.id + '">&#10005;</button>';
      list.appendChild(row);
    });
  }
  $('fin-history').addEventListener('click', e => {
    const b = e.target.closest('.fin-del');
    if (!b) return;
    state.transactions = state.transactions.filter(t => t.id !== b.dataset.id);
    save(); renderFin();
  });
  function periodRange() {
    const p = $('fin-period').value;
    const now = new Date(), y = now.getFullYear(), m = now.getMonth();
    if (p === 'month') return [ymd(y, m, 1), today()];
    if (p === 'prev') return [ymd(m === 0 ? y - 1 : y, m === 0 ? 11 : m - 1, 1), ymd(y, m, 0)];
    if (p === '3m') { const s = new Date(y, m - 2, 1); return [ymd(s.getFullYear(), s.getMonth(), 1), today()]; }
    if (p === 'all') return ['0000-01-01', today()];
    return [$('fin-from').value || '0000-01-01', $('fin-to').value || today()];
  }
  $('fin-period').onchange = () => {
    $('fin-custom-dates').classList.toggle('hidden', $('fin-period').value !== 'custom');
    renderFinStats();
  };
  $('fin-from').onchange = renderFinStats;
  $('fin-to').onchange = renderFinStats;
  function renderCatBars(el, items, total, cls) {
    el.innerHTML = '';
    if (!items.length) { el.innerHTML = '<div class="muted">Нет данных за период</div>'; return; }
    const agg = {};
    items.forEach(t => { const c = t.cat || 'Без категории'; agg[c] = (agg[c] || 0) + t.amount; });
    Object.entries(agg).sort((a, b) => b[1] - a[1]).forEach(([c, sum]) => {
      const pct = total ? Math.round(sum / total * 100) : 0;
      const div = document.createElement('div');
      div.className = 'cat-bar-row';
      div.innerHTML = '<div class="cat-bar-head"><span>' + esc(c) + '</span><span>' + money(sum) + ' · ' + pct + '%</span></div><div class="cat-bar"><div class="cat-bar-fill ' + cls + '" style="width:' + pct + '%"></div></div>';
      el.appendChild(div);
    });
  }
  function renderFinStats() {
    const [from, to] = periodRange();
    const ts = state.transactions.filter(t => t.date >= from && t.date <= to);
    let inc = 0, exp = 0;
    ts.forEach(t => t.type === 'income' ? inc += t.amount : exp += t.amount);
    $('stat-income').textContent = money(inc);
    $('stat-expense').textContent = money(exp);
    $('stat-balance').textContent = money(inc - exp);
    renderCatBars($('stat-income-cats'), ts.filter(t => t.type === 'income'), inc, '');
    renderCatBars($('stat-expense-cats'), ts.filter(t => t.type === 'expense'), exp, 'out');
    const el = $('stat-months'); el.innerHTML = '';
    const now = new Date();
    const rows = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const s = ymd(d.getFullYear(), d.getMonth(), 1);
      const e = ymd(d.getFullYear(), d.getMonth(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate());
      let mi = 0, me = 0;
      state.transactions.filter(t => t.date >= s && t.date <= e).forEach(t => t.type === 'income' ? mi += t.amount : me += t.amount);
      rows.push({ name: d.toLocaleDateString('ru-RU', { month: 'short', year: '2-digit' }), inc: mi, exp: me });
    }
    const max = Math.max(1, ...rows.map(r => Math.max(r.inc, r.exp)));
    rows.forEach(r => {
      const div = document.createElement('div');
      div.className = 'month-row';
      div.innerHTML = '<div class="month-head"><span>' + r.name + '</span><span class="accent">+' + money(r.inc) + '</span><span class="muted">−' + money(r.exp) + '</span></div><div class="cat-bar"><div class="cat-bar-fill" style="width:' + Math.round(r.inc / max * 100) + '%"></div></div><div class="cat-bar"><div class="cat-bar-fill out" style="width:' + Math.round(r.exp / max * 100) + '%"></div></div>';
      el.appendChild(div);
    });
  }

  // ---------- Радио ----------
  function renderStations() {
    const box = $('station-list'); box.innerHTML = '';
    stations.forEach((s, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ghost station' + (i === currentStation ? ' active' : '');
      b.textContent = s.name;
      b.onclick = () => { currentStation = i; renderStations(); if (radioAudio) { radioAudio.src = s.url; radioAudio.play().catch(() => {}); } };
      box.appendChild(b);
    });
  }
  $('radio-play').onclick = () => {
    radioAudio = radioAudio || new Audio();
    if (!radioAudio.src) radioAudio.src = stations[currentStation].url;
    radioAudio.play().catch(() => {});
  };
  $('radio-pause').onclick = () => { if (radioAudio) radioAudio.pause(); };

  // ---------- Заметки ----------
  function renderNotes() {
    const list = $('notes-list'); list.innerHTML = '';
    if (!state.notesList.length) {
      list.innerHTML = '<div class="muted">Пока нет заметок. Нажми «+ Новая».</div>';
      return;
    }
    [...state.notesList].sort((a, b) => b.id.localeCompare(a.id)).forEach(n => {
      const div = document.createElement('div');
      div.className = 'note-card';
      div.innerHTML = '<div class="note-title">' + esc(n.title || 'Без названия') + '</div>';
      div.onclick = () => openNote(n.id);
      list.appendChild(div);
    });
  }
  function openNote(id) {
    const n = state.notesList.find(x => x.id === id);
    if (!n) return;
    noteId = id; noteDelConfirm = false;
    $('note-del').textContent = 'Удалить';
    $('notes-list-view').classList.add('hidden');
    $('notes-editor').classList.remove('hidden');
    $('note-title').value = n.title || '';
    $('note-editor').value = n.text || '';
  }
  $('note-new').onclick = () => {
    const n = { id: uid(), title: '', text: '', date: new Date().toLocaleDateString('ru-RU') };
    state.notesList.push(n);
    save(); openNote(n.id);
  };
  $('note-back').onclick = () => {
    $('notes-editor').classList.add('hidden');
    $('notes-list-view').classList.remove('hidden');
    noteId = null; renderNotes();
  };
  function saveCurrentNote() {
    const n = state.notesList.find(x => x.id === noteId);
    if (!n) return;
    n.title = $('note-title').value.trim() || 'Без названия';
    n.text = $('note-editor').value;
    n.date = new Date().toLocaleDateString('ru-RU');
    clearTimeout(noteSaveTimer);
    noteSaveTimer = setTimeout(save, 600);
  }
  $('note-title').oninput = saveCurrentNote;
  $('note-editor').oninput = saveCurrentNote;
  $('note-del').onclick = () => {
    if (!noteDelConfirm) {
      noteDelConfirm = true;
      $('note-del').textContent = 'Точно удалить?';
      setTimeout(() => { noteDelConfirm = false; $('note-del').textContent = 'Удалить'; }, 3500);
      return;
    }
    state.notesList = state.notesList.filter(x => x.id !== noteId);
    noteDelConfirm = false; $('note-del').textContent = 'Удалить';
    save();
    $('notes-editor').classList.add('hidden');
    $('notes-list-view').classList.remove('hidden');
    renderNotes();
  };

  // ---------- Погода ----------
  async function cityName(lat, lon) {
    try {
      const r = await fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=ru&lat=' + lat + '&lon=' + lon);
      const j = await r.json();
      const a = j.address || {};
      return a.city || a.town || a.village || a.municipality || a.county || '';
    } catch (e) { return ''; }
  }
  // Кнопки «По часам» / «5 дней»: содержимое скрыто, пока раздел не выбран
  function setWeatherView(v) {
    // Повторное нажатие на активную кнопку закрывает раздел
    weatherView = (weatherView === v) ? null : v;
    document.querySelectorAll('#w-tabs .seg-btn').forEach(x => x.classList.toggle('active', x.dataset.view === weatherView));
    $('w-hourly').classList.toggle('hidden', weatherView !== 'hours');
    $('w-daily').classList.toggle('hidden', weatherView !== 'days');
  }
  document.querySelectorAll('#w-tabs .seg-btn').forEach(b => b.onclick = () => setWeatherView(b.dataset.view));
  // Почасовой прогноз: вертикальный список по центру, прокручивается вниз
  function renderHourly(j) {
    const box = $('w-hourly'); box.innerHTML = '';
    const h = j.hourly;
    if (!h || !h.time) { box.innerHTML = '<div class="muted">Нет данных по часам</div>'; return; }
    const nowH = nowKey().slice(0, 13); // YYYY-MM-DDTHH
    let idx = h.time.findIndex(t => t.slice(0, 13) >= nowH);
    if (idx < 0) idx = 0;
    const times = h.time.slice(idx, idx + 24);
    const temps = h.temperature_2m.slice(idx, idx + 24);
    const codes = h.weather_code.slice(idx, idx + 24);
    times.forEach((t, i) => {
      const row = document.createElement('div');
      row.className = 'day-row';
      row.innerHTML = '<b>' + esc(t.slice(11, 16)) + '</b><span>' + esc(WCODES[codes[i]] || '') + '</span><span class="day-temp"><b>' + Math.round(temps[i]) + '°</b></span>';
      box.appendChild(row);
    });
  }
  // Пятидневка: плавная кривая на всю ширину, без горизонтального скролла
  function renderDailyChart(j) {
    const box = $('w-daily'); box.innerHTML = '';
    const d = j.daily;
    if (!d || !d.time) { box.innerHTML = '<div class="muted">Нет прогноза на дни</div>'; return; }
    const n = Math.min(5, d.time.length);
    const maxT = [], minT = [], labels = [];
    for (let i = 0; i < n; i++) {
      maxT.push(d.temperature_2m_max[i]);
      minT.push(d.temperature_2m_min[i]);
      labels.push(new Date(d.time[i] + 'T00:00:00').toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' }));
    }
    const lo = Math.min(...minT), hi = Math.max(...maxT);
    const span = (hi - lo) || 1;
    const W = 300, top = 18, bottom = 92;
    const toY = t => bottom - (t - lo) / span * (bottom - top);
    const ptsMax = maxT.map((t, i) => [Math.round((i + 0.5) * W / n), Math.round(toY(t))]);
    const ptsMin = minT.map((t, i) => [Math.round((i + 0.5) * W / n), Math.round(toY(t))]);
    const smooth = pts => {
      let p = 'M' + pts[0][0] + ',' + pts[0][1];
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
        const cx = (x0 + x1) / 2;
        p += ' C' + cx + ',' + y0 + ' ' + cx + ',' + y1 + ' ' + x1 + ',' + y1;
      }
      return p;
    };
    const dots = pts => pts.map(p => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3.5" fill="#a5ef6b"/>').join('');
    const dotsMin = pts => pts.map(p => '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3" fill="#e0a75e"/>').join('');
    box.innerHTML =
      '<div class="chart-wrap">' +
      '<svg viewBox="0 0 ' + W + ' 110" preserveAspectRatio="none" class="w-chart">' +
      '<path d="' + smooth(ptsMax) + '" fill="none" stroke="#a5ef6b" stroke-width="3" stroke-linecap="round" vector-effect="non-scaling-stroke"/>' +
      dots(ptsMax) +
      '<path d="' + smooth(ptsMin) + '" fill="none" stroke="#e0a75e" stroke-width="2" stroke-linecap="round" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>' +
      dotsMin(ptsMin) +
      '</svg>' +
      '<div class="day-cols">' +
      labels.map((l, i) => '<div><b>' + esc(l) + '</b><div class="muted">' + Math.round(minT[i]) + '° / <span class="accent">' + Math.round(maxT[i]) + '°</span></div></div>').join('') +
      '</div>' +
      '<div class="chart-legend muted">— максимум · ┄ минимум</div>' +
      '</div>';
  }
  async function loadWeather(lat, lon, city) {
    $('w-status').textContent = 'Загружаю...';
    try {
      const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
        '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m' +
        '&hourly=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=5&timezone=auto');
      const j = await r.json();
      weatherData = j;
      const c = j.current;
      $('w-city').textContent = city || 'Твоё место';
      $('w-temp').textContent = Math.round(c.temperature_2m) + '°';
      $('w-desc').textContent = WCODES[c.weather_code] || '';
      $('w-feels').textContent = Math.round(c.apparent_temperature) + '°';
      $('w-hum').textContent = c.relative_humidity_2m + '%';
      $('w-wind').textContent = Math.round(c.wind_speed_10m) + ' км/ч';
      renderHourly(j);
      renderDailyChart(j);
      // Разделы «По часам» и «5 дней» остаются скрытыми, пока пользователь сам их не откроет
      if (weatherView === null) {
        $('w-hourly').classList.add('hidden');
        $('w-daily').classList.add('hidden');
        document.querySelectorAll('#w-tabs .seg-btn').forEach(x => x.classList.remove('active'));
      } else {
        $('w-hourly').classList.toggle('hidden', weatherView !== 'hours');
        $('w-daily').classList.toggle('hidden', weatherView !== 'days');
      }
      $('w-status').textContent = '';
      const wb = document.querySelector('.weather-box');
      if (wb) { wb.classList.remove('updated'); void wb.offsetWidth; wb.classList.add('updated'); }
    } catch (e) {
      $('w-status').textContent = 'Не удалось загрузить погоду. Проверь интернет и нажми «Обновить».';
    }
  }
  $('weather-refresh').onclick = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        async p => {
          const name = await cityName(p.coords.latitude, p.coords.longitude);
          loadWeather(p.coords.latitude, p.coords.longitude, name || 'Твоё место');
        },
        () => loadWeather(55.03, 82.92, 'Новосибирск'),
        { timeout: 6000 }
      );
    } else loadWeather(55.03, 82.92, 'Новосибирск');
  };

  // ---------- Покупки ----------
  function shoppingTotal() {
    return state.purchases.filter(p => p.done).reduce((s, p) => s + (Number(p.price) || 0), 0);
  }
  function renderShopping() {
    $('shop-price-mode').checked = !!state.shopPriceMode;
    const list = $('shop-list'); list.innerHTML = '';
    if (!state.purchases.length) {
      list.innerHTML = '<div class="muted">Список пуст. Добавь первую покупку.</div>';
    } else {
      state.purchases.forEach(p => {
        const div = document.createElement('div');
        div.className = 'task shop-row' + (p.done ? ' done' : '');
        let inner = '<input type="checkbox" data-id="' + esc(p.id) + '"' + (p.done ? ' checked' : '') + '><span class="shop-name">' + esc(p.text) + '</span>';
        if (state.shopPriceMode) {
          // Поле цены всегда видно: вводишь — значение сразу видно в строке этой покупки
          inner += '<input type="number" class="shop-price" data-id="' + esc(p.id) + '" min="0" step="0.01" placeholder="Цена, ₽" value="' + (p.price ? p.price : '') + '">';
          // Рядом с чекбоксом дублируем сумму цифрами зелёным
          inner += '<small class="shop-price-label">' + (p.price ? money(p.price) : '') + '</small>';
        }
        inner += '<button class="task-del" data-id="' + esc(p.id) + '" title="Удалить">&#10005;</button>';
        div.innerHTML = inner;
        list.appendChild(div);
      });
    }
    // Общая сумма — только когда режим цен включён
    const t = $('shop-total');
    if (state.shopPriceMode) {
      t.classList.remove('hidden');
      t.textContent = 'Потрачено: ' + money(shoppingTotal());
    } else {
      t.classList.add('hidden');
    }
  }
  $('shop-add').onclick = () => {
    const v = $('shop-input').value.trim();
    if (!v) return;
    state.purchases.push({ id: uid(), text: v, done: false, price: 0 });
    $('shop-input').value = '';
    save(); renderShopping();
  };
  $('shop-input').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('shop-add').click(); } };
  $('shop-price-mode').onchange = () => {
    state.shopPriceMode = $('shop-price-mode').checked;
    save(); renderShopping();
  };
  $('shop-list').addEventListener('change', e => {
    if (!e.target.matches('input[type=checkbox]')) return;
    const p = state.purchases.find(x => x.id === e.target.dataset.id);
    if (p) { p.done = e.target.checked; save(); renderShopping(); }
  });
  $('shop-list').addEventListener('input', e => {
    if (!e.target.matches('.shop-price')) return;
    const p = state.purchases.find(x => x.id === e.target.dataset.id);
    if (!p) return;
    p.price = parseFloat(e.target.value) || 0;
    // Сумма конкретной покупки видна сразу рядом с названием
    const label = e.target.closest('.shop-row').querySelector('.shop-price-label');
    if (label) label.textContent = p.price ? money(p.price) : '';
    $('shop-total').textContent = 'Потрачено: ' + money(shoppingTotal());
    clearTimeout(shopSaveTimer);
    shopSaveTimer = setTimeout(save, 600);
  });
  $('shop-list').addEventListener('click', e => {
    const b = e.target.closest('.task-del');
    if (!b) return;
    state.purchases = state.purchases.filter(p => p.id !== b.dataset.id);
    save(); renderShopping();
  });

  // ---------- Копилка ----------
  function pigTotal() {
    return state.piggyEntries.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  }
  function pigPctSum() {
    return Math.round(state.piggyEnvelopes.reduce((s, e) => s + (Number(e.pct) || 0), 0) * 10) / 10;
  }
  // Накоплено в конверте: доля каждого пополнения по текущим процентам конверта
  function pigEnvelopeAmount(env) {
    const pct = Number(env.pct) || 0;
    if (!pct) return 0;
    return state.piggyEntries.reduce((s, e) => s + (Number(e.amount) || 0) * pct / 100, 0);
  }
  function renderPiggy() {
    const total = pigTotal();
    const pctSum = pigPctSum();
    $('pig-total').textContent = money(total);
    $('pig-env-count').textContent = state.piggyEnvelopes.length;
    $('pig-free').textContent = (100 - pctSum) + '%';
    // Конверты: крестик-подтверждение для каждой строки
    const envList = $('pig-env-list'); envList.innerHTML = '';
    if (!state.piggyEnvelopes.length) {
      envList.innerHTML = '<div class="muted">Конвертов пока нет. Добавь первый: название и процент.</div>';
    } else {
      state.piggyEnvelopes.forEach(e => {
        const div = document.createElement('div');
        div.className = 'task pig-env-row';
        const del = pigEnvConfirmId === e.id ? 'Точно?' : '&#10005;';
        div.innerHTML =
          '<span class="env-name">' + esc(e.name) + '</span>' +
          '<span class="env-pct">' + e.pct + '%</span>' +
          '<span class="env-sum">' + money(pigEnvelopeAmount(e)) + '</span>' +
          '<button class="task-del' + (pigEnvConfirmId === e.id ? ' confirming' : '') + '" data-id="' + esc(e.id) + '" title="Удалить конверт">' + del + '</button>';
        envList.appendChild(div);
      });
    }
    // История пополнений: крестик-подтверждение для каждой строки
    const hist = $('pig-history'); hist.innerHTML = '';
    if (!state.piggyEntries.length) {
      hist.innerHTML = '<div class="muted">Пополнений пока нет.</div>';
    } else {
      [...state.piggyEntries].sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id)).slice(0, 30).forEach(e => {
        const div = document.createElement('div');
        div.className = 'task';
        const del = pigHistConfirmId === e.id ? 'Точно?' : '&#10005;';
        div.innerHTML =
          '<span>' + money(e.amount) + '</span>' +
          '<small class="task-when">' + (e.date === today() ? 'Сегодня' : fmtDate(e.date)) + '</small>' +
          '<button class="task-del' + (pigHistConfirmId === e.id ? ' confirming' : '') + '" data-id="' + esc(e.id) + '" title="Удалить пополнение">' + del + '</button>';
        hist.appendChild(div);
      });
    }
  }
  $('pig-add').onclick = () => {
    const amount = parseFloat($('pig-amount').value);
    if (!amount || amount <= 0) { $('pig-msg').textContent = 'Введи сумму пополнения'; return; }
    state.piggyEntries.push({ id: uid(), amount, date: today() });
    $('pig-amount').value = '';
    if (state.piggyEnvelopes.length) {
      $('pig-msg').textContent = 'Добавлено ' + money(amount) + ' — распределено по конвертам';
    } else {
      $('pig-msg').textContent = 'Добавлено ' + money(amount) + '. Пока нет конвертов — деньги лежат в копилке';
    }
    save(); renderPiggy();
  };
  $('pig-amount').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('pig-add').click(); } };
  $('pig-env-add').onclick = () => {
    const name = $('pig-env-name').value.trim();
    const pct = Math.round((parseFloat($('pig-env-pct').value) || 0) * 10) / 10;
    if (!name) { $('pig-env-msg').textContent = 'Введи название конверта'; return; }
    if (name.length > 30) { $('pig-env-msg').textContent = 'Название — до 30 символов'; return; }
    if (!pct || pct <= 0) { $('pig-env-msg').textContent = 'Укажи процент от 0,1 до 100'; return; }
    if (pct > 100) { $('pig-env-msg').textContent = 'Процент не может быть больше 100'; return; }
    const sum = pigPctSum();
    if (sum + pct > 100) {
      $('pig-env-msg').textContent = 'Сумма процентов превысит 100%. Свободно только ' + (100 - sum) + '%';
      return;
    }
    state.piggyEnvelopes.push({ id: uid(), name, pct });
    $('pig-env-name').value = ''; $('pig-env-pct').value = '';
    $('pig-env-msg').textContent = '';
    save(); renderPiggy();
  };
  $('pig-env-pct').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('pig-env-add').click(); } };
  // Удаление конверта: первый клик — «Точно?» на 3,5 секунды, второй — удаляет
  $('pig-env-list').addEventListener('click', e => {
    const b = e.target.closest('.task-del');
    if (!b) return;
    const id = b.dataset.id;
    if (pigEnvConfirmId !== id) {
      pigEnvConfirmId = id;
      clearTimeout(pigEnvConfirmTimer);
      renderPiggy();
      pigEnvConfirmTimer = setTimeout(() => { pigEnvConfirmId = null; if (!$('page-piggy').classList.contains('hidden')) renderPiggy(); }, 3500);
      return;
    }
    pigEnvConfirmId = null;
    clearTimeout(pigEnvConfirmTimer);
    state.piggyEnvelopes = state.piggyEnvelopes.filter(x => x.id !== id);
    save(); renderPiggy();
  });
  // Удаление пополнения: тот же двухшаговый механизм
  $('pig-history').addEventListener('click', e => {
    const b = e.target.closest('.task-del');
    if (!b) return;
    const id = b.dataset.id;
    if (pigHistConfirmId !== id) {
      pigHistConfirmId = id;
      clearTimeout(pigHistConfirmTimer);
      renderPiggy();
      pigHistConfirmTimer = setTimeout(() => { pigHistConfirmId = null; if (!$('page-piggy').classList.contains('hidden')) renderPiggy(); }, 3500);
      return;
    }
    pigHistConfirmId = null;
    clearTimeout(pigHistConfirmTimer);
    state.piggyEntries = state.piggyEntries.filter(x => x.id !== id);
    save(); renderPiggy();
  });

  // ---------- Запуск ----------
  function renderAll() {
    renderTasks(); renderWorkout(); renderGoals(); renderCalendar();
    renderFin(); renderStations(); renderNotes(); renderShopping(); renderPiggy();
    updateBadge();
    updateDueBanner();
  }
  renderStations();
  renderAll();
  restorePage();
  initAuth();
})();
