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
 birthday:{title:'День рождения',image:'occasion-birthday.webp'},
 valentine:{title:'День святого Валентина',image:'occasion-valentine.webp'},
 picnic:{title:'Пикник',image:'occasion-picnic.webp'},
 guests:{title:'Вечер с друзьями',image:'occasion-friends.webp'},
 custom:{title:'Свой праздник',image:'occasion-friends.webp'}
};
let openEventId='';
const mealTimePattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const extraMealTypes={snack:'Перекус',supper:'Второй ужин'};
const secondBreakfastId='breakfast-late';
const breakfastDefaults={early:'07:30',late:'11:00',weekend:'11:00'};
function extraMealId(id){return typeof id==='string'&&/^extra-[0-9a-f-]{36}$/.test(id);}
function validMealSlot(id){return /^[012]$/.test(String(id))||id===secondBreakfastId||extraMealId(id);}
function sanitizedPreferences(input){
 const list=Array.isArray(input?.allergies)?input.allergies:[];
 const times=['09:00','13:00','19:00'].map((fallback,i)=>mealTimePattern.test(input?.times?.[i])?input.times[i]:fallback);
 const breakfast={split:input?.breakfast?.split===true};
 for(const [key,fallback] of Object.entries(breakfastDefaults)){
  breakfast[key]=mealTimePattern.test(input?.breakfast?.[key])?input.breakfast[key]:fallback;
 }
 const extraMeals=[],seen=new Set();
 for(const meal of Array.isArray(input?.extraMeals)?input.extraMeals.slice(0,8):[]){
  if(!extraMealId(meal?.id)||seen.has(meal.id)||!Object.hasOwn(extraMealTypes,meal.type)||!mealTimePattern.test(meal.time))continue;
  seen.add(meal.id);extraMeals.push({id:meal.id,type:meal.type,time:meal.time,title:safeText(meal.title,35)||extraMealTypes[meal.type]});
 }
 return {theme:input?.theme==='dark'?'dark':'light',allergies:[...new Set(list.map(x=>safeText(x,65)).filter(Boolean))].slice(0,30),times,extraMeals,breakfast,
  lunchLocation:input?.lunchLocation==='away'?'away':'home'};
}
function mealSlots(date=plannerDate||isoToday()){
 const {times,extraMeals,lunchLocation,breakfast}=prepState.schedule.preferences;
 const primary=mealNames.map((name,index)=>({index,name,time:times[index],icon:['sun','bowl','moon'][index],location:index===1?(lunchLocation==='away'?'С собой':'Дома'):''}));
 if(breakfast.split){
  const weekend=[0,6].includes(new Date(date+'T12:00:00Z').getUTCDay());
  primary[0].time=weekend?breakfast.weekend:breakfast.early;
  if(!weekend){
   Object.assign(primary[0],{name:'Завтрак мужа',portions:1});
   primary.push({index:secondBreakfastId,name:'Мой завтрак',time:breakfast.late,icon:'sun',portions:1,type:'breakfast'});
  }
 }
 return [...primary,...extraMeals.map(meal=>({index:meal.id,name:meal.title,time:meal.time,icon:meal.type==='supper'?'moon':'bowl',type:meal.type}))]
  .sort((a,b)=>a.time.localeCompare(b.time));
}
function recipeAllowed(recipe){
 if(!recipe||prepState.schedule.blockedRecipes[recipe.id])return false;
 const excluded=prepState.schedule.preferences.allergies;
 if(!excluded.length)return true;
 if(!recipe.ingredients?.length)return false;
 const text=normalizedName([recipe.title,...recipe.ingredients].join(' '));
 return excluded.every(name=>Object.hasOwn(allergenRules,name)?!allergenRules[name].test(text):!text.includes(normalizedName(name)));
}
function applyTheme(){
 document.documentElement.dataset.theme=prepState.schedule.preferences.theme;
}
function editAllergies(trigger){
 const policy=prepState.schedule.preferences;
 const checks=el('div','allergen-grid'),chosen=[];
 for(const name of Object.keys(allergenRules)){
  const check=el('input');check.type='checkbox';check.checked=policy.allergies.includes(name);
  checks.append(label(name,check));chosen.push([name,check]);
 }
 const custom=el('textarea');custom.rows=2;custom.maxLength=800;
 custom.value=policy.allergies.filter(x=>!Object.hasOwn(allergenRules,x)).join(', ');
 plannerForm('Аллергии',[el('h4','','Исключить из подбора'),checks,label('Другие продукты через запятую',custom),
  el('p','muted','Подбор проверяет состав в карточке. Для покупных продуктов сверяй состав на упаковке.')],()=>{
  const values=chosen.filter(([,check])=>check.checked).map(([name])=>name);
  values.push(...custom.value.split(/[,\n]/).map(s=>s.trim()).filter(Boolean));
  prepState.schedule.preferences=sanitizedPreferences({...prepState.schedule.preferences,allergies:values});
 },trigger);
}
function editMealTimes(trigger){
 const policy=prepState.schedule.preferences,fields=policy.times.map(t=>plannerInput('time',t));
 const lunch=el('select');option(lunch,'home','Дома');option(lunch,'away','С собой');lunch.value=policy.lunchLocation;
 const list=el('div','extras-schedule'),buttons=el('div','planner-actions'),rows=[];
 const split=el('input');split.type='checkbox';split.checked=policy.breakfast.split;
 const breakfastFields=el('div','breakfast-times');
 const early=plannerInput('time',policy.breakfast.early),late=plannerInput('time',policy.breakfast.late),weekend=plannerInput('time',policy.breakfast.weekend);
 breakfastFields.append(label('Муж в будни',early),label('Я в будни',late),label('Вместе в выходные',weekend));
 const common=label('Завтрак',fields[0]);
 function paintBreakfast(){
  breakfastFields.hidden=!split.checked;
  for(const field of [early,late,weekend])field.disabled=!split.checked;
  common.hidden=split.checked;fields[0].disabled=split.checked;
 }
 function fillSupper(){
  if(!rows.some(({meal})=>meal.type==='supper')){
   appendSlot({id:'extra-'+crypto.randomUUID(),title:extraMealTypes.supper,time:'20:30',type:'supper'});
  }
 }
 split.addEventListener('change',()=>{if(split.checked)fillSupper();paintBreakfast();});
 function appendSlot(meal){
  if(rows.length>=8)return;
  const row=el('div','extra-meal-edit'),name=plannerInput('text',meal.title),time=plannerInput('time',meal.time);
  name.maxLength=35;
  const entry={meal,name,time};rows.push(entry);
  row.append(label('Название',name),label('Время',time),btn('Убрать','action soft',()=>{
   rows.splice(rows.indexOf(entry),1);row.remove();refresh();
  }));
  list.append(row);refresh();
 }
 function refresh(){for(const button of buttons.children)button.disabled=rows.length>=8;}
 for(const [type,title] of Object.entries(extraMealTypes)){
  buttons.append(btn(type==='supper'?'+ Второй ужин':'+ Перекус','action soft',()=>appendSlot({id:'extra-'+crypto.randomUUID(),type,time:type==='snack'?'16:00':'20:30',title})));
 }
 for(const meal of policy.extraMeals)appendSlot(meal);
 paintBreakfast();
 const splitLabel=label('Раздельные завтраки в будни',split);splitLabel.className='breakfast-split-label';
 plannerForm('Время приёмов пищи',[splitLabel,common,breakfastFields,label('Обед',fields[1]),label('Ужин',fields[2]),label('Обед где?',lunch),
  el('h4','','Дополнительные приёмы пищи'),list,buttons],()=>{
  prepState.schedule.preferences=sanitizedPreferences({...prepState.schedule.preferences,times:fields.map(field=>field.value),lunchLocation:lunch.value,
   breakfast:{split:split.checked,early:early.value,late:late.value,weekend:weekend.value},
   extraMeals:rows.map(({meal,name,time})=>({...meal,title:name.value,time:time.value}))});
 },trigger);
}
function profileSettings(){
 const block=el('section','profile-settings'),family=prepState.schedule.family;
 const familyButton=btn('Состав семьи','action soft',()=>editFamily(familyButton),'person');
 const allergies=btn('Аллергии','action soft',()=>editAllergies(allergies),'recipes');
 block.append(el('h4','','Настройки'),el('p','muted',family.people+' чел. · детей: '+family.children));
 const times=btn('Время еды','action soft',()=>editMealTimes(times),'calendar');
 const actions=el('div','planner-actions');actions.append(familyButton,allergies,times);
 const theme=el('input','theme-toggle');theme.type='checkbox';theme.setAttribute('role','switch');
 theme.checked=prepState.schedule.preferences.theme==='dark';
 theme.addEventListener('change',()=>{
  prepState.schedule.preferences.theme=theme.checked?'dark':'light';
  applyTheme();persist();
 });
 const themeRow=label('Тёмная тема',theme);themeRow.className='profile-theme-row';
 block.append(actions,themeRow);return block;
}
function openMore(trigger){
 const dialog=el('dialog','overview-dialog app-more-dialog'),heading=el('h3','','Ещё'),list=el('div','more-list');
 const actions=[['Меню по датам','calendar',()=>switchTab('timeline',true)],['Праздники и посиделки','gift',()=>switchTab('events',true)],
  ['Что приготовить сейчас','bowl',()=>switchTab('cook',true)],['Запасы дома','save',()=>openInventory('home')],
  ['Сроки и условия хранения','prep',()=>{switchTab('storage',true);app.querySelector('h1')?.focus({preventScroll:true});}]];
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
  const existing={...menuAt(meal.key),portions:n};
  if(meal.portions)editedMenu[meal.key]=existing;
  else setMeal(meal.key,existing);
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
function openOccasion(id){
 openEventId=id;switchTab('event',true);
}
function renderOccasions(){
 app.append(eventHero('Праздники и посиделки','menu-holiday.webp','Собери стол к нужной дате и посчитай продукты.'));
 const presets=el('div','occasion-preset-grid'),today=isoToday();
 const entries=Object.entries(prepState.schedule.events).sort(([,a],[,b])=>a.date.localeCompare(b.date));
 for(const [id,t] of Object.entries(eventTemplates)){
  const matches=id==='custom'?[]:entries.filter(([,event])=>event.template===id);
  const existing=matches.find(([,event])=>event.date>=today)||matches.at(-1);
  const card=btn('','occasion-preset',()=>{
   if(id==='newyear'&&useStarterMenu()){switchTab('holiday',true);return;}
   if(existing){openOccasion(existing[0]);return;}
   eventDraft(null,id,card);
  });
  const image=el('img');image.src=t.image;image.alt='';image.loading='lazy';
  card.append(image,el('strong','',t.title));presets.append(card);
 }
 app.append(presets);
 if(!entries.length)return;
 const list=el('div','occasion-event-list');
 app.append(el('h3','prep-section-title','Мои праздники'),list);
 for(const [id,event] of entries){
  const card=el('article','sheet occasion-event-item'),photo=el('img'),copy=el('div');
  photo.src=(eventTemplates[event.template]||eventTemplates.custom).image;photo.alt='';photo.loading='lazy';
  copy.append(el('h3','',event.title),el('p','muted',displayDate(event.date)+' · гостей: '+event.guests),
   btn('Открыть стол','action soft',()=>openOccasion(id)));
  card.append(photo,copy);list.append(card);
 }
}
function renderOccasion(){
 const event=prepState.schedule.events[openEventId];if(!event){renderOccasions();return;}
 app.append(eventHero(event.title,(eventTemplates[event.template]||eventTemplates.custom).image,displayDate(event.date)+' · гостей: '+event.guests));
 const actions=el('div','planner-actions occasion-templates'),edit=btn('Настроить праздник','action soft',()=>eventDraft(openEventId,event.template,edit));
 const another=btn('Создать ещё','action soft',()=>eventDraft(null,event.template,another),'plus');
 actions.append(btn('К праздникам','action soft',()=>switchTab('events',true)),btn('Предложить праздничный стол','action',()=>suggestEventTable(event)),edit,another);
 app.append(actions);
 const columns=el('div','occasion-courses');
 for(const course of eventCourses){
  const section=el('section','occasion-course'),header=el('header','occasion-course-heading'),gallery=el('div','occasion-dish-grid');
  const add=btn('Добавить блюдо','action soft',()=>pickRecipe({title:'Выбрать блюдо',category:course==='Горячее'?'Ужин':course,servings:event.guests,trigger:add,
   save:(r,count)=>{event.dishes[r.id]=count;event.courses[r.id]=course;saveSchedule();}}),'plus');
  add.setAttribute('aria-label','Добавить блюдо: '+course);
  header.append(el('h3','',course),add);section.append(header);
  for(const [id,n] of Object.entries(event.dishes)){
   const r=recipeData[id];if(!r||(event.courses[id]||guessCourse(r))!==course)continue;
   const line=el('article','sheet occasion-dish'),copy=el('div','occasion-dish-copy'),adjust=el('div','planner-actions');
   const minus=btn('−','icon-step',()=>{event.dishes[id]=n-1;saveSchedule();});
   const plus=btn('+','icon-step',()=>{event.dishes[id]=n+1;saveSchedule();});
   minus.disabled=n<=1;plus.disabled=n>=60;
   minus.setAttribute('aria-label','Уменьшить порции: '+r.title);plus.setAttribute('aria-label','Увеличить порции: '+r.title);
   adjust.append(minus,el('span','muted',n+' порц.'),plus,btn('Убрать','planner-text-button',()=>{delete event.dishes[id];delete event.courses[id];saveSchedule();}));
   line.append(catalogImage(id));copy.append(recipeButton(r.title,[optionFor(id)]),adjust);
   if(ingredientCoverage(id)!=='full'&&!privateRecipe(id))copy.append(el('small','muted',ingredientCoverage(id)==='partial'?'Проверь количества по рецепту.':'Добавь продукты вручную.'));
   line.append(copy);gallery.append(line);
  }
  if(gallery.children.length)section.append(gallery);
  columns.append(section);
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
