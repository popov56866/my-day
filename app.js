(() => {
  const cfg = window.MY_DAY_CONFIG || {};
  const $ = id => document.getElementById(id);
  const todayISO = () => new Date().toLocaleDateString('en-CA');
  const dateObj = s => new Date(s + 'T12:00:00');
  const money = n => new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(Number(n)||0) + ' ₽';
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)+Math.random().toString(36).slice(2));
  const defaultData = () => ({version:1,tasks:{},workouts:{},transactions:[]});
  let db, user, data=defaultData(), authMode='login', txType='expense', selectedDate=todayISO(), shownMonth=new Date(), timerInterval=null, remaining=30, exerciseIndex=0, running=false;
  const exercises=['Марш на месте','Вращения плечами и руками','Наклоны корпуса в стороны','Лёгкие приседания','Шаги с высоким подниманием колен','Мягкие наклоны к стопам','Попеременные выпады назад','Лёгкий воздушный бокс','Шаги в стороны с руками вверх','Подъёмы на носки','Повороты корпуса','Спокойная ходьба и дыхание'];
  const toast = msg => { const el=$('toast'); el.textContent=msg; el.classList.add('show'); setTimeout(()=>el.classList.remove('show'),2500); };
  const setAuthMessage = (msg, bad=false) => { $('auth-message').textContent=msg; $('auth-message').style.color=bad?'#ff9b92':'var(--green)'; };
  const showApp = yes => { $('auth-screen').classList.toggle('hidden',yes); $('app').classList.toggle('hidden',!yes); };
  function switchAuth(mode){authMode=mode;document.querySelectorAll('.auth-tab').forEach(b=>b.classList.toggle('active',b.dataset.auth===mode));$('name-label').classList.toggle('hidden',mode!=='signup');$('auth-submit').textContent=mode==='signup'?'Создать аккаунт':'Войти';$('password').autocomplete=mode==='signup'?'new-password':'current-password';setAuthMessage('');}
  document.querySelectorAll('.auth-tab').forEach(b=>b.addEventListener('click',()=>switchAuth(b.dataset.auth)));
  let authSubscription = null;
  let enteringUserId = null;
  function readableError(err){
    const m=String(err?.message||err||'Неизвестная ошибка');
    if(/Failed to fetch|NetworkError|fetch failed/i.test(m)) return 'Не удаётся связаться с Supabase. Проверьте URL проекта, интернет и доступность Supabase.';
    if(/Invalid API key|Invalid JWT|apikey/i.test(m)) return 'Supabase отклонил ключ API. Проверьте Publishable/Anon key в config.js.';
    if(/relation .* does not exist|could not find the table/i.test(m)) return 'В базе не найдена таблица my_day_data. Проверьте, что SQL настройки выполнен в нужном проекте Supabase.';
    if(/row-level security|permission denied|violates row-level security/i.test(m)) return 'Supabase подключён, но запретил доступ к данным. Проверьте RLS-политики таблицы my_day_data.';
    if(/Email not confirmed/i.test(m)) return 'Почта аккаунта ещё не подтверждена. Откройте письмо Supabase и перейдите по ссылке подтверждения.';
    if(/Invalid login credentials/i.test(m)) return 'Неверный email или пароль.';
    return m;
  }
  async function checkDatabaseConnection(){
    const url=String(cfg.supabaseUrl||'').replace(/\/$/,'');
    const key=cfg.supabaseAnonKey||cfg.supabasePublishableKey||cfg.publishableKey;
    if(!url||!key) throw new Error('В config.js отсутствует адрес проекта или Publishable key.');
    const response=await fetch(url+'/rest/v1/my_day_data?select=user_id&limit=1',{method:'GET',headers:{apikey:key,Authorization:'Bearer '+key,Accept:'application/json'}});
    if(response.status===404) throw new Error('Таблица my_day_data не найдена в указанном проекте Supabase.');
    if(response.status===401||response.status===403){
      const body=await response.text();
      throw new Error('Supabase отклонил API key ('+response.status+'): '+body.slice(0,180));
    }
    if(!response.ok){const body=await response.text();throw new Error('Ошибка Supabase ('+response.status+'): '+body.slice(0,180));}
    return true;
  }
  async function init(){
    try{
      if(!cfg.supabaseUrl||!(cfg.supabaseAnonKey||cfg.supabasePublishableKey||cfg.publishableKey)){
        throw new Error('Не найдены настройки подключения. Проверьте config.js в корне сайта.');
      }
      if(!window.supabase||typeof window.supabase.createClient!=='function'){
        throw new Error('Не загрузилась библиотека Supabase. Проверьте, не блокируется ли CDN.');
      }
      db=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey||cfg.supabasePublishableKey||cfg.publishableKey,{
        auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:'pkce'}
      });
      await checkDatabaseConnection();
      const {data:s,error}=await db.auth.getSession();
      if(error) throw error;
      if(s?.session?.user) await enter(s.session.user);
      if(authSubscription) authSubscription.unsubscribe();
      const {data:listener}=db.auth.onAuthStateChange((event,session)=>{
        // Не выполняем запросы к БД внутри callback Supabase Auth: это может
        // заблокировать внутреннюю auth-lock очередь SDK.
        Promise.resolve().then(async()=>{
          if(session?.user && user?.id!==session.user.id) await enter(session.user);
          else if(!session){
            user=null; data=defaultData(); enteringUserId=null; showApp(false);
            setAuthMessage('Вы вышли из аккаунта.');
          }
        });
      });
      authSubscription=listener.subscription;
      if(!s?.session) setAuthMessage('Подключение к базе данных успешно. Войдите или создайте аккаунт.');
    }catch(err){
      db=null;
      setAuthMessage(readableError(err),true);
      console.error('MY DAY initialization error:',err);
    }
  }
  $('auth-form').addEventListener('submit',async e=>{
    e.preventDefault();
    if(!db){setAuthMessage('Нет подключения к базе данных. Обновите страницу через Ctrl+F5.',true);return;}
    const email=$('email').value.trim(), password=$('password').value;
    $('auth-submit').disabled=true;setAuthMessage('Подключаемся…');
    try{
      if(authMode==='signup'){
        const displayName=$('display-name').value.trim();
        const {data:r,error}=await db.auth.signUp({email,password,options:{data:{display_name:displayName},emailRedirectTo:location.origin+location.pathname}});
        if(error)throw error;
        if(r.session&&r.user){await enter(r.user);}
        else setAuthMessage('Аккаунт создан. Подтверди email по ссылке из письма, затем войди.');
      }else{
        const {data:r,error}=await db.auth.signInWithPassword({email,password});
        if(error)throw error;
        if(!r?.user)throw new Error('Supabase не вернул пользователя после входа.');
        await enter(r.user);
      }
    }catch(err){setAuthMessage(readableError(err),true);console.error('MY DAY auth error:',err);}
    finally{$('auth-submit').disabled=false;}
  });
  async function enter(u){
    if(!u?.id)return;
    if(enteringUserId===u.id)return;
    enteringUserId=u.id;
    user=u;showApp(true);$('user-greeting').textContent=u.user_metadata?.display_name||u.email?.split('@')[0]||'Пользователь';
    $('today-label').textContent=new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long'}).format(new Date());
    $('finance-date').value=todayISO();
    try{
      const {data:row,error}=await db.from('my_day_data').select('data').eq('user_id',u.id).maybeSingle();
      if(error)throw error;
      data=normalize(row?.data);
      renderAll();
      $('auth-message').textContent='';
    }catch(err){
      user=null;showApp(false);setAuthMessage('База доступна, но не удалось прочитать данные: '+readableError(err),true);
      console.error('MY DAY data load error:',err);
    }finally{enteringUserId=null;}
  }
  function normalize(raw){const d=raw&&typeof raw==='object'?raw:defaultData();return {version:1,tasks:d.tasks&&typeof d.tasks==='object'?d.tasks:{},workouts:d.workouts&&typeof d.workouts==='object'?d.workouts:{},transactions:Array.isArray(d.transactions)?d.transactions:[]};}
  let saveTimer=null;
  function save(){
    if(!user||!db)return;
    clearTimeout(saveTimer);
    const ownerId=user.id;
    saveTimer=setTimeout(async()=>{
      if(!user||user.id!==ownerId)return;
      const snapshot=JSON.parse(JSON.stringify(data));
      try{
        const {error}=await db.from('my_day_data').upsert({user_id:ownerId,data:snapshot,updated_at:new Date().toISOString()},{onConflict:'user_id'});
        if(error)throw error;
      }catch(err){toast('Ошибка сохранения: '+readableError(err));console.error('MY DAY save error:',err);}
    },350);
  }
  $('logout-btn').addEventListener('click',async()=>{stopTimer();await db.auth.signOut();});
  document.querySelectorAll('.nav-item').forEach(b=>b.addEventListener('click',()=>openView(b.dataset.view)));
  function openView(name){document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id==='view-'+name));document.querySelectorAll('.nav-item').forEach(v=>v.classList.toggle('active',v.dataset.view===name));if(name==='calendar')renderCalendar();if(name==='finance')renderFinance();if(name==='stats')renderStats();}
  function renderAll(){renderHome();renderCalendar();renderFinance();renderStats();}
  function renderHome(){
    $('home-workouts').textContent=Object.keys(data.workouts).length;
    $('home-balance').textContent=money(balance());
    const tasks=data.tasks[todayISO()]||[];$('task-count').textContent=tasks.filter(t=>t.done).length+' из '+tasks.length+' выполнено';
    $('task-list').innerHTML=tasks.length?tasks.map(t=>`<div class="task-row ${t.done?'done':''}"><input type="checkbox" data-task="${t.id}" ${t.done?'checked':''}><span>${escapeHtml(t.text)}</span><button class="delete-btn" data-delete-task="${t.id}" aria-label="Удалить">×</button></div>`).join(''):'<div class="empty">На сегодня пока нет задач. Добавь первую.</div>';
    $('task-list').querySelectorAll('[data-task]').forEach(el=>el.addEventListener('change',()=>{const t=tasks.find(x=>x.id===el.dataset.task);if(t)t.done=el.checked;save();renderHome();renderStats();}));
    $('task-list').querySelectorAll('[data-delete-task]').forEach(el=>el.addEventListener('click',()=>{data.tasks[todayISO()]=tasks.filter(t=>t.id!==el.dataset.deleteTask);save();renderHome();}));
  }
  $('task-form').addEventListener('submit',e=>{e.preventDefault();const text=$('task-input').value.trim();if(!text)return;data.tasks[todayISO()]??=[];data.tasks[todayISO()].push({id:uid(),text,done:false});$('task-input').value='';save();renderHome();});
  function markWorkout(){data.workouts[todayISO()]={completed:true,updatedAt:new Date().toISOString()};save();renderHome();renderCalendar();renderStats();toast('Тренировка отмечена! Отличная работа.');}
  $('mark-workout').addEventListener('click',markWorkout);
  function paintTimer(){ $('timer').textContent=remaining;$('exercise-name').textContent=exercises[exerciseIndex];$('exercise-count').textContent=`Упражнение ${exerciseIndex+1} из ${exercises.length}`;$('workout-progress').style.width=((exerciseIndex+(30-remaining)/30)/12*100)+'%';$('timer-ring').style.background=`conic-gradient(var(--green) ${((30-remaining)/30)*360}deg,#29382d 0deg)`; }
  function stopTimer(){if(timerInterval)clearInterval(timerInterval);timerInterval=null;running=false;$('start-workout').textContent='Продолжить';$('pause-workout').disabled=true;$('skip-workout').disabled=true;}
  function nextExercise(){if(exerciseIndex<exercises.length-1){exerciseIndex++;remaining=30;paintTimer();}else{stopTimer();$('timer').textContent='✓';$('exercise-name').textContent='Зарядка завершена!';$('exercise-count').textContent='Ты молодец — 6 минут для себя';$('workout-progress').style.width='100%';$('workout-status').textContent='Не забудь отметить тренировку выполненной.';$('mark-workout').focus();}}
  $('start-workout').addEventListener('click',()=>{if(exerciseIndex===0&&remaining===30)$('workout-status').textContent='';if(running)return;running=true;$('start-workout').textContent='Идёт…';$('pause-workout').disabled=false;$('skip-workout').disabled=false;timerInterval=setInterval(()=>{remaining--;if(remaining<=0)nextExercise();else paintTimer();},1000);});
  $('pause-workout').addEventListener('click',()=>{stopTimer();$('start-workout').textContent='Продолжить';});
  $('skip-workout').addEventListener('click',nextExercise);
  function balance(){return data.transactions.reduce((s,t)=>s+(t.type==='income'?Number(t.amount):-Number(t.amount)),0);}
  function totals(){return data.transactions.reduce((a,t)=>{a[t.type]+=Number(t.amount);return a;},{income:0,expense:0});}
  document.querySelectorAll('.segment').forEach(b=>b.addEventListener('click',()=>{txType=b.dataset.type;document.querySelectorAll('.segment').forEach(x=>x.classList.toggle('active',x===b));}));
  $('finance-form').addEventListener('submit',e=>{e.preventDefault();const amount=Number($('finance-amount').value);if(!(amount>0))return;data.transactions.unshift({id:uid(),type:txType,amount,category:$('finance-category').value,description:$('finance-description').value.trim(),date:$('finance-date').value||todayISO()});$('finance-amount').value='';$('finance-description').value='';save();renderFinance();renderHome();renderStats();toast('Операция сохранена.');});
  function renderFinance(){
    const t=totals();$('finance-balance').textContent=money(balance());$('finance-income').textContent=money(t.income);$('finance-expense').textContent=money(t.expense);$('finance-count').textContent=data.transactions.length+' записей';
    $('finance-list').innerHTML=data.transactions.length?data.transactions.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(x=>`<div class="finance-row"><div class="finance-icon">${x.type==='income'?'↗':'↘'}</div><div class="finance-detail"><strong>${escapeHtml(x.description||x.category)}</strong><small>${escapeHtml(x.category)} · ${formatDate(x.date)}</small></div><div class="finance-value ${x.type}">${x.type==='income'?'+':'−'}${money(x.amount)}</div><button class="delete-btn" data-delete-tx="${x.id}" aria-label="Удалить">×</button></div>`).join(''):'<div class="empty">Операций пока нет. Добавь первую выше.</div>';
    $('finance-list').querySelectorAll('[data-delete-tx]').forEach(el=>el.addEventListener('click',()=>{if(!confirm('Удалить эту операцию?'))return;data.transactions=data.transactions.filter(t=>t.id!==el.dataset.deleteTx);save();renderFinance();renderHome();renderStats();}));
  }
  function formatDate(s){return new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short'}).format(dateObj(s));}
  function renderCalendar(){
    const y=shownMonth.getFullYear(),m=shownMonth.getMonth();$('month-title').textContent=new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric'}).format(shownMonth);
    const first=new Date(y,m,1),start=(first.getDay()+6)%7,days=new Date(y,m+1,0).getDate();let html=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d=>`<div class="calendar-cell weekday">${d}</div>`).join('');
    for(let i=0;i<start;i++)html+='<div class="calendar-cell"></div>';
    for(let d=1;d<=days;d++){const iso=new Date(y,m,d).toLocaleDateString('en-CA');const cls=['calendar-cell',iso===todayISO()?'today':'',iso===selectedDate?'selected':'',data.workouts[iso]?'worked':'',(data.tasks[iso]||[]).length?'has-task':''].filter(Boolean).join(' ');html+=`<button class="${cls}" data-date="${iso}">${d}</button>`;}
    $('calendar-grid').innerHTML=html;$('calendar-grid').querySelectorAll('[data-date]').forEach(b=>b.addEventListener('click',()=>{selectedDate=b.dataset.date;renderCalendar();}));
    $('selected-date-title').textContent=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'}).format(dateObj(selectedDate));
    const taskList=data.tasks[selectedDate]||[];const parts=[];if(data.workouts[selectedDate])parts.push('✓ Тренировка выполнена');if(taskList.length)parts.push(`${taskList.filter(t=>t.done).length} из ${taskList.length} задач выполнено`);$('selected-date-info').textContent=parts.length?parts.join(' · '):'На эту дату записей пока нет.';
  }
  $('prev-month').addEventListener('click',()=>{shownMonth=new Date(shownMonth.getFullYear(),shownMonth.getMonth()-1,1);renderCalendar();});
  $('next-month').addEventListener('click',()=>{shownMonth=new Date(shownMonth.getFullYear(),shownMonth.getMonth()+1,1);renderCalendar();});
  function renderStats(){
    const workouts=Object.keys(data.workouts);const taskDone=Object.values(data.tasks).flat().filter(t=>t.done).length;const t=totals();
    let streak=0,d=new Date();while(data.workouts[d.toLocaleDateString('en-CA')]){streak++;d.setDate(d.getDate()-1);}
    if(!streak){const yesterday=new Date();yesterday.setDate(yesterday.getDate()-1);if(data.workouts[yesterday.toLocaleDateString('en-CA')]){d=yesterday;while(data.workouts[d.toLocaleDateString('en-CA')]){streak++;d.setDate(d.getDate()-1);}}}
    let active=0;for(let i=0;i<30;i++){const dt=new Date();dt.setDate(dt.getDate()-i);if(data.workouts[dt.toLocaleDateString('en-CA')])active++;}
    $('stat-workouts').textContent=workouts.length;$('stat-streak').textContent=streak;$('stat-percent').textContent=Math.round(active/30*100)+'%';$('stat-tasks').textContent=taskDone;$('stat-income').textContent=money(t.income);$('stat-expense').textContent=money(t.expense);$('stat-net').textContent=money(t.income-t.expense);
    const days=[];for(let i=6;i>=0;i--){const dt=new Date();dt.setDate(dt.getDate()-i);const iso=dt.toLocaleDateString('en-CA');days.push({iso,label:new Intl.DateTimeFormat('ru-RU',{weekday:'short'}).format(dt).slice(0,2),done:!!data.workouts[iso]});}
    $('weekly-chart').innerHTML=days.map(x=>`<div class="bar-day"><div class="bar" style="height:${x.done?'100%':'8%'};opacity:${x.done?1:.25}"></div><small>${x.label}</small></div>`).join('');
  }
  function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  function downloadBackup(){const blob=new Blob([JSON.stringify({app:'MY DAY',version:1,exportedAt:new Date().toISOString(),data},null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='my-day-backup-'+todayISO()+'.json';a.click();URL.revokeObjectURL(a.href);toast('Резервная копия скачана.');}
  $('backup-btn').addEventListener('click',downloadBackup);$('backup-btn-2').addEventListener('click',downloadBackup);
  $('restore-file').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;try{const parsed=JSON.parse(await f.text());if(!parsed.data||!confirm('Заменить текущие данные содержимым резервной копии?'))return;data=normalize(parsed.data);save();renderAll();toast('Данные восстановлены.');}catch(_){toast('Не удалось прочитать файл резервной копии.');}e.target.value='';});
  init();
})();