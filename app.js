(() => {
  const cfg = window.MY_DAY_CONFIG || {};
  const client = window.supabase?.createClient(cfg.supabaseUrl, cfg.supabaseKey);
  const $ = id => document.getElementById(id);
  const today = () => new Date().toISOString().slice(0, 10);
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

  // ---------- Хранилище ----------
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
    render();
  }
  function showApp() {
    $('auth').classList.add('hidden'); $('app').classList.remove('hidden');
    $('today-label').textContent = new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  async function enter(u) { user = u; showApp(); await load(); }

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
  $('logout').onclick = async () => { await client.auth.signOut(); user = null; $('app').classList.add('hidden'); $('auth').classList.remove('hidden'); };

  // ---------- Навигация: иконки на главной ----------
  function openPage(name) {
    document.querySelectorAll('.page').forEach(p => p.classList.toggle('hidden', p.id !== 'page-' + name));
    $('back-home').classList.toggle('hidden', name === 'home');
    if (name === 'calendar') renderCalendar();
    if (name === 'weather') loadWeather();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('.nav-icon').forEach(b => b.onclick = () => openPage(b.dataset.page));
  $('back-home').onclick = () => openPage('home');

  // ---------- Задачи ----------
  $('task-form').onsubmit = async e => {
    e.preventDefault();
    const t = $('task-input').value.trim(); if (!t) return;
    (state.tasks[today()] ??= []).push({ text: t, done: false });
    $('task-input').value = ''; await save(); render();
  };
  function renderTasks() {
    const tasks = state.tasks[today()] || [];
    $('tasks').innerHTML = tasks.map((t, i) => `<label class="task ${t.done ? 'done' : ''}"><input type="checkbox" data-task="${i}" ${t.done ? 'checked' : ''}><span>${esc(t.text)}</span></label>`).join('') || '<p class="muted">Пока нет задач. Добавь первую выше.</p>';
    $('task-count').textContent = tasks.filter(t => t.done).length + ' из ' + tasks.length + ' выполнено';
    document.querySelectorAll('[data-task]').forEach(c => c.onchange = async () => { tasks[+c.dataset.task].done = c.checked; await save(); render(); });
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  // ---------- Тренировка: звук + подготовка 15 секунд ----------
  let audioCtx = null;
  function beep(times = 1) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      for (let i = 0; i < times; i++) {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        const t0 = audioCtx.currentTime + i * 0.28;
        o.type = 'sine'; o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
        o.connect(g).connect(audioCtx.destination);
        o.start(t0); o.stop(t0 + 0.25);
      }
    } catch (e) {}
  }
  const fmt = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  function updateWorkoutUI() {
    $('timer').textContent = fmt(Math.max(0, remaining));
    $('timer-sub').textContent = phase === 'prep' ? 'Подготовка: начнём через ' + Math.ceil(remaining) + ' с'
      : phase === 'exercise' ? 'Упражнение идёт' : 'Нажми «Начать»';
    $('exercise-name').textContent = phase === 'idle' ? 'Тренировка' : exercises[Math.min(exercise, exercises.length - 1)];
    const el = phase === 'prep' ? PREP - remaining : phase === 'exercise' ? PREP + (DURATION - remaining) : 0;
    $('progress-bar').style.width = Math.min(100, el / (PREP + DURATION) * 100) + '%';
  }
  function startExercise() { phase = 'exercise'; remaining = DURATION; updateWorkoutUI(); }
  function nextExercise() {
    if (exercise + 1 >= exercises.length) { finishWorkout(); return; }
    exercise++; phase = 'prep'; remaining = PREP; updateWorkoutUI();
  }
  function tick() {
    if (!running) return;
    remaining--;
    if (remaining <= 0) {
      if (phase === 'prep') { startExercise(); beep(2); }
      else if (phase === 'exercise') { beep(2); nextExercise(); }
    } else updateWorkoutUI();
  }
  function finishWorkout() {
    running = false; clearInterval(timer); timer = null;
    phase = 'idle'; exercise = 0; remaining = DURATION;
    beep(3);
    state.workouts.push({ date: today() });
    save().then(() => { render(); $('timer-sub').textContent = 'Тренировка завершена. Отличная работа! ᛟ'; });
    updateWorkoutUI();
  }
  $('start-btn').onclick = () => {
    if (running) return;
    if (phase === 'idle') { phase = 'prep'; remaining = PREP; }
    running = true; clearInterval(timer); timer = setInterval(tick, 1000); updateWorkoutUI();
  };
  $('pause-btn').onclick = () => { running = false; $('timer-sub').textContent = 'Пауза'; };
  $('skip-btn').onclick = () => { if (phase === 'prep') { startExercise(); beep(2); } };
  $('next-btn').onclick = () => {
    if (phase === 'idle') { $('start-btn').onclick(); return; }
    beep(1); nextExercise();
  };
  $('done-btn').onclick = () => finishWorkout();

  // ---------- Цели и календарь ----------
  function goalChecks(d) { return state.goalChecks?.[d] || []; }
  $('goal-form').onsubmit = async e => {
    e.preventDefault();
    const t = $('goal-input').value.trim(); if (!t) return;
    state.goals.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text: t });
    $('goal-input').value = ''; await save(); renderGoals();
  };
  function renderGoals() {
    const d = today(), checks = goalChecks(d);
    $('goals').innerHTML = state.goals.map(g => `<label class="task ${checks.includes(g.id) ? 'done' : ''}"><input type="checkbox" data-goal="${g.id}" ${checks.includes(g.id) ? 'checked' : ''}><span>${esc(g.text)}</span></label>`).join('') || '<p class="muted">Целей пока нет. Добавь первую выше.</p>';
    $('goal-count').textContent = checks.length + ' из ' + state.goals.length + ' выполнено';
    document.querySelectorAll('[data-goal]').forEach(c => c.onchange = async () => {
      const d2 = today(), arr = state.goalChecks[d2] ?? [];
      const id = c.dataset.goal, i = arr.indexOf(id);
      if (c.checked && i < 0) arr.push(id);
      if (!c.checked && i >= 0) arr.splice(i, 1);
      state.goalChecks[d2] = arr; $('goal-message').textContent = ''; await save(); renderGoals();
    });
  }
  $('mark-day-btn').onclick = async () => {
    const d = today();
    if (state.completedDays.includes(d)) { $('goal-message').textContent = 'Этот день уже отмечен.'; return; }
    if (state.goals.length && goalChecks(d).length < state.goals.length) { $('goal-message').textContent = 'Сначала закрой все цели на сегодня.'; return; }
    state.completedDays.push(d); await save(); renderGoals();
  };
  const monthNames = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  function renderCalendar() {
    $('month-label').textContent = monthNames[month.getMonth()] + ' ' + month.getFullYear();
    const start = (new Date(month.getFullYear(), month.getMonth(), 1).getDay() + 6) % 7;
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    let html = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(w => `<div class="weekday">${w}</div>`).join('');
    for (let i = 0; i < start; i++) html += '<div></div>';
    for (let d = 1; d <= days; d++) {
      const ds = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      html += `<div class="day ${state.completedDays.includes(ds) ? 'goal-done' : ''}" data-day="${ds}">${d}</div>`;
    }
    $('calendar').innerHTML = html;
    document.querySelectorAll('[data-day]').forEach(el => el.onclick = async () => {
      const ds = el.dataset.day, i = state.completedDays.indexOf(ds);
      if (i >= 0) state.completedDays.splice(i, 1); else state.completedDays.push(ds);
      await save(); renderCalendar();
    });
  }
  $('prev-month').onclick = () => { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); renderCalendar(); };
  $('next-month').onclick = () => { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); renderCalendar(); };

  // ---------- Финансы ----------
  function totals() {
    const inc = state.transactions.filter(t => t.kind === 'income').reduce((a, t) => a + t.amount, 0);
    const out = state.transactions.filter(t => t.kind === 'expense').reduce((a, t) => a + t.amount, 0);
    return { inc, out, balance: inc - out };
  }
  function renderFinance() {
    const t = totals();
    $('income-total').textContent = money(t.inc);
    $('expense-total').textContent = money(t.out);
    $('balance-total').textContent = money(t.balance);
    $('home-balance').textContent = money(t.balance);
    $('transactions').innerHTML = state.transactions.slice().reverse().map(x => `<div class="transaction"><div><strong>${esc(x.category)}</strong><div class="muted">${esc(x.note || '')} · ${x.date}</div></div><strong class="${x.kind}">${x.kind === 'income' ? '+' : '−'}${money(x.amount)}</strong></div>`).join('') || '<p class="muted">Операций пока нет.</p>';
  }
  $('finance-form').onsubmit = async e => {
    e.preventDefault();
    const amount = Number($('amount').value); if (!(amount > 0)) return;
    state.transactions.push({ kind: document.querySelector('[name=kind]:checked').value, amount, category: $('category').value.trim(), note: $('note').value.trim(), date: today() });
    e.target.reset(); await save(); render();
  };

  // ---------- Радио ----------
  let radio = null, stationIdx = 0;
  function renderStations() {
    $('stations').innerHTML = stations.map((s, i) => `<label class="task radio-label"><input type="radio" name="station" value="${i}" ${i === stationIdx ? 'checked' : ''}><span>${esc(s.name)}</span></label>`).join('');
    document.querySelectorAll('[name=station]').forEach(r => r.onchange = () => {
      stationIdx = +r.value;
      if (radio && !radio.paused) { radio.src = stations[stationIdx].url; radio.play(); }
    });
  }
  $('radio-play').onclick = () => {
    radio = radio || new Audio();
    if (radio.src !== stations[stationIdx].url) radio.src = stations[stationIdx].url;
    radio.play();
  };
  $('radio-pause').onclick = () => radio?.pause();

  // ---------- Заметки ----------
  let notesTimer = null;
  $('notes-area').addEventListener('input', () => {
    state.notes = $('notes-area').value;
    clearTimeout(notesTimer); notesTimer = setTimeout(save, 800);
  });

  // ---------- Погода ----------
  let weatherLoaded = false;
  const WMO = { 0:'Ясно',1:'Преимущественно ясно',2:'Переменная облачность',3:'Пасмурно',45:'Туман',48:'Изморозь',51:'Слабая морось',53:'Морось',55:'Сильная морось',61:'Небольшой дождь',63:'Дождь',65:'Сильный дождь',66:'Ледяной дождь',67:'Сильный ледяной дождь',71:'Небольшой снег',73:'Снег',75:'Сильный снег',77:'Снежные зёрна',80:'Ливень',81:'Сильный ливень',82:'Очень сильный ливень',85:'Снегопад',86:'Сильный снегопад',95:'Гроза',96:'Гроза с градом',99:'Сильная гроза с градом' };
  async function fetchWeather(lat, lon) {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,wind_speed_10m,weather_code`);
    const j = await r.json();
    const c = j.current;
    $('weather-box').innerHTML = `<div class="weather-now"><div class="w-temp">${Math.round(c.temperature_2m)}°C</div><div>${WMO[c.weather_code] || 'Погода'}</div><div class="muted">Ветер: ${Math.round(c.wind_speed_10m)} м/с</div></div>`;
    weatherLoaded = true;
  }
  function loadWeather() {
    $('weather-box').innerHTML = '<p class="muted">Загружаю...</p>';
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        p => fetchWeather(p.coords.latitude, p.coords.longitude).catch(() => { $('weather-box').innerHTML = '<p class="muted">Не удалось загрузить погоду. Попробуй ещё раз.</p>'; }),
        () => fetchWeather(55.03, 82.92).catch(() => { $('weather-box').innerHTML = '<p class="muted">Не удалось загрузить погоду. Попробуй ещё раз.</p>'; }),
        { timeout: 8000 }
      );
    } else fetchWeather(55.03, 82.92).catch(() => { $('weather-box').innerHTML = '<p class="muted">Не удалось загрузить погоду. Попробуй ещё раз.</p>'; });
  }
  $('weather-refresh').onclick = loadWeather;

  // ---------- Резервная копия ----------
  $('export-btn').onclick = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'my-day-backup-' + today() + '.json';
    a.click(); URL.revokeObjectURL(a.href);
  };
  $('import-input').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      state = { ...blank(), ...data };
      await save(); $('notes-area').value = state.notes || ''; render();
    } catch { console.error('Не удалось прочитать файл копии'); }
    e.target.value = '';
  };

  // ---------- Общий рендер и старт ----------
  function render() {
    renderTasks(); renderGoals(); renderFinance(); renderStations(); renderCalendar();
    $('home-workouts').textContent = state.workouts.length;
    updateWorkoutUI();
  }
  $('exercise-list').innerHTML = exercises.map(x => `<li>${x}</li>`).join('');
  renderStations(); renderCalendar(); updateWorkoutUI();
})();
