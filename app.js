(() => {
  const cfg = window.MY_DAY_CONFIG || {};
  const client = window.supabase ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey) : null;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const today = () => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
  };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);
  const money = n => new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(n) + ' \u20bd';
  const blank = () => ({ tasks:{}, workouts:[], transactions:[], notes:'', notesList:[], goals:[], goalChecks:{}, completedDays:[] });

  const PREP = 15, DURATION = 30;
  let state = blank(), user = null, register = false, month = new Date();
  let timer = null, remaining = DURATION, exercise = 0, phase = 'idle', running = false;
  let audioCtx = null, weatherCache = null, activeNote = null, noteSaveTimer = null;

  const exercises = ['Ходьба на месте','Круги плечами','Наклоны головы','Подъёмы коленей','Повороты корпуса','Наклоны в стороны','Приседания неглубокие','Подъёмы на носки','Махи руками','Шаги в стороны','Лёгкая растяжка','Спокойное дыхание'];
  const stations = [
    { name: 'Record', url: 'https://radiorecord.hostingradio.ru/rr_main96.aacp' },
    { name: 'Chill-Out', url: 'https://radiorecord.hostingradio.ru/chil96.aacp' },
    { name: 'Rock', url: 'https://radiorecord.hostingradio.ru/rock96.aacp' },
    { name: 'Deep', url: 'https://radiorecord.hostingradio.ru/deep96.aacp' },
    { name: 'Pirate Station', url: 'https://radiorecord.hostingradio.ru/pirate96.aacp' }
  ];
  const WCODES = {0:'Ясно',1:'Преимущественно ясно',2:'Переменная облачность',3:'Пасмурно',45:'Туман',48:'Изморозь',51:'Морось',53:'Морось',55:'Морось',56:'Ледяная морось',57:'Ледяная морось',61:'Небольшой дождь',63:'Дождь',65:'Сильный дождь',66:'Ледяной дождь',67:'Ледяной дождь',71:'Небольшой снег',73:'Снег',75:'Сильный снег',77:'Снежные зёрна',80:'Ливень',81:'Ливень',82:'Сильный ливень',85:'Снегопад',86:'Снегопад',95:'Гроза',96:'Гроза с градом',99:'Гроза с градом'};

  // ---------- Хранилище ----------
  async function save() {
    if (!user || !client) return;
    const { error } = await client.from('my_day_data').upsert({ user_id: user.id, data: state, updated_at: new Date().toISOString() });
    if (error) console.error(error);
  }
  async function load() {
    if (!client) { renderAll(); return; }
    const { data, error } = await client.from('my_day_data').select('data').eq('user_id', user.id).maybeSingle();
    if (error) { console.error(error); }
    state = { ...blank(), ...(data?.data || {}) };
    // Перенос старых одиночных заметок в новый формат списка
    if (state.notes && !state.notesList.length) {
      state.notesList = [{ id: uid(), text: state.notes, updated: Date.now() }];
    }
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
    openPage(pageFromHash());
  }
  function resetToAuth() {
    user = null;
    state = blank();
    stopTimer(); phase = 'idle'; running = false; remaining = DURATION; exercise = 0;
    weatherCache = null; activeNote = null;
    $('app').classList.add('hidden');
    $('auth').classList.remove('hidden');
    location.hash = '';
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
  $('logout').onclick = async () => { if (client) await client.auth.signOut(); resetToAuth(); };

  function initSession() {
    if (!client) return;
    client.auth.getSession().then(({ data }) => { if (data?.session) enter(data.session.user); });
    client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') resetToAuth();
      else if (session && !user) enter(session.user);
    });
  }

  // ---------- Навигация: иконки на главной + запоминание вкладки ----------
  const PAGE_NAMES = ['home','tasks','workout','calendar','finance','radio','notes','weather','backup'];
  function pageFromHash() {
    const h = (location.hash || '').replace('#','');
    if (PAGE_NAMES.includes(h)) return h;
    const saved = localStorage.getItem('myday_page');
    return PAGE_NAMES.includes(saved) ? saved : 'home';
  }
  function openPage(name, push = true) {
    document.querySelectorAll('.page').forEach(p => p.classList.toggle('hidden', p.id !== 'page-' + name));
    $('back-home').classList.toggle('hidden', name === 'home');
    if (push) { localStorage.setItem('myday_page', name); history.replaceState(null, '', name === 'home' ? location.pathname : '#' + name); }
    if (name === 'calendar') renderCalendar();
    if (name === 'weather') loadWeather(false);
    if (name === 'notes') renderNotes();
  }
  document.querySelectorAll('.tile').forEach(t => t.onclick = () => openPage(t.dataset.page));
  $('back-home').onclick = () => openPage('home');
  window.addEventListener('hashchange', () => { if (user) openPage(pageFromHash(), false); });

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
    $('tasks').innerHTML = tasks.length
      ? tasks.map((t, i) => '<label class="task"><input type="checkbox" data-i="' + i + '"' + (t.done ? ' checked' : '') + '><span>' + esc(t.text) + '</span><button type="button" class="mini danger" data-del="' + i + '">\u2715</button></label>').join('')
      : '<div class="muted">Задач нет. Добавь первую!</div>';
    $('tasks-count').textContent = tasks.filter(t => t.done).length + ' из ' + tasks.length + ' выполнено';
    $('tasks').querySelectorAll('input[type=checkbox]').forEach(c => c.onchange = async () => {
      const list = state.tasks[today()] || [];
      if (list[c.dataset.i]) { list[c.dataset.i].done = c.checked; await save(); renderTasks(); }
    });
    $('tasks').querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      const list = state.tasks[today()] || [];
      list.splice(Number(b.dataset.del), 1);
      await save(); renderTasks();
    });
  }

  // ---------- Тренировка ----------
  $('exercise-list').innerHTML = exercises.map(x => '<li>' + esc(x) + '</li>').join('');

  function beep(n) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      let t = audioCtx.currentTime + 0.05;
      for (let i = 0; i < n; i++) {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.connect(g); g.connect(audioCtx.destination);
        o.type = 'sine'; o.frequency.value = 880;
        g.gain.setValueAtTime(0.001, t);
        g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        o.start(t); o.stop(t + 0.3);
        t += 0.4;
      }
    } catch (e) {}
  }
  function updateTimerUI() {
    const m = String(Math.floor(remaining / 60)).padStart(2, '0'), s = String(remaining % 60).padStart(2, '0');
    $('timer').textContent = m + ':' + s;
    if (phase === 'prep') {
      $('exercise-name').textContent = 'Подготовка: ' + exercises[exercise];
      $('timer-sub').textContent = 'Следующее упражнение начнётся автоматически';
    } else if (phase === 'run') {
      $('exercise-name').textContent = exercises[exercise];
      $('timer-sub').textContent = 'Выполняй упражнение';
    }
    const total = phase === 'prep' ? PREP : DURATION;
    $('progress-bar').style.width = (100 * (1 - remaining / total)) + '%';
  }
  function startLoop() {
    clearInterval(timer);
    timer = setInterval(() => {
      remaining--;
      if (running) updateTimerUI();
      if (remaining <= 0) {
        clearInterval(timer); timer = null;
        if (phase === 'prep') startRun();
        else nextExercise(true);
      }
    }, 1000);
    running = true;
    $('w-pause').textContent = 'Пауза';
  }
  function startPrep() { phase = 'prep'; remaining = PREP; updateTimerUI(); startLoop(); }
  function startRun() { phase = 'run'; remaining = DURATION; updateTimerUI(); startLoop(); }
  function nextExercise(withBeep) {
    if (withBeep) beep(2);
    exercise++;
    if (exercise >= exercises.length) finishWorkout();
    else startPrep();
  }
  async function finishWorkout() {
    beep(3);
    clearInterval(timer); timer = null; phase = 'idle'; running = false;
    remaining = DURATION; exercise = 0;
    if (!state.workouts.includes(today())) { state.workouts.push(today()); await save(); }
    $('exercise-name').textContent = 'Нажми «Начать»';
    $('timer').textContent = '00:30';
    $('timer-sub').textContent = 'Готовы?';
    $('progress-bar').style.width = '0%';
    $('w-pause').textContent = 'Пауза';
    msg('Тренировка выполнена! Календарь она не отмечает — дни отмечаются через цели.', 'workout-msg');
  }
  function stopTimer() { clearInterval(timer); timer = null; }
  function msg(text, id) {
    const el = $(id); if (!el) return;
    el.textContent = text;
    setTimeout(() => { if (el.textContent === text) el.textContent = ''; }, 5000);
  }

  $('w-start').onclick = () => {
    if (phase === 'idle') { exercise = 0; startPrep(); return; }
    if (!running) startLoop();
  };
  $('w-pause').onclick = () => {
    if (phase === 'idle') return;
    if (running) { clearInterval(timer); timer = null; running = false; $('w-pause').textContent = 'Продолжить'; }
    else startLoop();
  };
  $('w-skip').onclick = () => { if (phase === 'prep') startRun(); };
  $('w-next').onclick = () => { if (phase !== 'idle') nextExercise(false); };
  $('w-done').onclick = async () => {
    stopTimer(); phase = 'idle'; running = false; remaining = DURATION; exercise = 0;
    $('exercise-name').textContent = 'Нажми «Начать»';
    $('timer').textContent = '00:30';
    $('timer-sub').textContent = 'Готовы?';
    $('progress-bar').style.width = '0%';
    $('w-pause').textContent = 'Пауза';
    if (!state.workouts.includes(today())) { state.workouts.push(today()); await save(); }
    msg('Тренировка отмечена выполненной. Календарь она не отмечает — дни отмечаются через цели.', 'workout-msg');
  };

  // ---------- Цели и календарь ----------
  $('goal-form').onsubmit = async e => {
    e.preventDefault();
    const t = $('goal-input').value.trim();
    if (!t) return;
    state.goals.push({ id: uid(), text: t });
    $('goal-input').value = '';
    await save(); renderGoals(); renderCalendar();
  };
  function renderGoals() {
    const checks = state.goalChecks[today()] || [];
    $('goals').innerHTML = state.goals.length
      ? state.goals.map(g =>
          '<label class="goal"><input type="checkbox" data-id="' + g.id + '"' + (checks.includes(g.id) ? ' checked' : '') + '><span>' + esc(g.text) + '</span><button type="button" class="mini danger" data-del="' + g.id + '" title="Удалить цель">\u2715</button></label>'
        ).join('')
      : '<div class="muted">Целей пока нет. Добавь первую — они появятся здесь каждый день.</div>';
    const done = state.goals.filter(g => checks.includes(g.id)).length;
    $('goals-status').textContent = done + ' из ' + state.goals.length + ' выполнено';
    $('goals').querySelectorAll('input[type=checkbox]').forEach(c => c.onchange = async () => {
      const list = state.goalChecks[today()] ??= [];
      const id = c.dataset.id, i = list.indexOf(id);
      if (c.checked && i < 0) list.push(id);
      if (!c.checked && i >= 0) list.splice(i, 1);
      await save(); renderGoals();
    });
    $('goals').querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      state.goals = state.goals.filter(g => g.id !== b.dataset.del);
      for (const d of Object.keys(state.goalChecks)) state.goalChecks[d] = state.goalChecks[d].filter(id => id !== b.dataset.del);
      await save(); renderGoals(); renderCalendar();
    });
  }
  $('mark-day').onclick = async () => {
    if (!state.goals.length) { msg('Сначала добавь хотя бы одну цель.', 'calendar-message'); return; }
    const checks = state.goalChecks[today()] || [];
    const notDone = state.goals.filter(g => !checks.includes(g.id)).length;
    if (notDone) { msg('Сначала закрой все цели — осталось ' + notDone + '.', 'calendar-message'); return; }
    if (!state.completedDays.includes(today())) {
      state.completedDays.push(today());
      await save(); renderCalendar();
      msg('День отмечен выполненным!', 'calendar-message');
    } else msg('Этот день уже отмечен.', 'calendar-message');
  };
  async function toggleDay(d) {
    const i = state.completedDays.indexOf(d);
    if (i >= 0) state.completedDays.splice(i, 1);
    else state.completedDays.push(d);
    await save(); renderCalendar();
  }
  function renderCalendar() {
    $('cal-title').textContent = month.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
    const y = month.getFullYear(), m = month.getMonth();
    const first = new Date(y, m, 1);
    const offset = (first.getDay() + 6) % 7;
    const days = new Date(y, m + 1, 0).getDate();
    let html = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d => '<div class="cal-head">' + d + '</div>').join('');
    for (let i = 0; i < offset; i++) html += '<div></div>';
    for (let d = 1; d <= days; d++) {
      const iso = y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      const done = state.completedDays.includes(iso);
      html += '<button class="cal-day' + (done ? ' goal-done' : '') + '" data-date="' + iso + '">' + d + '</button>';
    }
    $('calendar').innerHTML = html;
    $('calendar').querySelectorAll('.cal-day').forEach(b => b.onclick = () => toggleDay(b.dataset.date));
  }
  $('cal-prev').onclick = () => { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); renderCalendar(); };
  $('cal-next').onclick = () => { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); renderCalendar(); };

  // ---------- Финансы ----------
  $('finance-form').onsubmit = async e => {
    e.preventDefault();
    const amount = parseFloat($('f-amount').value);
    if (!amount || amount <= 0) return;
    state.transactions.push({ type: $('f-type').value, amount, desc: $('f-desc').value.trim(), date: today() });
    $('f-amount').value = ''; $('f-desc').value = '';
    await save(); renderFinance();
  };
  function renderFinance() {
    const income = state.transactions.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const expense = state.transactions.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
    $('f-income').textContent = money(income);
    $('f-expense').textContent = money(expense);
    $('f-balance').textContent = money(income - expense);
    $('f-history').innerHTML = state.transactions.length
      ? state.transactions.slice().reverse().map(t =>
          '<div class="tx"><span class="' + (t.type === 'income' ? 'accent' : 'danger-text') + '">' + (t.type === 'income' ? '+' : '\u2212') + money(t.amount) + '</span><span class="muted">' + esc(t.desc || '') + '</span><span class="muted">' + t.date.slice(8,10) + '.' + t.date.slice(5,7) + '</span></div>'
        ).join('')
      : '<div class="muted">Операций пока нет.</div>';
  }

  // ---------- Радио ----------
  $('radio-station').innerHTML = stations.map(s => '<option>' + s.name + '</option>').join('');
  let radioAudio = null;
  $('radio-play').onclick = () => {
    const s = stations[$('radio-station').selectedIndex];
    if (radioAudio && radioAudio.src === s.url) { radioAudio.play().catch(() => {}); return; }
    if (radioAudio) radioAudio.pause();
    radioAudio = new Audio(s.url);
    radioAudio.play().catch(() => {});
  };
  $('radio-pause').onclick = () => { if (radioAudio) radioAudio.pause(); };

  // ---------- Заметки ----------
  $('note-new').onclick = () => {
    const n = { id: uid(), text: '', updated: Date.now() };
    state.notesList.unshift(n);
    save(); openNote(n.id);
  };
  function renderNotes() {
    if (activeNote) return;
    const list = $('notes-list');
    list.innerHTML = state.notesList.length
      ? state.notesList.map(n =>
          '<button type="button" class="note-card" data-id="' + n.id + '"><span class="note-text">' + (esc(n.text.trim().slice(0, 140)) || 'Пустая заметка') + '</span><span class="note-date muted">' + new Date(n.updated).toLocaleDateString('ru-RU') + '</span></button>'
        ).join('')
      : '<div class="muted">Заметок пока нет. Нажми «+ Новая».</div>';
    list.querySelectorAll('.note-card').forEach(b => b.onclick = () => openNote(b.dataset.id));
  }
  function openNote(id) {
    activeNote = id;
    $('notes-list-panel').classList.add('hidden');
    $('note-editor-panel').classList.remove('hidden');
    const n = state.notesList.find(x => x.id === id);
    $('note-editor').value = n ? n.text : '';
    $('note-saved').textContent = '';
  }
  function closeNote() {
    activeNote = null;
    $('note-editor-panel').classList.add('hidden');
    $('notes-list-panel').classList.remove('hidden');
    renderNotes();
  }
  $('note-back').onclick = closeNote;
  $('note-delete').onclick = async () => {
    if (!activeNote) return;
    state.notesList = state.notesList.filter(n => n.id !== activeNote);
    await save();
    closeNote();
  };
  $('note-editor').addEventListener('input', () => {
    if (!activeNote) return;
    const n = state.notesList.find(x => x.id === activeNote);
    if (!n) return;
    n.text = $('note-editor').value;
    n.updated = Date.now();
    clearTimeout(noteSaveTimer);
    $('note-saved').textContent = 'Сохраняю…';
    noteSaveTimer = setTimeout(async () => { await save(); $('note-saved').textContent = 'Сохранено'; }, 500);
  });

  // ---------- Погода ----------
  async function loadWeather(force) {
    const box = $('weather-box');
    if (weatherCache && !force) { renderWeather(weatherCache); return; }
    box.innerHTML = '<div class="muted">Загружаю погоду…</div>';
    const pos = await new Promise(res => {
      if (!navigator.geolocation) { res(null); return; }
      navigator.geolocation.getCurrentPosition(p => res({ lat: p.coords.latitude, lon: p.coords.longitude }), () => res(null), { timeout: 6000 });
    });
    const loc = pos || { lat: 55.0084, lon: 82.9357 };
    try {
      const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=' + loc.lat + '&longitude=' + loc.lon + '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto');
      const d = await r.json();
      weatherCache = { ...d.current, place: pos ? '' : 'Новосибирск' };
      renderWeather(weatherCache);
    } catch (e) {
      box.innerHTML = '<div class="muted">Не удалось загрузить погоду. Проверь соединение и нажми «Обновить».</div>';
    }
  }
  function renderWeather(w) {
    $('weather-box').innerHTML =
      '<div class="w-main"><div class="w-temp">' + Math.round(w.temperature_2m) + '\u00b0</div><div class="w-desc">' + (WCODES[w.weather_code] || '') + (w.place ? ' · ' + w.place : '') + '</div></div>' +
      '<div class="w-extra">' +
      '<div><span class="muted">Ощущается</span><strong>' + Math.round(w.apparent_temperature) + '\u00b0</strong></div>' +
      '<div><span class="muted">Влажность</span><strong>' + w.relative_humidity_2m + '%</strong></div>' +
      '<div><span class="muted">Ветер</span><strong>' + Math.round(w.wind_speed_10m) + ' м/с</strong></div>' +
      '</div>';
  }
  $('weather-refresh').onclick = () => loadWeather(true);

  // ---------- Резервная копия ----------
  $('export-btn').onclick = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'my-day-backup-' + today() + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  $('import-file').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      state = { ...blank(), ...parsed };
      await save();
      renderAll();
      openPage('home');
    } catch (err) {
      msg('Не удалось прочитать файл копии.', 'calendar-message');
    }
    e.target.value = '';
  };

  // ---------- Общий рендер ----------
  function renderAll() {
    renderTasks(); renderGoals(); renderCalendar(); renderFinance(); renderNotes();
  }

  initSession();
})();
