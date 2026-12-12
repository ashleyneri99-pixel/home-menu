'use strict';

function telegramMenuDays({planner,menu}){
 const {schedule}=planner,days=new Map();
 const at=date=>{
  if(!days.has(date))days.set(date,{meals:[],events:[],batches:[]});
  return days.get(date);
 };
 const dates=new Set(Object.keys(schedule.days));
 if(planner.starter)plan.weeks.forEach((week,w)=>week.days.forEach((_,d)=>dates.add(legacyDate(w,d))));
 for(const date of dates){
  const meals=dayMeals(date,planner,menu).filter(meal=>meal.title).map(meal=>({
   name:meal.name,time:meal.time,title:meal.title,portions:meal.servings||null,
   side:menuSides(meal.options[0]).map(id=>recipeData[id]?.title).filter(Boolean).join(', '),
   location:meal.location||'',cooked:Boolean(schedule.cooked[date+'-'+meal.index])
  }));
  if(meals.length)at(date).meals=meals;
 }
 for(const event of Object.values(schedule.events))at(event.date).events.push(event.title);
 for(const batch of Object.values(schedule.batches))at(batch.date).batches.push(batchTitle(batch)+' · '+batch.count+' шт.');
 return Object.fromEntries(days);
}

function telegramInitData(){
 return window.Telegram?.WebApp?.initData||'';
}

function showTelegramToday(){
 const params=new URLSearchParams(location.search),date=params.get('date');
 if(params.get('view')!=='today')return;
 tab='menu';plannerDate=validDate(date)?date:isoToday();pickedDay=true;
}

function initializeTelegram(){
 if(new URLSearchParams(location.search).get('telegram')!=='1')return;
 showTelegramToday();
 const script=document.createElement('script');
 script.src='https://telegram.org/js/telegram-web-app.js';
 script.onload=()=>{
  if(!telegramInitData())return;
  window.Telegram.WebApp.ready();
  window.Telegram.WebApp.expand();
  if(!cloudSession&&!cloudDialog.open)showCloud();
  else if(cloudDialog.open)paintCloud();
 };
 document.head.append(script);
}

async function telegramRequest(action,values={},uid){
 const headers={apikey:cloudConfig.key,'Content-Type':'application/json'};
 if(uid){
  await freshSession();
  if(cloudSession?.uid!==uid)throw Error('Войди в нужный профиль ещё раз.');
  headers.Authorization='Bearer '+cloudSession.access_token;
 }
 const response=await fetch(cloudConfig.url+'/functions/v1/telegram',{
  method:'POST',headers,body:JSON.stringify({action,...values}),signal:AbortSignal.timeout(15000)
 });
 const data=await response.json().catch(()=>null);
 if(!response.ok){
  if(response.status===404&&action!=='login')throw Error('Telegram ещё не настроен для этого сайта.');
  throw Error(data?.error||'Не удалось связаться с Telegram. Попробуй ещё раз.');
 }
 return data;
}

function telegramSignIn(){
 const status=el('p','muted');status.setAttribute('aria-live','polite');
 const login=btn('Войти через Telegram','action',async()=>{
  login.disabled=true;
  const epoch=sessionEpoch;
  try{
   const session=await telegramRequest('login',{initData:telegramInitData()});
   if(epoch!==sessionEpoch||cloudSession)return;
   setCloudSession(session);
   showTelegramToday();render();
   cloudStatus('Вход через Telegram выполнен');
   cloudDialog.close();
   await syncCloud();
  }catch(error){status.textContent=error.message;}
  finally{login.disabled=false;}
 });
 const block=el('section','row-more');
 block.append(login,status);return block;
}

let telegramProfile,telegramPanel;
function telegramSettings(uid){
 if(telegramProfile===uid&&telegramPanel)return telegramPanel;
 telegramProfile=uid;
 const panel=el('details','row-more'),body=el('div'),status=el('p','muted');
 const actions=el('div','overview-dialog-actions'),zone=el('select');
 const choices=new Map([
  ['Europe/Kaliningrad','Калининград'],['Europe/Moscow','Москва'],['Europe/Samara','Самара'],
  ['Asia/Yekaterinburg','Екатеринбург'],['Asia/Omsk','Омск'],['Asia/Barnaul','Алтайский край'],
  ['Asia/Krasnoyarsk','Красноярск'],['Asia/Irkutsk','Иркутск'],['Asia/Yakutsk','Якутск'],
  ['Asia/Vladivostok','Владивосток'],['Asia/Magadan','Магадан'],['Asia/Kamchatka','Камчатка']
 ]);
 const deviceZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
 if(deviceZone&&!choices.has(deviceZone))choices.set(deviceZone,'Часовой пояс устройства · '+deviceZone);
 for(const [value,title] of choices)option(zone,value,title);
 zone.value='Europe/Moscow';status.setAttribute('aria-live','polite');
 panel.append(el('summary','','Telegram'),body);
 let current={},link='',busy=false,loaded=false;
 function paint(message=''){
  body.replaceChildren(status);
  status.textContent=message||(current.connection?'Подключён '+current.connection.accountLabel:
   current.pending?.accountLabel?'Подтверди подключение '+current.pending.accountLabel+'.':
   current.pending?'Открой ссылку, нажми «Старт» в боте и вернись сюда.':'Подключи профиль, чтобы получать меню командой /today.');
  actions.replaceChildren();
  if(link&&current.pending&&!current.pending.accountLabel){
   const open=el('a','action','Открыть бота в Telegram');open.href=link;open.target='_blank';open.rel='noopener noreferrer';
   actions.append(open);
  }
  if(current.pending?.accountLabel){
   body.append(label('Часовой пояс команды /today',zone));
   actions.append(btn('Подключить этот аккаунт','action',()=>run('confirm',{
    code:current.pending.code,telegramId:current.pending.telegramId,timezone:zone.value
   })));
  }else if(current.connection){
   body.append(label('Часовой пояс команды /today',zone));
   actions.append(btn('Сохранить часовой пояс','action soft',()=>run('timezone',{timezone:zone.value})),
    btn('Отключить Telegram','action soft',()=>run('disconnect')));
  }else if(!current.pending){
   actions.append(btn('Получить ссылку для подключения','action',()=>run('begin')));
  }else if(!link){
   actions.append(btn('Получить новую ссылку','action soft',()=>run('begin')));
  }
  actions.append(btn('Обновить статус','action soft',()=>run('status')));
  body.append(actions);
 }
 async function run(action,values){
  if(busy)return;
  busy=true;
  for(const button of actions.querySelectorAll('button'))button.disabled=true;
  try{
   current=await telegramRequest(action,values,uid);
   if(current.openUrl)link=current.openUrl;
   if(!current.pending)link='';
   if(current.connection?.timezone){
    if(!Array.from(zone.options).some(entry=>entry.value===current.connection.timezone))
     option(zone,current.connection.timezone,current.connection.timezone);
    zone.value=current.connection.timezone;
   }
   if(action==='confirm')scheduleCloud(50);
   paint(action==='disconnect'?'Telegram отключён.':action==='timezone'?'Часовой пояс сохранён.':'');
  }catch(error){paint(error.message);}
  finally{busy=false;}
 }
 panel.addEventListener('toggle',()=>{
  if(!panel.open||loaded)return;
  loaded=true;run('status');
 });
 paint();telegramPanel=panel;return panel;
}
