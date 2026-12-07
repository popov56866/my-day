(() => {
  const cfg = window.MY_DAY_CONFIG || {};
  const client = window.supabase?.createClient(cfg.supabaseUrl, cfg.supabaseKey);
  const $ = id => document.getElementById(id);
  const today = () => new Date().toISOString().slice(0, 10);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const blank = () => ({ tasks: {}, workouts: [], transactions: [], notes: '', goals: [], goalChecks: {}, completedDays: [] });
  const PREP = 15, DURATION = 30;
  let state = blank(), user = null, register = false, month = new Date();
  let timer = null, remaining = DURATION, exercise = 0, phase = 'idle', running = false;
  const exercises = ['Ходьба на месте','Круги плечами','Наклоны головы','Подъёмы коленей','Повороты корпуса','Наклоны в стороны','Приседания неглубокие','Подъёмы на носки','Махи руками','Шаги в стороны','Лёгкая растяжка','Спокойное дыхание'];
  const stations = [
    { name: 'Record', url: 'https://radiorecord.hostingradio.ru/rr_main96.aacp' },
    { name: 'Chill-Out', url: 'https://radiorecord.hostingradio.ru/chil96.aacp' },
    { name: 'Rock', url: 'https://radiorecord.hostingradio.ru/rock96.aacp' },
    { name: 'Deep', url: 'https://radiorecord.hostingradio.ru/deep96.aacp' },
    { name: 'Pirate Station', url: 'https://radiorecord.hostingradio.ru/pirate96.aacp' }
  ];
  const money = n => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n) + ' ₽';

  // ---------- Данные ----------
  async function save() {
    if (!user) return;
    const { error } = await client.from('my_day_data').upsert({ user_id: user.id, data: state, updated_at: new Date().toISOString() });
    if (error) console.error(error);
  }
  async function load() {
    const { data, error } = await client.from('my_day_data').select('data').eq('user_id', user.id).maybeSingle();
    if (error) { console.error(error); return; }
    state = { ...blank(), ...(data?.data || {}) };
    $('notes-area').value = state.notes || '';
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
    await load();
  }
  function resetToAuth() {
    user = null;
    state = blank();
    stopTimer(); phase = 'idle'; running = false; remaining = DURATION; exercise = 0;
    $('app').classList.add('hidden');
    $('auth').classList.remove('hidden');
  }

  // ---------- Вход и сессия ----------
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
  $('logout').onclick = async () => {
    await client?.auth.signOut();
    resetToAuth();
  };
  // Восстановление сессии после перезагрузки страницы
  if (client) {
    client.auth.getSession().then(({ data: { session } }) => { if (session) enter(session.user); });
    client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') resetToAuth();
    });
  }

  // ---------- Навигация ----------
  const PAGES = ['home', 'tasks', 'workout', 'calendar', 'finance', 'radio', 'notes', 'weather', 'backup'];
  function openPage(p) {
    PAGES.forEach(x => $('page-' + x).classList.toggle('hidden', x !== p));
    $('back-home').classList.toggle('hidden', p === 'home');
    window.scrollTo(0, 0);
    if (p === 'calendar') renderCalendar();
    if (p === 'workout') renderWorkout();
  }
  document.querySelectorAll('.tile').forEach(b => b.onclick = () => openPage(b.dataset.page));
  $('back-home').onclick = () => openPage('home');

  // ---------- Задачи ----------
  $('task-form').onsubmit = async e => {
    e.preventDefault();
    const t = $('task-input').value.trim();
    if (!t) return;
    (state.tasks[today()] ??= []).push({ text: t, done: false });
    $('task-input').value = '';
    await save(); renderTasks();
  };
  function renderTasks() {
    const tasks = state.tasks[today()] || [];
    $('tasks').innerHTML = tasks.map((t, i) =>
      `<label class="task ${t.done ? 'done' : ''}"><input type="checkbox" data-task="${i}" ${t.done ? 'checked' : ''}><span>${esc(t.text)}</span></label>`).join('')
      || '<p class="muted">Пока нет задач. Добавь первую выше.</p>';
    const done = tasks.filter(t => t.done).length;
    $('task-count').textContent = `${done} из ${tasks.length} выполнено`;
  }
  $('tasks').addEventListener('change', async e => {
    const i = e.target.dataset.task;
    if (i === undefined) return;
    state.tasks[today()][+i].done = e.target.checked;
    await save(); renderTasks();
  });

  // ---------- Тренировка ----------
  const fmt = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  function beep(count) {
    try {
      beep.ctx = beep.ctx || new (window.AudioContext || window.webkitAudioContext)();
      const ctx = beep.ctx;
      for (let i = 0; i < count; i++) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        const t = ctx.currentTime + i * 0.3;
        o.frequency.value = 880; o.type = 'sine';
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
        o.connect(g); g.connect(ctx.destination);
        o.start(t); o.stop(t + 0.25);
      }
    } catch (e) {}
  }
  function renderWorkout() {
    $('ex-title').textContent = phase === 'idle' ? 'Готовы?' : exercises[exercise];
    $('timer').textContent = fmt(remaining);
    $('ex-status').textContent = phase === 'prep' ? 'Подготовка — скоро начнём' : phase === 'run' ? 'Выполняй упражнение!' : 'Нажми «Начать»';
    $('w-start').textContent = phase === 'prep' ? 'Начать сейчас' : 'Начать';
    $('w-pause').textContent = running ? 'Пауза' : 'Продолжить';
    $('workout-count').textContent = 'Тренировок завершено: ' + state.workouts.length;
    $('ex-list').innerHTML = exercises.map((e, i) => `<li class="${i < exercise ? 'done-ex' : ''}">${esc(e)}</li>`).join('');
  }
  function tick() {
    remaining--;
    if (remaining <= 0) {
      if (phase === 'prep') { phase = 'run'; remaining = DURATION; beep(1); }
      else if (phase === 'run') {
        beep(2);
        if (exercise < exercises.length - 1) { exercise++; phase = 'prep'; remaining = PREP; }
        else { phase = 'idle'; running = false; remaining = DURATION; exercise = 0; beep(3); stopTimer(); }
      } else { stopTimer(); return; }
    }
    renderWorkout();
  }
  function startTimer() { stopTimer(); timer = setInterval(tick, 1000); running = true; }
  function stopTimer() { if (timer) clearInterval(timer); timer = null; }
  $('w-start').onclick = () => {
    if (phase === 'idle') { exercise = 0; phase = 'prep'; remaining = PREP; }
    else if (phase === 'prep') { phase = 'run'; remaining = DURATION; beep(1); }
    else return;
    startTimer(); renderWorkout();
  };
  $('w-pause').onclick = () => {
    if (phase === 'idle') return;
    if (running) { stopTimer(); running = false; } else { startTimer(); }
    renderWorkout();
  };
  $('w-next').onclick = () => {
    if (phase === 'idle') return;
    if (exercise < exercises.length - 1) { exercise++; phase = 'prep'; remaining = PREP; }
    else { phase = 'idle'; running = false; remaining = DURATION; exercise = 0; stopTimer(); beep(3); }
    renderWorkout();
  };
  $('w-done').onclick = async () => {
    if (!state.workouts.includes(today())) { state.workouts.push(today()); await save(); }
    renderWorkout();
  };

  // ---------- Цели и календарь ----------
  $('goal-form').onsubmit = async e => {
    e.preventDefault();
    const g = $('goal-input').value.trim();
    if (!g) return;
    state.goals.push(g);
    $('goal-input').value = '';
    await save(); renderGoals();
  };
  function renderGoals() {
    const checks = state.goalChecks[today()] || [];
    $('goal-list').innerHTML = state.goals.map((g, i) =>
      `<label class="task ${checks[i] ? 'done' : ''}"><input type="checkbox" data-goal="${i}" ${checks[i] ? 'checked' : ''}><span>${esc(g)}</span></label>`).join('')
      || '<p class="muted">Целей пока нет. Добавь первую выше.</p>';
    const done = state.goals.filter((_, i) => checks[i]).length;
    $('goal-count').textContent = `${done} из ${state.goals.length} выполнено`;
    $('mark-day').disabled = state.goals.length === 0 || done < state.goals.length;
    $('goal-message').textContent = '';
  }
  $('goal-list').addEventListener('change', async e => {
    const i = e.target.dataset.goal;
    if (i === undefined) return;
    (state.goalChecks[today()] ??= [])[+i] = e.target.checked;
    await save(); renderGoals();
  });
  $('mark-day').onclick = async () => {
    const t = today();
    const checks = state.goalChecks[t] || [];
    const done = state.goals.filter((_, i) => checks[i]).length;
    if (state.goals.length && done < state.goals.length) {
      $('goal-message').textContent = 'Сначала закрой все цели за день.';
      return;
    }
    if (!state.completedDays.includes(t)) state.completedDays.push(t);
    await save(); renderGoals(); renderCalendar();
  };
  const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  function renderCalendar() {
    const y = month.getFullYear(), m = month.getMonth();
    $('cal-title').textContent = MONTHS[m] + ' ' + y;
    const offset = (new Date(y, m, 1).getDay() + 6) % 7;
    const days = new Date(y, m + 1, 0).getDate();
    let html = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d => `<div class="cal-head">${d}</div>`).join('');
    for (let i = 0; i < offset; i++) html += '<div></div>';
    for (let d = 1; d <= days; d++) {
      const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      html += `<button class="cal-day ${state.completedDays.includes(iso) ? 'goal-done' : ''} ${iso === today() ? 'cal-today' : ''}" data-date="${iso}" type="button">${d}</button>`;
    }
    $('calendar').innerHTML = html;
  }
  $('calendar').addEventListener('click', async e => {
    const btn = e.target.closest('.cal-day');
    if (!btn) return;
    const iso = btn.dataset.date;
    if (state.completedDays.includes(iso)) state.completedDays = state.completedDays.filter(d => d !== iso);
    else state.completedDays.push(iso);
    await save(); renderCalendar(); renderGoals();
  });
  $('cal-prev').onclick = () => { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); renderCalendar(); };
  $('cal-next').onclick = () => { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); renderCalendar(); };

  // ---------- Финансы ----------
  let finType = 'income';
  document.querySelectorAll('.seg-btn').forEach(b => b.onclick = () => {
    finType = b.dataset.type;
    document.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('active', x === b));
  });
  $('finance-form').onsubmit = async e => {
    e.preventDefault();
    const amount = parseFloat($('fin-amount').value);
    if (!amount || amount <= 0) return;
    state.transactions.push({ date: today(), type: finType, amount, desc: $('fin-desc').value.trim() });
    $('fin-amount').value = ''; $('fin-desc').value = '';
    await save(); renderFinance();
  };
  function renderFinance() {
    const income = state.transactions.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const expense = state.transactions.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
    $('sum-income').textContent = money(income);
    $('sum-expense').textContent = money(expense);
    $('sum-balance').textContent = money(income - expense);
    $('fin-list').innerHTML = [...state.transactions].reverse().map(t =>
      `<div class="task fin-row ${t.type === 'income' ? 'fin-in' : 'fin-out'}"><span>${esc(t.desc || (t.type === 'income' ? 'Доход' : 'Расход'))}</span><strong>${t.type === 'income' ? '+' : '\u2212'}${money(t.amount)}</strong></div>`).join('')
      || '<p class="muted">Операций пока нет.</p>';
  }

  // ---------- Радио ----------
  const audio = new Audio();
  $('radio-station').innerHTML = stations.map((s, i) => `<option value="${i}">${s.name}</option>`).join('');
  $('radio-play').onclick = () => { audio.src = stations[$('radio-station').value].url; audio.play(); };
  $('radio-pause').onclick = () => audio.pause();

  // ---------- Заметки ----------
  let notesTimer = null;
  $('notes-area').addEventListener('input', () => {
    state.notes = $('notes-area').value;
    clearTimeout(notesTimer);
    notesTimer = setTimeout(save, 800);
  });

  // ---------- Погода ----------
  async function fetchWeather(lat, lon, label) {
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto`);
      const d = await r.json();
      const c = d.current;
      const names = {0:'Ясно',1:'Преимущественно ясно',2:'Переменная облачность',3:'Пасмурно',45:'Туман',48:'Изморозь',51:'Морось',53:'Морось',55:'Морось',61:'Небольшой дождь',63:'Дождь',65:'Сильный дождь',71:'Небольшой снег',73:'Снег',75:'Сильный снег',77:'Снежные зёрна',80:'Ливень',81:'Ливень',82:'Сильный ливень',85:'Снегопад',86:'Снегопад',95:'Гроза',96:'Гроза с градом',99:'Гроза с градом'};
      $('weather-text').textContent = `${label}: ${Math.round(c.temperature_2m)}°C, ${names[c.weather_code] || 'погода уточняется'}, ощущается как ${Math.round(c.apparent_temperature)}°C, ветер ${Math.round(c.wind_speed_10m)} км/ч`;
    } catch (e) {
      $('weather-text').textContent = 'Не удалось получить погоду. Проверь соединение.';
    }
  }
  $('weather-refresh').onclick = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        p => fetchWeather(p.coords.latitude, p.coords.longitude, 'Погода'),
        () => fetchWeather(55.03, 82.92, 'Погода в Новосибирске'),
        { timeout: 7000 }
      );
    } else fetchWeather(55.03, 82.92, 'Погода в Новосибирске');
  };

  // ---------- Резервная копия ----------
  $('export-btn').onclick = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'my-day-backup.json';
    a.click();
    URL.revokeObjectURL(a.href);
    $('backup-message').textContent = 'Копия сохранена в файл.';
  };
  $('import-file').onchange = async () => {
    const f = $('import-file').files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new Error('bad');
      state = { ...blank(), ...data };
      $('notes-area').value = state.notes || '';
      await save();
      renderAll();
      $('backup-message').textContent = 'Данные восстановлены.';
    } catch (e) {
      $('backup-message').textContent = 'Не удалось прочитать файл копии.';
    }
    $('import-file').value = '';
  };

  function renderAll() { renderTasks(); renderGoals(); renderCalendar(); renderFinance(); renderWorkout(); }
})();
