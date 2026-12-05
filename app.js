(() => {
  'use strict';
  const cfg = window.MY_DAY_CONFIG || {};
  const $ = id => document.getElementById(id);
  const todayISO = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  const dateObj = s => new Date(s+'T12:00:00');
  const money = n => new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(Number(n)||0)+' ₽';
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)+Math.random().toString(36).slice(2));
  const defaultData = () => ({version:2,tasks:{},workouts:{},transactions:[],goals:{},notes:''});
  let db=null, user=null, saveTimer=null, authMode='login', data=defaultData(), txType='expense', selectedDate=todayISO(), shownMonth=new Date(), timerInterval=null, remaining=15, exerciseIndex=0, running=false, prep=true, radioCurrent='';
  const exercises=['Марш на месте','Вращения плечами и руками','Наклоны корпуса в стороны','Лёгкие приседания','Шаги с высоким подниманием колен','Мягкие наклоны к стопам','Попеременные выпады назад','Лёгкий воздушный бокс','Шаги в стороны с руками вверх','Подъёмы на носки','Повороты корпуса','Спокойная ходьба и дыхание'];
  const stations=[{name:'Европа Плюс',url:'https://ep256.hostingradio.ru:8052/europaplus256.mp3'},{name:'Радио Рекорд',url:'https://radiorecord.hostingradio.ru/rr_main96.aac'},{name:'Русское Радио',url:'https://rusradio.hostingradio.ru/rusradio96.aac'},{name:'Ретро FM',url:'https://retro.hostingradio.ru/retro96.aac'},{name:'Дорожное радио',url:'https://dorognoe.hostingradio.ru/radio96.aac'}];
  const toast = msg => { const el=$('toast');el.textContent=msg;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2600); };
  const escapeHtml = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function normalize(raw){const d=raw&&typeof raw==='object'?raw:defaultData();return {version:2,tasks:d.tasks&&typeof d.tasks==='object'?d.tasks:{},workouts:d.workouts&&typeof d.workouts==='object'?d.workouts:{},transactions:Array.isArray(d.transactions)?d.transactions:[],goals:d.goals&&typeof d.goals==='object'?d.goals:{},notes:typeof d.notes==='string'?d.notes:''};}
  const showApp = yes => { $('auth-screen').classList.toggle('hidden',yes); $('app').classList.toggle('hidden',!yes); };
  const setAuthMessage = (msg,bad=false) => { $('auth-message').textContent=msg; $('auth-message').style.color=bad?'#ff9b92':'var(--green)'; };
  function switchAuth(mode){authMode=mode;document.querySelectorAll('.auth-tab').forEach(b=>b.classList.toggle('active',b.dataset.auth===mode));$('name-label').classList.toggle('hidden',mode!=='signup');$('auth-submit').textContent=mode==='signup'?'Создать аккаунт':'Войти';$('password').autocomplete=mode==='signup'?'new-password':'current-password';setAuthMessage('');}
  document.querySelectorAll('.auth-tab').forEach(b=>b.addEventListener('click',()=>switchAuth(b.dataset.auth)));
  async function init(){
    if(!cfg.supabaseUrl||!cfg.supabaseAnonKey||!window.supabase){setAuthMessage('Не найдены настройки подключения Supabase. Проверь config.js.',true);return;}
    db=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey);
    const {data:s,error}=await db.auth.getSession();
    if(error){setAuthMessage('Не удалось проверить вход: '+error.message,true);return;}
    if(s.session) await enter(s.session.user);
    db.auth.onAuthStateChange(async(_event,session)=>{if(session&&!user) await enter(session.user);if(!session&&user){user=null;data=defaultData();stopTimer();showApp(false);}});
  }
  $('auth-form').addEventListener('submit',async e=>{
    e.preventDefault();if(!db){setAuthMessage('Нет подключения к базе данных.',true);return;}
    const email=$('email').value.trim(),password=$('password').value;$('auth-submit').disabled=true;setAuthMessage('Подключаемся…');
    try{
      if(authMode==='signup'){
        const displayName=$('display-name').value.trim();
        const {data:r,error}=await db.auth.signUp({email,password,options:{data:{display_name:displayName}}});if(error)throw error;
        if(r.session) await enter(r.user); else setAuthMessage('Аккаунт создан. Проверь почту и подтверди регистрацию, затем войди.');
      } else {const {data:r,error}=await db.auth.signInWithPassword({email,password});if(error)throw error;await enter(r.user);}
    }catch(err){setAuthMessage(err.message||'Не удалось выполнить действие.',true);}finally{$('auth-submit').disabled=false;}
  });
  async function enter(u){
    user=u;showApp(true);$('user-greeting').textContent=u.user_metadata?.display_name||u.email?.split('@')[0]||'Пользователь';
    $('today-label').textContent=new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long'}).format(new Date());$('finance-date').value=todayISO();
    try{const {data:row,error}=await db.from('my_day_data').select('data').eq('user_id',u.id).maybeSingle();if(error)throw error;data=normalize(row?.data);renderAll();renderRadio();$('weather-city').value='Новосибирск';loadWeather();beginPrep();}
    catch(err){toast('Ошибка загрузки данных: '+err.message);}
  }
  function save(){
    if(!user||!db)return;clearTimeout(saveTimer);
    saveTimer=setTimeout(async()=>{const snapshot=JSON.parse(JSON.stringify(data));const {error}=await db.from('my_day_data').upsert({user_id:user.id,data:snapshot,updated_at:new Date().toISOString()},{onConflict:'user_id'});if(error)toast('Не удалось сохранить: '+error.message);},350);
  }
  $('logout-btn').addEventListener('click',async()=>{stopTimer();if(db)await db.auth.signOut();});
  function openView(name){document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id==='view-'+name));document.querySelectorAll('.nav-item').forEach(v=>v.classList.toggle('active',v.dataset.view===name));if(name==='calendar')renderCalendar();if(name==='finance')renderFinance();if(name==='stats')renderStats();if(name==='notes')$('notes-text').value=data.notes;}
  document.querySelectorAll('.nav-item').forEach(b=>b.addEventListener('click',()=>openView(b.dataset.view)));
  function renderAll(){renderHome();renderCalendar();renderFinance();renderStats();$('notes-text').value=data.notes;}
  $('today-label').textContent=new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long'}).format(new Date());
  $('finance-date').value=todayISO();
  $('backup-btn').addEventListener('click',downloadBackup);
  $('backup-btn-2').addEventListener('click',downloadBackup);
  function renderHome(){
    $('home-workouts').textContent=Object.keys(data.workouts).length;$('home-balance').textContent=money(balance());
    const tasks=data.tasks[todayISO()]||[];$('task-count').textContent=tasks.filter(t=>t.done).length+' из '+tasks.length+' выполнено';
    $('task-list').innerHTML=tasks.length?tasks.map(t=>`<div class="task-row ${t.done?'done':''}"><input type="checkbox" data-task="${t.id}" ${t.done?'checked':''}><span>${escapeHtml(t.text)}</span><button class="delete-btn" data-delete-task="${t.id}" aria-label="Удалить">×</button></div>`).join(''):'<div class="empty">На сегодня пока нет задач. Добавь первую.</div>';
    $('task-list').querySelectorAll('[data-task]').forEach(el=>el.addEventListener('change',()=>{const t=tasks.find(x=>x.id===el.dataset.task);if(t)t.done=el.checked;save();renderHome();renderStats();}));
    $('task-list').querySelectorAll('[data-delete-task]').forEach(el=>el.addEventListener('click',()=>{data.tasks[todayISO()]=tasks.filter(t=>t.id!==el.dataset.deleteTask);save();renderHome();}));
  }
  $('task-form').addEventListener('submit',e=>{e.preventDefault();const text=$('task-input').value.trim();if(!text)return;data.tasks[todayISO()]??=[];data.tasks[todayISO()].push({id:uid(),text,done:false});$('task-input').value='';save();renderHome();});

  // Workout: 15-second preparation before each exercise; Start skips preparation.
  function beep(){try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;const ctx=new C(),o=ctx.createOscillator(),g=ctx.createGain();o.connect(g);g.connect(ctx.destination);o.frequency.value=880;g.gain.setValueAtTime(.0001,ctx.currentTime);g.gain.exponentialRampToValueAtTime(.22,ctx.currentTime+.02);g.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+.35);o.start();o.stop(ctx.currentTime+.36);o.onended=()=>ctx.close();}catch(_){}}
  function paintTimer(){ $('timer').textContent=remaining;$('exercise-name').textContent=exercises[exerciseIndex];$('exercise-count').textContent=`Упражнение ${exerciseIndex+1} из ${exercises.length} · ${prep?'Подготовка':'Выполнение'}`;$('workout-progress').style.width=((exerciseIndex+(prep?0:(30-remaining)/30))/12*100)+'%';$('timer-ring').style.background=`conic-gradient(var(--green) ${((prep?15-remaining:30-remaining)/(prep?15:30))*360}deg,#29382d 0deg)`;$('start-workout').textContent=prep?'Начать сейчас':(running?'Идёт…':'Продолжить');}
  function stopTimer(){if(timerInterval)clearInterval(timerInterval);timerInterval=null;running=false;$('pause-workout').disabled=true;$('skip-workout').disabled=true;}
  function beginPrep(){if(timerInterval)clearInterval(timerInterval);prep=true;remaining=15;running=true;$('pause-workout').disabled=true;$('skip-workout').disabled=false;paintTimer();timerInterval=setInterval(tick,1000);}
  function finishWorkout(){stopTimer();data.workouts[`${todayISO()}-${Date.now()}`]=true;save();renderHome();renderStats();$('timer').textContent='✓';$('exercise-name').textContent='Зарядка завершена!';$('exercise-count').textContent='Отличная работа — 6 минут для себя';$('workout-progress').style.width='100%';$('workout-status').textContent='Тренировка завершена. В календаре она не отмечается.';toast('Зарядка завершена!');}
  function nextExercise(){beep();if(exerciseIndex<exercises.length-1){exerciseIndex++;stopTimer();$('workout-status').textContent='Подготовься к следующему упражнению — 15 секунд.';beginPrep();}else finishWorkout();}
  function tick(){remaining--;if(remaining<=0){if(prep){prep=false;remaining=30;beep();paintTimer();}else nextExercise();}else paintTimer();}
  $('start-workout').addEventListener('click',()=>{if(prep){if(timerInterval)clearInterval(timerInterval);timerInterval=null;prep=false;remaining=30;beep();}else if(running)return;running=true;$('pause-workout').disabled=false;$('skip-workout').disabled=false;paintTimer();timerInterval=setInterval(tick,1000);});
  $('pause-workout').addEventListener('click',()=>{stopTimer();$('start-workout').textContent='Продолжить';});
  $('skip-workout').addEventListener('click',()=>{if(prep){if(exerciseIndex<exercises.length-1){exerciseIndex++;remaining=15;paintTimer();}else finishWorkout();}else nextExercise();});
  $('restart-workout').addEventListener('click',()=>{stopTimer();exerciseIndex=0;$('workout-status').textContent='Перед каждым упражнением автоматически идёт 15-секундная подготовка. Можно начать сразу.';beginPrep();});

  function balance(){return data.transactions.reduce((s,t)=>s+(t.type==='income'?Number(t.amount):-Number(t.amount)),0);}
  function totals(){return data.transactions.reduce((a,t)=>{a[t.type]+=Number(t.amount);return a;},{income:0,expense:0});}
  document.querySelectorAll('.segment').forEach(b=>b.addEventListener('click',()=>{txType=b.dataset.type;document.querySelectorAll('.segment').forEach(x=>x.classList.toggle('active',x===b));}));
  $('finance-form').addEventListener('submit',e=>{e.preventDefault();const amount=Number($('finance-amount').value);if(!(amount>0))return;data.transactions.unshift({id:uid(),type:txType,amount,category:$('finance-category').value,description:$('finance-description').value.trim(),date:$('finance-date').value||todayISO()});$('finance-amount').value='';$('finance-description').value='';save();renderFinance();renderHome();renderStats();toast('Операция сохранена.');});
  function renderFinance(){const t=totals();$('finance-balance').textContent=money(balance());$('finance-income').textContent=money(t.income);$('finance-expense').textContent=money(t.expense);$('finance-count').textContent=data.transactions.length+' записей';$('finance-list').innerHTML=data.transactions.length?data.transactions.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(x=>`<div class="finance-row"><div class="finance-icon">${x.type==='income'?'↗':'↘'}</div><div class="finance-detail"><strong>${escapeHtml(x.description||x.category)}</strong><small>${escapeHtml(x.category)} · ${formatDate(x.date)}</small></div><div class="finance-value ${x.type}">${x.type==='income'?'+':'−'}${money(x.amount)}</div><button class="delete-btn" data-delete-tx="${x.id}" aria-label="Удалить">×</button></div>`).join(''):'<div class="empty">Операций пока нет. Добавь первую выше.</div>';$('finance-list').querySelectorAll('[data-delete-tx]').forEach(el=>el.addEventListener('click',()=>{if(!confirm('Удалить эту операцию?'))return;data.transactions=data.transactions.filter(t=>t.id!==el.dataset.deleteTx);save();renderFinance();renderHome();renderStats();}));}
  function formatDate(s){return new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short'}).format(dateObj(s));}

  // User-defined goals are the only calendar completion markers.
  function goalsFor(date){return data.goals[date]||[];}
  function allGoalsDone(date){const g=goalsFor(date);return g.length>0&&g.every(x=>x.done);}
  function renderCalendar(){
    const y=shownMonth.getFullYear(),m=shownMonth.getMonth();$('month-title').textContent=new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric'}).format(shownMonth);const first=new Date(y,m,1),start=(first.getDay()+6)%7,days=new Date(y,m+1,0).getDate();let html=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d=>`<div class="calendar-cell weekday">${d}</div>`).join('');for(let i=0;i<start;i++)html+='<div class="calendar-cell"></div>';
    for(let d=1;d<=days;d++){const iso=`${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;const cls=['calendar-cell',iso===todayISO()?'today':'',iso===selectedDate?'selected':'',allGoalsDone(iso)?'goal-complete':'',goalsFor(iso).length?'has-goals':''].filter(Boolean).join(' ');html+=`<button class="${cls}" data-date="${iso}">${d}</button>`;}
    $('calendar-grid').innerHTML=html;$('calendar-grid').querySelectorAll('[data-date]').forEach(b=>b.addEventListener('click',()=>{selectedDate=b.dataset.date;renderCalendar();}));$('selected-date-title').textContent=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'}).format(dateObj(selectedDate));
    const goals=goalsFor(selectedDate);$('selected-date-info').innerHTML=`<form id="goal-form" class="goal-form"><input id="goal-title" placeholder="Например: заработать 5000 рублей" maxlength="120" required><input id="goal-target" placeholder="Цель / количество (необязательно)" maxlength="60"><button class="primary" type="submit">Добавить цель</button></form><div class="goal-list">${goals.length?goals.map(g=>`<div class="goal-row ${g.done?'done':''}"><input type="checkbox" data-goal="${g.id}" ${g.done?'checked':''}><span><b>${escapeHtml(g.title)}</b>${g.target?`<small>${escapeHtml(g.target)}</small>`:''}</span><button class="delete-btn" data-delete-goal="${g.id}" aria-label="Удалить">×</button></div>`).join(''):'<div class="empty">На эту дату целей пока нет. Добавь свою цель выше.</div>'}</div><p class="goal-status">${goals.length?(allGoalsDone(selectedDate)?'✓ Все цели на этот день выполнены':`${goals.filter(g=>g.done).length} из ${goals.length} целей выполнено`):'День отметится в календаре, когда все добавленные цели будут выполнены.'}</p>`;
    $('goal-form').addEventListener('submit',e=>{e.preventDefault();const title=$('goal-title').value.trim();if(!title)return;data.goals[selectedDate]??=[];data.goals[selectedDate].push({id:uid(),title,target:$('goal-target').value.trim(),done:false});save();renderCalendar();});
    $('selected-date-info').querySelectorAll('[data-goal]').forEach(el=>el.addEventListener('change',()=>{const g=goalsFor(selectedDate).find(x=>x.id===el.dataset.goal);if(g)g.done=el.checked;save();renderCalendar();renderStats();}));
    $('selected-date-info').querySelectorAll('[data-delete-goal]').forEach(el=>el.addEventListener('click',()=>{data.goals[selectedDate]=goalsFor(selectedDate).filter(g=>g.id!==el.dataset.deleteGoal);save();renderCalendar();}));
  }
  $('prev-month').addEventListener('click',()=>{shownMonth=new Date(shownMonth.getFullYear(),shownMonth.getMonth()-1,1);renderCalendar();});$('next-month').addEventListener('click',()=>{shownMonth=new Date(shownMonth.getFullYear(),shownMonth.getMonth()+1,1);renderCalendar();});

  function renderStats(){const workouts=Object.keys(data.workouts),taskDone=Object.values(data.tasks).flat().filter(t=>t.done).length,t=totals(),allGoals=Object.values(data.goals).flat();let streak=0,d=new Date();while(allGoalsDone(todayISOFrom(d))){streak++;d.setDate(d.getDate()-1);}let active=0;for(let i=0;i<30;i++){const dt=new Date();dt.setDate(dt.getDate()-i);if(allGoalsDone(todayISOFrom(dt)))active++;}$('stat-workouts').textContent=workouts.length;$('stat-streak').textContent=streak;$('stat-percent').textContent=Math.round(active/30*100)+'%';$('stat-tasks').textContent=taskDone;$('stat-income').textContent=money(t.income);$('stat-expense').textContent=money(t.expense);$('stat-net').textContent=money(t.income-t.expense);const days=[];for(let i=6;i>=0;i--){const dt=new Date();dt.setDate(dt.getDate()-i);const iso=todayISOFrom(dt);days.push({label:new Intl.DateTimeFormat('ru-RU',{weekday:'short'}).format(dt).slice(0,2),done:allGoalsDone(iso)});}$('weekly-chart').innerHTML=days.map(x=>`<div class="bar-day"><div class="bar" style="height:${x.done?'100%':'8%'};opacity:${x.done?1:.25}"></div><small>${x.label}</small></div>`).join('');$('stat-goals').textContent=allGoals.filter(g=>g.done).length+' / '+allGoals.length;}
  function todayISOFrom(d){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}

  $('notes-text').addEventListener('input',()=>{data.notes=$('notes-text').value;save();$('notes-saved').textContent='Сохранено';clearTimeout(window.__notesSavedTimer);window.__notesSavedTimer=setTimeout(()=>$('notes-saved').textContent='',1600);});
  function renderRadio(){ $('radio-list').innerHTML=stations.slice(0,4).map(s=>`<button class="station-btn ${radioCurrent===s.name?'active':''}" data-station="${escapeHtml(s.name)}">${escapeHtml(s.name)}</button>`).join('');$('radio-list').querySelectorAll('[data-station]').forEach(b=>b.addEventListener('click',()=>{const s=stations.find(x=>x.name===b.dataset.station);if(!s)return;const audio=$('radio-audio');if(radioCurrent===s.name&&!audio.paused){audio.pause();radioCurrent='';$('radio-status').textContent='Пауза';}else{radioCurrent=s.name;audio.src=s.url;audio.play().then(()=>$('radio-status').textContent='Сейчас играет: '+s.name).catch(()=>$('radio-status').textContent='Не удалось запустить поток. Попробуй другую станцию.');}renderRadio();}));}
  $('radio-audio').addEventListener('error',()=>$('radio-status').textContent='Поток временно недоступен. Выбери другую станцию.');$('radio-audio').addEventListener('pause',()=>{if(radioCurrent)$('radio-status').textContent='Пауза';});
  async function loadWeather(){const city=$('weather-city').value.trim()||'Novosibirsk';$('weather-status').textContent='Загружаю погоду…';try{const geo=await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=ru&format=json`);const gj=await geo.json();if(!gj.results?.length)throw new Error('Город не найден');const p=gj.results[0];const r=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&timezone=auto`);const j=await r.json();const c=j.current,desc=weatherText(c.weather_code);$('weather-place').textContent=[p.name,p.country].filter(Boolean).join(', ');$('weather-temp').textContent=Math.round(c.temperature_2m)+'°';$('weather-desc').textContent=desc;$('weather-feels').textContent='Ощущается как '+Math.round(c.apparent_temperature)+'°';$('weather-details').innerHTML=`<div><span>Влажность</span><b>${c.relative_humidity_2m}%</b></div><div><span>Ветер</span><b>${Math.round(c.wind_speed_10m)} км/ч</b></div>`;$('weather-status').textContent='Обновлено: '+new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'}).format(new Date());}catch(e){$('weather-status').textContent=e.message||'Не удалось загрузить погоду.';}}
  function weatherText(code){if(code===0)return'Ясно';if([1,2,3].includes(code))return'Облачно';if([45,48].includes(code))return'Туман';if([51,53,55,56,57].includes(code))return'Морось';if([61,63,65,66,67,80,81,82].includes(code))return'Дождь';if([71,73,75,77,85,86].includes(code))return'Снег';if([95,96,99].includes(code))return'Гроза';return'Переменная погода';}
  $('weather-search').addEventListener('click',loadWeather);$('weather-city').addEventListener('keydown',e=>{if(e.key==='Enter')loadWeather();});

  function downloadBackup(){const blob=new Blob([JSON.stringify({app:'MY DAY',version:2,exportedAt:new Date().toISOString(),data},null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='my-day-backup-'+todayISO()+'.json';a.click();URL.revokeObjectURL(a.href);toast('Резервная копия скачана.');}
  $('restore-file').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;try{const parsed=JSON.parse(await f.text());if(!parsed.data||!confirm('Заменить данные этого аккаунта содержимым резервной копии?'))return;data=normalize(parsed.data);save();renderAll();toast('Данные восстановлены.');}catch(_){toast('Не удалось прочитать файл резервной копии.');}e.target.value='';});
  init();
})();
