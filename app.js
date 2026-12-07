(() => {
  const cfg=window.MY_DAY_CONFIG||{};
  const client=window.supabase?.createClient(cfg.supabaseUrl,cfg.supabaseKey);
  const $=id=>document.getElementById(id);
  const today=()=>new Date().toISOString().slice(0,10);
  const blank=()=>({tasks:{},workouts:[],transactions:[],notes:'',goals:[],goalChecks:{},completedDays:[]});
  let state=blank(),user=null,register=false,month=new Date();
  let timer=null,remaining=30,exercise=0,phase='idle',running=false;
  const PREP=15,DURATION=30;
  const exercises=['Ходьба на месте','Круги плечами','Наклоны головы','Подъёмы коленей','Повороты корпуса','Наклоны в стороны','Приседания неглубокие','Подъёмы на носки','Махи руками','Шаги в стороны','Лёгкая растяжка','Спокойное дыхание'];
  const stations=[
    {name:'Record',url:'https://radiorecord.hostingradio.ru/rr_main96.aacp'},
    {name:'Chill-Out',url:'https://radiorecord.hostingradio.ru/chil96.aacp'},
    {name:'Rock',url:'https://radiorecord.hostingradio.ru/rock96.aacp'},
    {name:'Deep',url:'https://radiorecord.hostingradio.ru/deep96.aacp'},
    {name:'Pirate Station',url:'https://radiorecord.hostingradio.ru/pirate96.aacp'}
  ];
  const money=n=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(n)+' ₽';

  // ---------- Хранилище ----------
  async function save(){if(!user)return;const {error}=await client.from('my_day_data').upsert({user_id:user.id,data:state,updated_at:new Date().toISOString()});if(error)console.error(error);}
  async function load(){const {data,error}=await client.from('my_day_data').select('data').eq('user_id',user.id).maybeSingle();if(error){alert('Не удалось загрузить данные: '+error.message);return}state={...blank(),...(data?.data||{})};render();$('notes-area').value=state.notes||'';}
  function showApp(){ $('auth').classList.add('hidden');$('app').classList.remove('hidden');$('today-label').textContent=new Date().toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long'}); }
  async function enter(u){user=u;showApp();await load();}

  // ---------- Вход ----------
  $('toggle-auth').onclick=()=>{register=!register;$('auth-title').textContent=register?'Регистрация':'Войти';$('auth-submit').textContent=register?'Создать аккаунт':'Войти';$('toggle-auth').textContent=register?'Уже есть аккаунт? Войти':'Нет аккаунта? Зарегистрироваться';$('auth-message').textContent='';};
  $('auth-form').onsubmit=async e=>{e.preventDefault();if(!client){$('auth-message').textContent='Не удалось подключиться к Supabase. Проверь config.js.';return}const email=$('email').value,password=$('password').value;$('auth-submit').disabled=true;let result=register?await client.auth.signUp({email,password}):await client.auth.signInWithPassword({email,password});$('auth-submit').disabled=false;if(result.error){$('auth-message').textContent=result.error.message;return}if(result.data.session)enter(result.data.user);else $('auth-message').textContent='Проверь почту и подтверди регистрацию, затем войди.';};
  $('logout').onclick=async()=>{await client.auth.signOut();user=null;$('app').classList.add('hidden');$('auth').classList.remove('hidden');};
  document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('.page').forEach(p=>p.classList.toggle('hidden',p.id!=='page-'+b.dataset.tab));if(b.dataset.tab==='calendar')renderCalendar();if(b.dataset.tab==='weather')loadWeather();});

  // ---------- Задачи ----------
  $('task-form').onsubmit=async e=>{e.preventDefault();let t=$('task-input').value.trim();if(!t)return;(state.tasks[today()]??=[]).push({text:t,done:false});$('task-input').value='';await save();render();};
  function renderTasks(){let tasks=state.tasks[today()]||[];$('tasks').innerHTML=tasks.map((t,i)=>`<label class="task ${t.done?'done':''}"><input type="checkbox" data-task="${i}" ${t.done?'checked':''}><span>${esc(t.text)}</span></label>`).join('')||'<p class="muted">Пока нет задач. Добавь первую выше.</p>';$('task-count').textContent=tasks.filter(t=>t.done).length+' из '+tasks.length+' выполнено';document.querySelectorAll('[data-task]').forEach(c=>c.onchange=async()=>{tasks[+c.dataset.task].done=c.checked;await save();render();});}
  function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

  // ---------- Цели и календарь ----------
  function goalChecks(d){return state.goalChecks?.[d]||[];}
  $('goal-form').onsubmit=async e=>{e.preventDefault();let t=$('goal-input').value.trim();if(!t)return;state.goals.push({id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),text:t});$('goal-input').value='';await save();render();};
  $('mark-day-btn').onclick=async()=>{if(!state.completedDays.includes(today()))state.completedDays.push(today());await save();render();};
  function renderGoals(){
    const checks=goalChecks(today());
    $('goals-list').innerHTML=state.goals.map(g=>`<label class="task ${checks.includes(g.id)?'done':''}"><input type="checkbox" data-goal="${g.id}" ${checks.includes(g.id)?'checked':''}><span>${esc(g.text)}</span><button type="button" class="del-goal" data-del="${g.id}" title="Удалить цель">✕</button></label>`).join('')||'<p class="muted">Целей пока нет. Добавь первую: например, «10 000 шагов» или «заработать 5 000 ₽».</p>';
    $('goal-count').textContent=checks.length+' из '+state.goals.length+' выполнено';
    const all=state.goals.length>0&&state.goals.every(g=>checks.includes(g.id));
    $('mark-day-btn').disabled=!all||state.completedDays.includes(today());
    document.querySelectorAll('[data-goal]').forEach(c=>c.onchange=async()=>{let arr=[...checks];const id=c.dataset.goal;if(c.checked){if(!arr.includes(id))arr.push(id);}else{arr=arr.filter(x=>x!==id);}state.goalChecks[today()]=arr;await save();render();});
    document.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{if(!confirm('Удалить цель?'))return;state.goals=state.goals.filter(g=>g.id!==b.dataset.del);await save();render();});
  }
  function renderCalendar(){
    let y=month.getFullYear(),m=month.getMonth(),first=new Date(y,m,1).getDay(),days=new Date(y,m+1,0).getDate();
    $('month-label').textContent=month.toLocaleDateString('ru-RU',{month:'long',year:'numeric'});
    let names=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];let offset=(first+6)%7;let html=names.map(n=>`<div class="weekday">${n}</div>`).join('');
    for(let i=0;i<offset;i++)html+='<div></div>';
    for(let d=1;d<=days;d++){
      let date=`${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
      html+=`<div class="day ${(state.completedDays||[]).includes(date)?'goal-done':''}" data-date="${date}" title="Нажми, чтобы отметить или снять отметку">${d}</div>`;
    }
    $('calendar').innerHTML=html;
    document.querySelectorAll('.calendar .day').forEach(c=>c.onclick=async()=>{
      const date=c.dataset.date;
      if(state.completedDays.includes(date))state.completedDays=state.completedDays.filter(x=>x!==date);
      else{if(!confirm('Отметить этот день как день с выполненными целями?'))return;state.completedDays.push(date);}
      await save();render();
    });
  }
  $('prev-month').onclick=()=>{month.setMonth(month.getMonth()-1);renderCalendar();};
  $('next-month').onclick=()=>{month.setMonth(month.getMonth()+1);renderCalendar();};

  // ---------- Финансы ----------
  function totals(){let inc=state.transactions.filter(t=>t.kind==='income').reduce((a,t)=>a+t.amount,0),out=state.transactions.filter(t=>t.kind==='expense').reduce((a,t)=>a+t.amount,0);return {inc,out,balance:inc-out};}
  function renderFinance(){let t=totals();$('income-total').textContent=money(t.inc);$('expense-total').textContent=money(t.out);$('balance-total').textContent=money(t.balance);$('home-balance').textContent=money(t.balance);$('transactions').innerHTML=state.transactions.slice().reverse().map(x=>`<div class="transaction"><div><strong>${esc(x.category)}</strong><div class="muted">${esc(x.note||'')} · ${x.date}</div></div><strong class="${x.kind}">${x.kind==='income'?'+':'−'}${money(x.amount)}</strong></div>`).join('')||'<p class="muted">Операций пока нет.</p>';}
  $('finance-form').onsubmit=async e=>{e.preventDefault();let amount=Number($('amount')?.value||$('amount-input')?.value);if(!(amount>0))return;state.transactions.push({kind:document.querySelector('[name=kind]:checked').value,amount,category:$('category').value.trim(),note:$('note').value.trim(),date:today()});e.target.reset();await save();render();};

  // ---------- Тренировка ----------
  let audioCtx=null;
  function unlockAudio(){try{audioCtx=audioCtx||new (window.AudioContext||window.webkitAudioContext)();if(audioCtx.state==='suspended')audioCtx.resume();}catch(_){}}
  function beep(times){
    try{
      unlockAudio();if(!audioCtx)return;
      let t=audioCtx.currentTime;
      for(let i=0;i<times;i++){
        const o=audioCtx.createOscillator(),g=audioCtx.createGain();
        o.connect(g);g.connect(audioCtx.destination);o.frequency.value=880;
        g.gain.setValueAtTime(0.0001,t+i*0.35);
        g.gain.exponentialRampToValueAtTime(0.25,t+i*0.35+0.02);
        g.gain.exponentialRampToValueAtTime(0.0001,t+i*0.35+0.28);
        o.start(t+i*0.35);o.stop(t+i*0.35+0.3);
      }
    }catch(_){}
  }
  function displayTimer(){
    const mm=String(Math.floor(remaining/60)).padStart(2,'0'),ss=String(remaining%60).padStart(2,'0');
    $('timer').textContent=`${mm}:${ss}`;
    $('exercise-name').textContent=exercise>=12?'Тренировка завершена':(phase==='prep'?`Подготовка: ${exercises[exercise]}`:exercises[exercise]);
    $('workout-progress').style.width=(exercise/12*100)+'%';
    $('timer-sub').textContent=phase==='prep'?`До начала — ${remaining} с. Нажми «Начать сейчас», чтобы не ждать.`:(phase==='work'?'Выполняй упражнение':'Нажми «Начать»');
    $('start-workout').textContent=phase==='prep'?'Начать сейчас':'Начать';
  }
  function stop(){clearInterval(timer);timer=null;running=false;}
  function tick(){
    remaining--;
    if(remaining<=0){
      if(phase==='prep'){phase='work';remaining=DURATION;}
      else if(exercise>=11){exercise=12;remaining=0;phase='done';stop();beep(3);}
      else{exercise++;phase='prep';remaining=PREP;beep(2);}
    }
    displayTimer();
  }
  $('start-workout').onclick=()=>{
    unlockAudio();
    if(exercise>=12){exercise=0;phase='work';remaining=DURATION;}
    else if(phase==='idle'){phase='work';remaining=DURATION;}
    else if(phase==='prep'){phase='work';remaining=DURATION;}
    else if(phase==='work'&&!running){running=true;timer=setInterval(tick,1000);displayTimer();return;}
    else return;
    if(!running){running=true;timer=setInterval(tick,1000);}
    displayTimer();
  };
  $('pause-workout').onclick=()=>{stop();displayTimer();};
  $('skip-workout').onclick=()=>{
    if(exercise>=11){exercise=12;remaining=0;phase='done';stop();}
    else{exercise++;phase='prep';remaining=PREP;if(!running){running=true;timer=setInterval(tick,1000);}}
    displayTimer();
  };
  $('complete-workout').onclick=async()=>{
    if(!state.workouts.includes(today()))state.workouts.push(today());
    stop();exercise=0;phase='idle';remaining=DURATION;
    await save();render();displayTimer();
    alert('Тренировка завершена! В календаре ничего не отмечается — дни отмечаются через цели на вкладке «Календарь».');
  };

  // ---------- Радио ----------
  let radioIdx=0;
  function updateRadioStatus(){
    const a=$('radio-audio');
    $('radio-status').textContent=a.paused?'Пауза':'Играет: '+stations[radioIdx].name;
    $('radio-play').textContent=a.paused?'Играть':'Пауза';
  }
  function renderRadio(){
    $('radio-stations').innerHTML=stations.map((s,i)=>`<button type="button" class="station ${i===radioIdx?'active':''}" data-station="${i}">${s.name}</button>`).join('');
    document.querySelectorAll('[data-station]').forEach(b=>b.onclick=()=>{
      radioIdx=+b.dataset.station;
      const a=$('radio-audio');a.src=stations[radioIdx].url;
      if(!a.paused)a.play().catch(()=>{});
      renderRadio();updateRadioStatus();
    });
  }
  $('radio-play').onclick=()=>{
    const a=$('radio-audio');unlockAudio();
    if(a.paused){a.src=stations[radioIdx].url;a.play().catch(()=>{});}
    else a.pause();
    setTimeout(updateRadioStatus,150);
  };
  $('radio-audio').onplay=updateRadioStatus;
  $('radio-audio').onpause=updateRadioStatus;

  // ---------- Заметки ----------
  let notesTimer=null;
  $('notes-area').addEventListener('input',()=>{state.notes=$('notes-area').value;clearTimeout(notesTimer);notesTimer=setTimeout(save,600);});

  // ---------- Погода ----------
  function weatherText(code){
    const m={0:'Ясно',1:'В основном ясно',2:'Переменная облачность',3:'Облачно',45:'Туман',48:'Изморозь',51:'Морось',53:'Морось',55:'Морось',61:'Небольшой дождь',63:'Дождь',65:'Сильный дождь',66:'Ледяной дождь',67:'Ледяной дождь',71:'Небольшой снег',73:'Снег',75:'Сильный снег',77:'Снежные зёрна',80:'Ливень',81:'Ливень',82:'Сильный ливень',85:'Снегопад',86:'Снегопад',95:'Гроза',96:'Гроза с градом',99:'Гроза с градом'};
    return m[code]||'Погода уточняется';
  }
  async function loadWeather(){
    const box=$('weather-info');
    let lat=55.008,lon=82.935;
    try{
      const pos=await new Promise((res,rej)=>navigator.geolocation.getCurrentPosition(res,rej,{timeout:6000}));
      lat=pos.coords.latitude;lon=pos.coords.longitude;
    }catch(_){box.textContent='Геолокация недоступна — показываю погоду в Новосибирске.';}
    try{
      const r=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto`);
      if(!r.ok)throw Error();
      const c=(await r.json()).current;
      box.innerHTML=`<div class="weather-now"><strong>${Math.round(c.temperature_2m)}°C</strong><div>${weatherText(c.weather_code)}</div><div class="muted">Ощущается как ${Math.round(c.apparent_temperature)}°C · ветер ${Math.round(c.wind_speed_10m)} м/с</div></div>`;
    }catch(_){box.textContent='Не удалось загрузить погоду. Проверь подключение и попробуй ещё раз.';}
  }
  $('weather-refresh').onclick=loadWeather;

  // ---------- Общий рендер и статистика ----------
  function render(){
    renderTasks();renderFinance();renderGoals();renderCalendar();
    $('home-workouts').textContent=state.workouts.length;
    $('stat-workouts').textContent=state.workouts.length;
    $('stat-tasks').textContent=Object.values(state.tasks).flat().filter(t=>t.done).length;
    $('stat-days').textContent=new Set([...(state.completedDays||[]),...Object.keys(state.tasks).filter(d=>state.tasks[d].some(t=>t.done))]).size;
    $('stat-balance').textContent=money(totals().balance);
    $('exercise-list').innerHTML=exercises.map(x=>'<li>'+x+'</li>').join('');
    renderRadio();
  }

  // ---------- Резервная копия ----------
  $('export-data').onclick=()=>{let a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));a.href=url;a.download='my-day-backup.json';a.click();URL.revokeObjectURL(url);};
  $('import-data').onchange=async e=>{
    let f=e.target.files[0];if(!f)return;
    try{
      let d=JSON.parse(await f.text());
      if(!d||typeof d.tasks!=='object'||!Array.isArray(d.workouts)||!Array.isArray(d.transactions))throw Error();
      if(confirm('Заменить текущие данные резервной копией?')){state={...blank(),...d};await save();$('notes-area').value=state.notes||'';render();}
    }catch(_){alert('Файл резервной копии не распознан.');}
    e.target.value='';
  };

  if(client)client.auth.getSession().then(({data})=>{if(data.session)enter(data.session.user);});
})();
