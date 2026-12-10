'use strict';

const allergenRules={
 'Молочное':/молок|сливк|сметан|кефир|йогурт|творог|сыр|сливочн.*масл|сгущен|пахт|гхи/,
 'Яйца':/яйц|яич|майонез|меланж/,
 'Глютен':/пшениц|мук|хлеб|лаваш|макарон|лапш|вермишел|булк|сухар|манк|перлов|кускус|булгур|толокн|овся|блин|терияки|соев.*соус/,
 'Рыба':/рыб|лосос|семг|горбуш|минта|треск|селед|икр|тунц|скумбр|форел|крабов.*палоч/,
 'Морепродукты':/кревет|кальмар|миди|краб|устриц|осьминог|гребеш/,
 'Орехи':/орех|миндал|фундук|кешью|фисташ|пекан|марципан/,
 'Арахис':/арахис|землян.*орех/,
 'Соя':/соев|соя|тофу|терияки|мисо/,
 'Кунжут':/кунжут|тахин/,
 'Горчица':/горчиц|майонез/,
 'Сельдерей':/сельдерей/
};
const eventCourses=['Закуски','Салаты','Горячее','Гарниры','Десерты','Напитки'];
const eventTemplates={
 newyear:{title:'Новый год',image:'menu-holiday.webp'},
 birthday:{title:'День рождения',image:'menu-hero.webp'},
 valentine:{title:'День святого Валентина',image:'menu-week.webp'},
 picnic:{title:'Пикник',image:'menu-week.webp'},
 guests:{title:'Вечер с друзьями',image:'menu-holiday.webp'},
 custom:{title:'Свой праздник',image:'menu-holiday.webp'}
};
let openEventId='';
function sanitizedPreferences(input){
 const list=Array.isArray(input?.allergies)?input.allergies:[];
 const times=['09:00','13:00','19:00'].map((fallback,i)=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input?.times?.[i])?input.times[i]:fallback);
 return {theme:input?.theme==='dark'?'dark':'light',allergies:[...new Set(list.map(x=>safeText(x,65)).filter(Boolean))].slice(0,30),times};
}
function recipeAllowed(recipe){
 if(!recipe)return false;
 const excluded=prepState.schedule.preferences.allergies;
 if(!excluded.length)return true;
 if(!recipe.ingredients?.length)return false;
 const text=normalizedName([recipe.title,...recipe.ingredients].join(' '));
 return excluded.every(name=>Object.hasOwn(allergenRules,name)?!allergenRules[name].test(text):!text.includes(normalizedName(name)));
}
function applyTheme(){
 document.documentElement.dataset.theme=prepState.schedule.preferences.theme;
}
function editPreferences(trigger){
 const policy=prepState.schedule.preferences;
 const theme=el('select');option(theme,'light','Светлая');option(theme,'dark','Тёмная');theme.value=policy.theme;
 const checks=el('div','allergen-grid'),chosen=[];
 for(const name of Object.keys(allergenRules)){
  const check=el('input');check.type='checkbox';check.checked=policy.allergies.includes(name);
  checks.append(label(name,check));chosen.push([name,check]);
 }
 const custom=el('textarea');custom.rows=2;custom.maxLength=800;
 custom.value=policy.allergies.filter(x=>!Object.hasOwn(allergenRules,x)).join(', ');
 plannerForm('Тема и аллергии',[label('Цветовая тема',theme),el('h4','','Исключить из подбора'),checks,label('Другие продукты через запятую',custom),
  el('p','muted','Подбор проверяет состав в карточке. Для покупных продуктов сверяй состав на упаковке.')],()=>{
  const values=chosen.filter(([,check])=>check.checked).map(([name])=>name);
  values.push(...custom.value.split(/[,\n]/).map(s=>s.trim()).filter(Boolean));
  prepState.schedule.preferences=sanitizedPreferences({...policy,theme:theme.value,allergies:values});applyTheme();
 },trigger);
}
function editMealTimes(trigger){
 const fields=prepState.schedule.preferences.times.map(t=>plannerInput('time',t));
 plannerForm('Время приёмов пищи',fields.map((field,i)=>label(mealNames[i],field)),()=>{
  prepState.schedule.preferences.times=fields.map(field=>field.value);
 },trigger);
}
function profileSettings(){
 const block=el('section','profile-settings'),family=prepState.schedule.family,p=prepState.schedule.preferences;
 const familyButton=btn('Состав семьи','action soft',()=>editFamily(familyButton),'person');
 const preferences=btn('Тема и аллергии','action soft',()=>editPreferences(preferences),'recipes');
 block.append(el('h4','','Настройки'),el('p','muted',family.people+' чел. · детей: '+family.children+' · '+(p.theme==='dark'?'тёмная тема':'светлая тема')));
 const times=btn('Время еды','action soft',()=>editMealTimes(times),'calendar');
 const actions=el('div','planner-actions');actions.append(familyButton,preferences,times);block.append(actions);
 return block;
}
function openMore(trigger){
 const dialog=el('dialog','overview-dialog app-more-dialog'),heading=el('h3','','Ещё'),list=el('div','more-list');
 const actions=[['Меню по датам','calendar',()=>switchTab('timeline',true)],['Праздники и посиделки','gift',()=>switchTab('events',true)],
  ['Что приготовить сейчас','bowl',()=>switchTab('cook',true)],['Запасы дома','save',()=>openInventory('home')]];
 if(useStarterMenu())actions.push(['Исходное меню','calendar',()=>switchTab('overview',true)]);
 for(const [name,svg,action] of actions){
  const link=btn(name,'more-link',()=>{dialog.close();action();},svg);link.setAttribute('aria-label',name);list.append(link);
 }
 dialog.setAttribute('aria-label','Ещё');
 dialog.append(heading,list,btn('Закрыть','action soft',()=>dialog.close()));
 document.body.append(dialog);dialog.addEventListener('close',()=>{dialog.remove();if(trigger.isConnected)trigger.focus();});
 dialog.showModal();
}
function pickRecipe({title,category='',initial='',save,trigger,remove,servings}){
 const dialog=el('dialog','overview-dialog recipe-picker'),head=el('header','picker-header'),body=el('div','picker-body');
 const carousel=el('div','picker-categories'),result=el('div','picker-result');
 const search=el('input','search');search.type='search';search.placeholder='Найти в категории';search.setAttribute('aria-label','Поиск в категории');
 const addControls=el('div','planner-actions');
 const quantity=Number.isInteger(servings)?plannerInput('number',servings,1,60):null;
 if(quantity)addControls.append(label('Порций',quantity));
 if(remove)addControls.append(btn('Убрать блюдо','action soft',()=>{dialog.close();remove();}));
 const close=btn('×','recipe-close',()=>dialog.close());close.setAttribute('aria-label','Закрыть выбор рецепта');
 head.append(el('h3','',title),close);
 dialog.setAttribute('aria-label',title);
 const categories=[...dishTypes,'Избранное','Мои рецепты','Все рецепты'];
 function populate(){
  result.replaceChildren();if(!category)return;
  const needle=normalizedName(search.value),list=el('div','picker-grid');
  const matches=Object.values(recipeData).filter(r=>recipeAllowed(r)&&normalizedName(r.title).includes(needle)&&
   (category==='Все рецепты'||category==='Избранное'&&prepState.schedule.favorites[r.id]||category==='Мои рецепты'&&r.userRecipe||categoriesFor(r).includes(category)));
  for(const r of matches){
   const b=btn('','picker-choice',()=>{
    if(quantity&&!quantity.reportValidity())return;
    dialog.close();save(r,quantity?Number(quantity.value):null);
   });
   const thumb=el('span','picker-photo'),image=catalogImage(r.id);
   thumb.append(image||icon('bowl'));b.append(thumb,el('span','',r.title));list.append(b);
  }
  if(!list.children.length)result.append(el('p','notice','Подходящих рецептов нет. Попробуй другую категорию.'));
  else result.append(list);
 }
 for(const name of categories){
  const button=btn(name,'chip',()=>{
   category=name;search.hidden=false;search.value='';
   for(const node of carousel.children)node.setAttribute('aria-pressed',String(node===button));
   populate();
  });
  button.setAttribute('aria-pressed',String(name===category));carousel.append(button);
 }
 search.hidden=!category;search.addEventListener('input',populate);
 if(initial&&recipeData[initial])body.append(el('p','muted','Сейчас: '+recipeData[initial].title));
 body.append(carousel,search,addControls,result);
 if(!category)result.append(el('p','muted','Выбери категорию, чтобы увидеть блюда.'));
 else populate();
 dialog.append(head,body);document.body.append(dialog);
 dialog.addEventListener('close',()=>{dialog.remove();if(trigger?.isConnected)trigger.focus();});
 dialog.showModal();
}
function setDailyMeal(date,index,recipe,servings){
 if(prepState.schedule.cooked[date+'-'+index])return;
 const day=prepState.schedule.days[date]??={};
 day[index]=recipe?{id:recipe.id,portions:servings}:null;saveSchedule();
}
function changeDailyPortions(date,meal,n){
 if(!meal.title||meal.festive||prepState.schedule.cooked[date+'-'+meal.index])return;
 if(meal.personal){
  const entry=prepState.schedule.days[date][meal.index];entry.portions=n;
 }else if(meal.key){
  const existing=menuAt(meal.key);setMeal(meal.key,{...existing,portions:n});
 }else return;
 saveSchedule();
}
function dailySnacks(){
 const block=el('section','sheet planner-summary day-snacks');
 block.append(el('h3','','Закуски и перекусы'));
 const row=el('div','planner-actions');
 const candidates=Object.values(recipeData).filter(r=>recipeAllowed(r)&&(categoriesFor(r).includes('Закуски')||['curd','veg-sticks','cabbage-salad'].includes(r.id)));
 const ids=['chicken-toast','veg-sticks','curd'];candidates.sort((a,b)=>Number(ids.includes(b.id))-Number(ids.includes(a.id)));
 for(const r of candidates.slice(0,3))row.append(recipeButton(r.title,[optionFor(r.id)],'action soft'));
 if(!row.children.length)row.append(el('p','muted','Пока нет вариантов под выбранные ограничения.'));
 block.append(row);return block;
}
function eventHero(title,image,caption){
 const hero=el('header','occasion-hero'),photo=el('img'),copy=el('div');
 photo.src=image;photo.alt='';
 copy.append(el('h2','',title));if(caption)copy.append(el('p','',caption));
 hero.append(photo,copy);return hero;
}
function guessCourse(recipe){
 const categories=recipe?categoriesFor(recipe):[];
 for(const course of ['Салаты','Закуски','Гарниры','Десерты'])if(categories.includes(course))return course;
 return /напит|сок|чай|компот/.test(recipe?.title?.toLowerCase()||'')?'Напитки':'Горячее';
}
function eventDraft(id,template,trigger){
 const current=prepState.schedule.events[id],initial=eventTemplates[template]||eventTemplates.custom;
 const today=isoToday(),annual={newyear:'12-31',valentine:'02-14'}[template];
 const next=annual?(Number(today.slice(0,4))+Number(today.slice(5)>annual))+'-'+annual:today;
 const name=plannerInput('text',current?.title||(template==='custom'?'':initial.title)),date=plannerInput('date',current?.date||next);
 const guests=plannerInput('number',current?.guests||prepState.schedule.family.people,1,60);name.maxLength=80;
 plannerForm(current?'Изменить праздник':'Новый праздник',[label('Название',name),label('Дата',date),label('Гостей',guests)],()=>{
  const title=name.value.trim();if(!title||!validDate(date.value))return 'Укажи название и дату.';
  const count=Number(guests.value);
  const event={title,date:date.value,guests:count,dishes:{},courses:{},template};
  if(current){
   event.courses={...current.courses};
   for(const [key,n] of Object.entries(current.dishes))event.dishes[key]=n===current.guests?count:n;
  }
  openEventId=id||crypto.randomUUID();
  prepState.schedule.events[openEventId]=event;tab='event';
 },trigger);
}
function suggestEventTable(event){
 const options={
  'Закуски':['chicken-toast','fish-toast','plate'],
  'Салаты':['vinegret','holiday-funchoza','cabbage-salad','mimosa'],
  'Горячее':['roast','zucchini','peppers','fish'],
  'Гарниры':['side-mash','side-roast'],
  'Десерты':['event-apples'],
  'Напитки':['drinks']
 };
 for(const [course,ids] of Object.entries(options)){
  if(Object.keys(event.dishes).some(id=>(event.courses[id]||guessCourse(recipeData[id]))===course))continue;
  const id=ids.find(key=>recipeAllowed(recipeData[key]));
  if(id){event.dishes[id]=event.guests;event.courses[id]=course;}
 }
 saveSchedule();
}
function renderOccasions(){
 app.append(eventHero('Праздники и посиделки','menu-holiday.webp','Собери стол к нужной дате и посчитай продукты.'));
 const presets=el('div','occasion-templates');
 if(useStarterMenu()){
  presets.append(btn('Новый год','action soft',()=>switchTab('holiday',true),'gift'));
 }
 for(const [id,t] of Object.entries(eventTemplates)){
  if(id==='newyear'&&useStarterMenu())continue;
  const b=btn(t.title,'action soft',()=>eventDraft(null,id,b),'gift');presets.append(b);
 }
 app.append(presets);
 const list=el('div','planner-list');
 for(const [id,event] of Object.entries(prepState.schedule.events).sort(([,a],[,b])=>a.date.localeCompare(b.date))){
  const card=el('article','sheet planner-entry');card.append(el('h3','',event.title),el('p','muted',displayDate(event.date)+' · гостей: '+event.guests),
   btn('Открыть стол','action',()=>{openEventId=id;switchTab('event',true);}));
  list.append(card);
 }
 app.append(list);
}
function renderOccasion(){
 const event=prepState.schedule.events[openEventId];if(!event){renderOccasions();return;}
 app.append(eventHero(event.title,(eventTemplates[event.template]||eventTemplates.custom).image,displayDate(event.date)+' · гостей: '+event.guests));
 const actions=el('div','planner-actions occasion-templates'),edit=btn('Настроить праздник','action soft',()=>eventDraft(openEventId,event.template,edit));
 actions.append(btn('К праздникам','action soft',()=>switchTab('events',true)),btn('Предложить праздничный стол','action',()=>suggestEventTable(event)),edit);
 app.append(actions);
 const columns=el('div','occasion-courses');
 for(const course of eventCourses){
  const card=el('section','sheet occasion-course');card.append(el('h3','',course));
  for(const [id,n] of Object.entries(event.dishes)){
   const r=recipeData[id];if(!r||(event.courses[id]||guessCourse(r))!==course)continue;
   const line=el('div','occasion-dish'),adjust=el('div','planner-actions');
   adjust.append(btn('−','icon-step',()=>{event.dishes[id]=Math.max(1,n-1);saveSchedule();}),
    el('span','muted',n+' порц.'),
    btn('+','icon-step',()=>{event.dishes[id]=Math.min(60,n+1);saveSchedule();}),
    btn('Убрать','planner-text-button',()=>{delete event.dishes[id];delete event.courses[id];saveSchedule();}));
   line.append(recipeButton(r.title,[optionFor(id)]),adjust);
   if(ingredientCoverage(id)!=='full'&&!privateRecipe(id))line.append(el('small','muted',ingredientCoverage(id)==='partial'?'Проверь количества по рецепту.':'Добавь продукты вручную.'));
   card.append(line);
  }
  const add=btn('Добавить блюдо','action soft',()=>pickRecipe({title:'Выбрать блюдо',category:course==='Горячее'?'Ужин':course,servings:event.guests,trigger:add,
   save:(r,count)=>{event.dishes[r.id]=count;event.courses[r.id]=course;saveSchedule();}}),'plus');
  card.append(add);columns.append(card);
 }
 app.append(columns);
 const footer=el('div','planner-actions occasion-templates');
 const remove=btn('Удалить событие','action soft',()=>plannerForm('Удалить событие?',[el('p','','Блюда события исчезнут из списка покупок.')],()=>{delete prepState.schedule.events[openEventId];openEventId='';tab='events';},remove));
 footer.append(btn('К закупкам на эту дату','action',()=>openRangeShopping(event.date,event.date)),remove);app.append(footer);
}
function portionStepper(date,meal){
 const group=el('div','portion-stepper'),locked=Boolean(prepState.schedule.cooked[date+'-'+meal.index]);
 group.setAttribute('aria-label','Порции · '+meal.name);
 for(const [delta,text,label] of [[-1,'−','Уменьшить порции'],[0,String(meal.servings)+' порц.',''],[1,'+','Увеличить порции']]){
  if(!delta){group.append(el('span','',text));continue;}
  const button=btn(text,'icon-step',()=>{
   changeDailyPortions(date,meal,meal.servings+delta);
   app.querySelector('[data-portion-focus="'+meal.index+':'+delta+'"]:not(:disabled)')?.focus({preventScroll:true});
  });
  button.dataset.portionFocus=meal.index+':'+delta;button.setAttribute('aria-label',label+' · '+meal.name);
  button.disabled=locked||meal.servings+delta<1||meal.servings+delta>60;group.append(button);
 }
 return group;
}
function freezerSummary(){
 const summary=el('section','sheet freezer-summary'),total=new Map(),items=el('div','picker-categories');
 for(const {name,count} of freezerEntries())total.set(name,(total.get(name)||0)+count);
 summary.append(el('h3','','В морозилке'));
 for(const [name,count] of total)items.append(el('span','freezer-pill',name+' · '+count+' шт.'));
 if(!total.size)summary.append(el('p','muted','Готовых заготовок пока нет.'));
 else summary.append(items);
 return summary;
}
