'use strict';

const periods=[['1','День'],['7','Неделя'],['month','Месяц']];
const mealPools=[
 ['omelet','eggs','curd','chicken-toast','fish-toast','potato-fritters','curd-pancakes'],
 ['borsch','meatball-soup','cheese-soup','cabbage-soup','chicken-soup','bean-stew','okroshka'],
 ['pasta','plov','pork-stew','rice-chicken','fish','goulash','lavash','tefteli','manty','funchoza','roast','curry']
];
const plannedGroup={id:'planned',title:'По моему плану',when:'Меню, события и заготовки',items:[]};
const scheduledDemand=new Map(),extraProducts=new Map();
let plannerDate='',shoppingThrough='',timelinePeriod='7';
let pickedDay=false,calendarProfile;
const longDate=new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
const shortDate=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'});
const weekLabel=new Intl.DateTimeFormat('ru-RU',{weekday:'short',timeZone:'UTC'});
const dateHeading=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'});
const normalizedName=name=>name.trim().toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s+/g,' ');

function validDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const date=new Date(value+'T12:00:00Z');
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
function shiftDate(date,days){
 const next=new Date(date+'T12:00:00Z');next.setUTCDate(next.getUTCDate()+days);
 return next.toISOString().slice(0,10);
}
function displayDate(date,compact=false){return (compact?shortDate:longDate).format(new Date(date+'T12:00:00Z'));}
function rangeDays(date,range){
 if(range!=='month')return Number(range);
 const [year,month,day]=date.split('-').map(Number);
 const lastDayOfNextMonth=new Date(Date.UTC(year,month+1,0)).getUTCDate();
 const end=new Date(Date.UTC(year,month,Math.min(day,lastDayOfNextMonth)));
 return (end-new Date(date+'T00:00:00Z'))/86400000;
}
const integer=(n,max)=>Number.isInteger(n)&&n>=1&&n<=max;
const safeText=(text,size)=>typeof text==='string'?text.trim().slice(0,size):'';
const recipeExists=id=>typeof id==='string'&&(Object.hasOwn(recipeData,id)||bookedRecipeId(id));
const validRecordId=id=>/^[a-z0-9-]{8,40}$/.test(id);

function safeSchedule(input){
 const days={},events={},batches={},products={};
 for(const [date,slots] of Object.entries(input?.days||{}).slice(0,500)){
  if(!validDate(date)||!slots||typeof slots!=='object')continue;
  const day={};
  for(let i=0;i<3;i++){
   const recipe=slots[i];
   if(recipe===null)day[i]=null;
   else if(recipeExists(recipe?.id)&&integer(recipe.portions,60))day[i]={id:recipe.id,portions:recipe.portions};
  }
  if(Object.keys(day).length)days[date]=day;
 }
 for(const [id,event] of Object.entries(input?.events||{}).slice(0,120)){
  const title=safeText(event?.title,80);
  if(!validRecordId(id)||!title||!validDate(event.date)||!integer(event.guests,60))continue;
  const dishes=Object.fromEntries(Object.entries(event.dishes||{}).filter(([recipe,n])=>recipeExists(recipe)&&integer(n,60)).slice(0,40));
  events[id]={title,date:event.date,guests:event.guests,dishes};
 }
 const presets=freezerPresets();
 for(const [id,batch] of Object.entries(input?.batches||{}).slice(0,240)){
  if(!validRecordId(id)||!validDate(batch?.date)||!integer(batch.count,500))continue;
  const batchData={date:batch.date,count:batch.count,recipe:batch.recipe,done:batch.done===true};
  if(Object.hasOwn(presets,batch.recipe)){batches[id]=batchData;continue;}
  if(batch.recipe!=='custom'||!Array.isArray(batch.ingredients))continue;
  const title=safeText(batch.title,80);
  const ingredients=batch.ingredients.slice(0,30).map(i=>({name:safeText(i?.name,70),unit:i?.unit,amount:i?.amount})).filter(i=>i.name&&Object.hasOwn(unitLabels,i.unit)&&Number.isFinite(i.amount)&&i.amount>0&&i.amount<=1e5);
  if(title&&ingredients.length)batches[id]={...batchData,title,ingredients};
 }
 for(const [id,p] of Object.entries(input?.products||{}).slice(0,240)){
  const name=safeText(p?.name,70);
  if(validRecordId(id)&&name&&validDate(p.date)&&Object.hasOwn(unitLabels,p.unit)&&Number.isFinite(p.amount)&&p.amount>0&&p.amount<=1e5)products[id]={name,date:p.date,unit:p.unit,amount:p.amount};
 }
 return {days,events,batches,products};
}
function freezerPresets(){
 return Object.fromEntries([
  ['pelmeni',{title:'Пельмени',products:{'bulk-4':.0125,'bulk-20':.0125,'bulk-14':.0025,'w1-2':.025}}],
  ...prepBatches.filter(b=>!Object.hasOwn(holidayBatchRates,b[0])).map(b=>[b[0],{title:b[1],products:Object.fromEntries(Object.keys(b[5]).map(id=>[id,batchIngredientPerPiece(b,id)]))}])
 ]);
}
function purchaseProduct(name,unit){
 const same=normalizedName(name);
 const known=entries.find(i=>!i.id.startsWith('planned-')&&normalizedName(i.name)===same&&quantity(i).unit&&unitConversion(1,unit,quantity(i).unit)!==null);
 if(known)return known;
 const category=['кг','г'].includes(unit)?'г':['л','мл'].includes(unit)?'мл':unit;
 const id='planned-'+Array.from(same+'|'+category,c=>c.codePointAt(0).toString(36)).join('-');
 if(!extraProducts.has(id))extraProducts.set(id,{id,name,plan:'0 '+category,cat:'Продукты по плану'});
 return extraProducts.get(id);
}
function addScheduled(item,amount,date){
 if(!item||!Number.isFinite(amount)||amount<=0)return;
 const entry=scheduledDemand.get(item.id)||{item,amount:0,dates:new Set(),daily:new Map()};
 entry.amount+=amount;entry.dates.add(date);entry.daily.set(date,(entry.daily.get(date)||0)+amount);scheduledDemand.set(item.id,entry);
}
function scheduledAmount(id){
 const entry=scheduledDemand.get(id);
 if(!entry)return 0;
 if(tab!=='shop'||selected!=='planned'||!shoppingThrough)return entry.amount;
 return [...entry.daily].reduce((total,[day,n])=>day<=shoppingThrough?total+n:total,0);
}
function plannedIngredients(id){
 const batch=prepBatches.find(b=>b[4]===id&&!Object.hasOwn(holidayBatchRates,b[0]));
 if(batch){
  const count=prepMenuUse[id]?.[1]||batch[3];
  return Object.fromEntries(Object.keys(batch[5]).map(key=>[key,batchIngredientPerPiece(batch,key)*count]));
 }
 if(id==='meatball-soup'){
  const meatballs=prepBatches.find(batch=>batch[0]==='balls');
  return {...portionAmounts[id],...Object.fromEntries(Object.keys(meatballs[5]).map(key=>[key,batchIngredientPerPiece(meatballs,key)*4]))};
 }
 return portionAmounts[id]??holidayDishStock(id);
}
function scheduledRecipe(id,portions,date){
 for(const [key,perPortion] of Object.entries(plannedIngredients(id)||{})){
  const direct=itemIndex.get(key)||itemIndex.get('bulk-'+key);
  if(direct){addScheduled(direct,perPortion*portions,date);continue;}
  const fresh=freshMenuProducts[key];
  if(!fresh)continue;
  const item=purchaseProduct(fresh[0],fresh[1]);
  addScheduled(item,unitConversion(perPortion,fresh[1],quantity(item).unit)*portions,date);
 }
}
function rebuildScheduledShopping(){
 scheduledDemand.clear();
 const schedule=prepState.schedule,presets=freezerPresets();
 for(const [date,day] of Object.entries(schedule.days)){
  for(const meal of Object.values(day))if(meal)scheduledRecipe(meal.id,meal.portions,date);
 }
 for(const event of Object.values(schedule.events)){
  for(const [id,portions] of Object.entries(event.dishes))scheduledRecipe(id,portions,event.date);
 }
 for(const product of Object.values(schedule.products)){
  const item=purchaseProduct(product.name,product.unit);
  addScheduled(item,unitConversion(product.amount,product.unit,quantity(item).unit),product.date);
 }
 for(const batch of Object.values(schedule.batches)){
  if(batch.done)continue;
  if(batch.recipe==='custom'){
   for(const ingredient of batch.ingredients){
    const item=purchaseProduct(ingredient.name,ingredient.unit);
    addScheduled(item,unitConversion(ingredient.amount,ingredient.unit,quantity(item).unit),batch.date);
   }
  }else{
   for(const [id,amount] of Object.entries(presets[batch.recipe].products))addScheduled(itemIndex.get(id),amount*batch.count,batch.date);
  }
 }
 const deadline=entry=>Array.from(entry.dates).sort()[0];
 plannedGroup.items=[...scheduledDemand.values()].sort((a,b)=>deadline(a).localeCompare(deadline(b))||a.item.name.localeCompare(b.item.name,'ru')).map(entry=>entry.item);
 for(const item of plannedGroup.items){
  if(itemIndex.has(item.id))continue;
  itemIndex.set(item.id,item);entries.push(item);ids.add(item.id);
 }
 if(plannedGroup.items.length&&!plan.groups.includes(plannedGroup))plan.groups.unshift(plannedGroup);
 if(!plannedGroup.items.length&&plan.groups.includes(plannedGroup)){
  plan.groups.splice(plan.groups.indexOf(plannedGroup),1);
  if(selected===plannedGroup.id)selected='bulk';
 }
}
function saveSchedule(){
 calculateMenu();rebuildScheduledShopping();persist();render();
}
function openPlannedPurchases(){
 if(plannedGroup.items.length){selected=plannedGroup.id;mode='need';query='';shoppingThrough='';}
 switchTab('shop',true);
}

function plannerInput(type,value,min,max){
 const input=el('input');input.type=type;input.value=value;input.required=true;
 if(min!==undefined)input.min=min;
 if(max!==undefined)input.max=max;
 return input;
}
function plannerForm(title,fields,onSave,trigger){
 const dialog=el('dialog','overview-dialog planner-dialog'),form=el('form','planner-form'),error=el('p','status');
 const save=el('button','action','Сохранить');save.type='submit';error.setAttribute('role','status');
 const actions=el('div','planner-actions');actions.append(save,btn('Отмена','action soft',()=>dialog.close()));
 form.append(...fields,error,actions);dialog.append(el('h3','',title),form);dialog.setAttribute('aria-label',title);
 document.body.append(dialog);
 dialog.addEventListener('close',()=>{dialog.remove();if(trigger?.isConnected)trigger.focus();});
 form.addEventListener('submit',e=>{
  e.preventDefault();const issue=onSave();
  if(issue){error.textContent=issue;return;}
  dialog.close();saveSchedule();
 });
 dialog.showModal();
}
function plannerRecipeSelect(selected='',includeEmpty=false){
 const select=el('select');
 if(includeEmpty)option(select,'','Без блюда');
 const calculable=el('optgroup');calculable.label='С расчётом покупок';
 const catalog=el('optgroup');catalog.label='Добавить продукты вручную';
 const recipes=Object.values(recipeData).sort((a,b)=>a.title.localeCompare(b.title,'ru'));
 for(const recipe of recipes)option(plannedIngredients(recipe.id)?calculable:catalog,recipe.id,recipe.title);
 select.append(calculable,catalog);
 if(selected||includeEmpty)select.value=selected;
 return select;
}
function generateSchedule(start,range,portions,replaceExisting=false){
 const count=rangeDays(start,range),offsets=mealPools.map(pool=>Math.floor(Math.random()*pool.length));
 for(let i=0;i<count;i++){
  const date=shiftDate(start,i),day=prepState.schedule.days[date]??={};
  mealPools.forEach((pool,meal)=>{
   if(replaceExisting||!Object.hasOwn(day,meal))day[meal]={id:pool[(offsets[meal]+i)%pool.length],portions};
  });
 }
}
function generateDialog(trigger){
 const start=plannerInput('date',plannerDate),range=el('select'),servings=plannerInput('number',2,1,60),overwrite=el('input');
 overwrite.type='checkbox';periods.forEach(([value,text])=>option(range,value,text));
 plannerForm('Составить меню',[label('С какого дня',start),label('Период',range),label('Порций на блюдо',servings),label('Пересоставить уже заполненные дни',overwrite)],()=>{
  if(!validDate(start.value))return 'Укажи дату.';
  generateSchedule(start.value,range.value,Number(servings.value),overwrite.checked);plannerDate=start.value;pickedDay=true;
 },trigger);
}
function changeMeal(date,index,trigger){
 const meal=prepState.schedule.days[date]?.[index],recipe=plannerRecipeSelect(meal?.id||'',true);
 const servings=plannerInput('number',meal?.portions||2,1,60);
 plannerForm(mealNames[index],[label('Блюдо',recipe),label('Порций',servings)],()=>{
  const day=prepState.schedule.days[date]??={};
  day[index]=recipe.value?{id:recipe.value,portions:Number(servings.value)}:null;
 },trigger);
}
function legacyDate(w,d){
 const [day,month]=plan.weeks[w].days[d][0].split(' ')[0].split('.');
 return (month==='12'?'2026':'2027')+'-'+month.padStart(2,'0')+'-'+day.padStart(2,'0');
}
function legacySlot(date){
 for(let w=0;w<plan.weeks.length;w++){
  const d=plan.weeks[w].days.findIndex((_,index)=>legacyDate(w,index)===date);
  if(d>=0)return [w,d];
 }
 return null;
}
function plannerMealCard(name,index,title,options,servings,edit){
 const card=el('article','planner-meal'),copy=el('div','planner-meal-copy'),meal=el('p','planner-meal-label');
 const illustrations=['sun','bowl','moon'];
 const id=options[0]?.id;
 const photo=id?catalogImage(id):null;
 meal.append(icon(illustrations[index]),el('span','',name));
 if(photo){
  const media=el('div','planner-meal-media');media.append(photo,meal);card.append(media);
 }else{
  card.classList.add('planner-meal-no-photo');copy.append(meal);
 }
 if(id){
  const recipe=recipeButton(title,options);
  recipe.addEventListener('click',()=>{if(servings&&modalOptions.length){portions=Math.min(servings,100);paintRecipe();}});
  copy.append(recipe);
 }else copy.append(el('h3','planner-meal-title',title||'Блюдо не выбрано'));
 const tools=el('div','planner-meal-tools');
 if(servings)tools.append(el('span','muted',servings+' порц.'));
 if(id&&bookedRecipeId(id)&&!plannedIngredients(id))copy.append(el('span','muted','Продукты добавляются вручную'));
 tools.append(edit);copy.append(tools);card.append(copy);return card;
}
function dayMeals(date){
 const custom=prepState.schedule.days[date],legacy=useStarterMenu()?legacySlot(date):null;
 return mealNames.map((name,index)=>{
  const key=legacy&&slotId(...legacy,index),entry=key?menuAt(key):null;
  const personal=Object.hasOwn(custom||{},index),meal=custom?.[index],recipe=meal&&recipeData[meal.id];
  const festive=!personal&&entry&&fromHoliday.test(entry.title);
  const title=personal?(recipe?.title||(meal?'Рецепт загружается…':'')):entry?.title||'';
  return {name,index,key,personal,festive,title,servings:personal?meal?.portions:entry?.portions,
   options:personal?(recipe?[optionFor(recipe.id)]:[]):entry&&!festive?menuOptions(entry.title,entry.recipeId):[]};
 });
}
function selectDay(date,focusCalendar=false){
 plannerDate=date;pickedDay=true;render();
 if(focusCalendar)app.querySelector('.planner-date[aria-pressed="true"]')?.focus({preventScroll:true});
}
function initialDay(){
 const today=isoToday();
 for(let offset=0;offset<=14;offset++){
  const date=shiftDate(today,offset);
  if(dayMeals(date).some(meal=>meal.title))return date;
 }
 return today;
}
function dayCalendar(){
 const calendar=el('section','planner-calendar'),controls=el('div','planner-calendar-controls');
 const date=plannerInput('date',plannerDate),strip=el('div','planner-date-row'),days=el('div','planner-date-grid');
 calendar.setAttribute('aria-label','Выбор дня');
 date.setAttribute('aria-label','Выбрать дату');
 date.addEventListener('change',()=>{if(validDate(date.value))selectDay(date.value,true);});
 controls.append(btn('Сегодня','planner-text-button',()=>selectDay(isoToday(),true)),date);
 const prev=btn('Предыдущий день','planner-arrow',()=>selectDay(shiftDate(plannerDate,-1),true),'left');
 const next=btn('Следующий день','planner-arrow',()=>selectDay(shiftDate(plannerDate,1),true),'right');
 const weekday=new Date(plannerDate+'T12:00:00Z').getUTCDay(),monday=shiftDate(plannerDate,-((weekday+6)%7));
 for(let i=0;i<7;i++){
  const date=shiftDate(monday,i),label=weekLabel.format(new Date(date+'T12:00:00Z'));
  const button=btn('','planner-date',()=>selectDay(date,true));
  const scheduled=dayMeals(date).some(meal=>meal.title);
  button.setAttribute('aria-label',displayDate(date)+(scheduled?', есть меню':''));
  button.setAttribute('aria-pressed',String(date===plannerDate));
  button.append(el('span','planner-date-weekday',label),el('strong','planner-date-number',String(Number(date.slice(-2)))));
  if(scheduled)button.classList.add('planner-date-has-menu');
  days.append(button);
 }
 strip.append(prev,days,next);calendar.append(controls,strip);return calendar;
}
function mealEditButton(meal){
 const edit=btn(meal.festive?'Праздничное меню':meal.title?'Изменить':'Добавить блюдо','planner-text-button',()=>{
  if(meal.festive)switchTab('holiday',true);
  else if(meal.personal||!meal.key)changeMeal(plannerDate,meal.index,edit);
  else editMeal(meal.key,displayDate(plannerDate)+' · '+meal.name,edit);
 });
 if(!meal.festive)edit.setAttribute('aria-label',(meal.title?'Изменить ':'Добавить на ')+meal.name.toLocaleLowerCase('ru'));
 return edit;
}
function emptyDay(meals){
 const feature=el('section','planner-empty'),photo=el('img','planner-empty-photo'),copy=el('div','planner-empty-copy');
 const make=btn('Составить меню','action',()=>generateDialog(make),'plus');
 const manual=el('div','planner-empty-manual');
 photo.src='menu-hero.webp';photo.alt='';photo.fetchPriority='high';
 for(const {name,index} of meals){
  const add=btn(name,'planner-empty-slot',()=>changeMeal(plannerDate,index,add),['sun','bowl','moon'][index]);
  add.setAttribute('aria-label','Добавить блюдо на '+name.toLocaleLowerCase('ru'));manual.append(add);
 }
 copy.append(el('h2','','Что приготовим?'),el('p','','На этот день меню ещё не составлено.'),make,manual);
 feature.append(photo,copy);return feature;
}
function renderDayPlanner(){
 if(calendarProfile!==activeProfile){calendarProfile=activeProfile;pickedDay=false;}
 if(!plannerDate||(!pickedDay&&plannerDate===isoToday()))plannerDate=initialDay();
 const day=el('div','planner-day'),heading=el('header','planner-day-header'),title=el('div','planner-day-title');
 const meals=dayMeals(plannerDate),hasMenu=meals.some(meal=>meal.title);
 const date=new Date(plannerDate+'T12:00:00Z');
 const subheading=el('p','',(plannerDate===isoToday()?'Сегодня · ':'')+weekLabel.format(date)+', '+dateHeading.format(date));
 title.append(el('h1','','Меню дня'),subheading);
 const headingActions=el('div','planner-heading-actions');
 headingActions.append(btn('Меню по датам','planner-outline',()=>switchTab('timeline',true),'calendar'));
 if(hasMenu){
  const make=btn('Составить меню','action',()=>generateDialog(make),'plus');
  headingActions.append(make);
 }
 heading.append(title,headingActions);day.append(heading,dayCalendar());
 if(hasMenu){
  const cards=el('div','planner-meals');
  for(const meal of meals)cards.append(plannerMealCard(meal.name,meal.index,meal.title,meal.options,meal.servings,mealEditButton(meal)));
  day.append(cards);
 }else day.append(emptyDay(meals));
 const batches=Object.values(prepState.schedule.batches).filter(batch=>batch.date===plannerDate);
 const events=Object.values(prepState.schedule.events).filter(event=>event.date===plannerDate);
 if(batches.length||events.length){
  const block=el('section','sheet planner-summary');block.append(el('h3','','Ещё на этот день'));
  for(const batch of batches)block.append(btn(batchTitle(batch)+' · '+batch.count+' шт.','recipe-link',()=>switchTab('prep',true)));
  for(const event of events)block.append(btn(event.title,'recipe-link',()=>switchTab('events',true)));
  day.append(block);
 }
 app.append(day);
}
function renderMenuTimeline(){
 if(!plannerDate)plannerDate=isoToday();
 const start=plannerInput('date',plannerDate),range=el('select'),controls=el('div','planner-actions');
 start.setAttribute('aria-label','Начало периода');range.setAttribute('aria-label','Период');
 periods.forEach(([value,text])=>option(range,value,text));range.value=timelinePeriod;
 start.addEventListener('change',()=>{if(validDate(start.value)){plannerDate=start.value;render();}});
 range.addEventListener('change',()=>{timelinePeriod=range.value;render();});
 const make=btn('Составить меню','action',()=>generateDialog(make),'plus');
 controls.append(start,range);
 app.append(sectionHead('Меню по датам','',make),controls);
 const list=el('div','planner-list planner-summary');
 for(let i=0;i<rangeDays(plannerDate,timelinePeriod);i++){
  const date=shiftDate(plannerDate,i),personal=prepState.schedule.days[date],legacy=useStarterMenu()?legacySlot(date):null;
  const names=mealNames.map((name,m)=>{
   if(Object.hasOwn(personal||{},m))return recipeData[personal[m]?.id]?.title||'';
   return legacy?menuAt(slotId(...legacy,m)).title:'';
  });
  const row=el('article','sheet planner-entry'),copy=el('div');
  copy.append(el('h3','',displayDate(date)),el('p','muted',names.filter(Boolean).join(' · ')||'Меню пока нет'));
  row.append(copy,btn('Открыть день','action soft',()=>{plannerDate=date;pickedDay=true;switchTab('menu',true);},'calendar'));list.append(row);
 }
 app.append(list);
}
function manualProductDialog(id,trigger){
 const former=prepState.schedule.products[id],name=plannerInput('text',former?.name||''),date=plannerInput('date',former?.date||plannerDate||isoToday());
 const unit=el('select'),amount=plannerInput('number',former?.amount||'',.001,100000);
 name.maxLength=70;amount.step='any';
 for(const [key,text] of Object.entries(unitLabels))option(unit,key,text);
 unit.value=former?.unit||'г';
 plannerForm('Продукт в покупки',[label('Название',name),label('К какой дате',date),label('Сколько нужно',amount),label('Единица',unit)],()=>{
  if(!validDate(date.value)||!name.value.trim())return 'Укажи название и дату.';
  prepState.schedule.products[id||crypto.randomUUID()]={name:name.value.trim(),date:date.value,amount:Number(amount.value),unit:unit.value};
  selected='planned';shoppingThrough='';
 },trigger);
}
function plannedShoppingTools(){
 const box=el('div','planner-summary'),actions=el('div','planner-actions'),date=el('input');
 date.type='date';date.value=shoppingThrough;date.setAttribute('aria-label','Покупки до даты включительно');
 date.addEventListener('change',()=>{shoppingThrough=validDate(date.value)?date.value:'';render();});
 const add=btn('Добавить продукт','action soft',()=>manualProductDialog(null,add),'plus');
 actions.append(label('К дате',date),btn('Все даты','action soft',()=>{shoppingThrough='';render();}),add);box.append(actions);
 const list=Object.entries(prepState.schedule.products);
 if(list.length){
  const manual=el('details','sheet planner-summary');manual.append(el('summary','','Добавленные вручную'));
  for(const [id,product] of list){
   const line=el('div','planner-event-dish'),edit=btn('Изменить','action soft',()=>manualProductDialog(id,edit));
   line.append(el('span','',product.name+' · '+needLabel(product.amount,product.unit)+' · '+displayDate(product.date,true)),edit,btn('Убрать','action soft',()=>{delete prepState.schedule.products[id];saveSchedule();}));
   manual.append(line);
  }
  box.append(manual);
 }
 return box;
}
function batchTitle(batch){return batch.title||freezerPresets()[batch.recipe]?.title||'Заготовка';}
function batchDialog(id,trigger){
 const former=prepState.schedule.batches[id],recipe=el('select'),date=plannerInput('date',former?.date||plannerDate||isoToday());
 const count=plannerInput('number',former?.count||40,1,500),title=plannerInput('text',former?.title||'');
 title.maxLength=80;
 Object.entries(freezerPresets()).forEach(([key,preset])=>option(recipe,key,preset.title));
 option(recipe,'custom','Своя заготовка');recipe.value=former?.recipe||'pelmeni';
 const own=el('div','planner-custom'),rows=el('div','ingredient-rows'),entries=[];
 function appendIngredient(value={}){
  if(entries.length>=30)return;
  const row=el('div','ingredient-row'),name=plannerInput('text',value.name||''),amount=plannerInput('number',value.amount||'',.001,100000),unit=el('select');
  name.maxLength=70;amount.step='any';
  for(const [key,text] of Object.entries(unitLabels))option(unit,key,text);
  unit.value=value.unit||'г';
  const record={name,amount,unit};
  row.append(label('Продукт',name),label('Количество',amount),label('Ед.',unit),btn('Убрать','action soft',()=>{entries.splice(entries.indexOf(record),1);row.remove();}));
  entries.push(record);rows.append(row);
 }
 const reference=Number(count.value);
 own.append(label('Название',title),el('p','muted','Укажи продукты на всю партию.'),rows,btn('Добавить продукт','action soft',()=>appendIngredient(),'plus'));
 for(const ingredient of former?.ingredients||[{}])appendIngredient(ingredient);
 count.addEventListener('change',()=>{
  if(!former||recipe.value!=='custom'||!integer(Number(count.value),500))return;
  for(const record of entries){
   if(record.amount.value&&record.amount.dataset.original===undefined)record.amount.dataset.original=record.amount.value;
   if(record.amount.dataset.original)record.amount.value=Number((Number(record.amount.dataset.original)*Number(count.value)/reference).toFixed(3));
  }
 });
 function toggle(){
  own.hidden=recipe.value!=='custom';title.disabled=own.hidden;
  for(const line of entries)for(const input of Object.values(line))input.disabled=own.hidden;
 }
 recipe.addEventListener('change',toggle);toggle();
 plannerForm(former?'Изменить заготовку':'Запланировать заготовку',[label('Что готовим',recipe),label('Дата',date),label('Сколько штук',count),own],()=>{
  if(!validDate(date.value))return 'Укажи дату.';
  const batch={recipe:recipe.value,date:date.value,count:Number(count.value),done:former?.done||false};
  if(recipe.value==='custom'){
   batch.title=title.value.trim();batch.ingredients=entries.map(({name,amount,unit})=>({name:name.value.trim(),amount:Number(amount.value),unit:unit.value}));
   if(!batch.title||!batch.ingredients.length||batch.ingredients.some(i=>!i.name))return 'Добавь название и хотя бы один продукт.';
  }
  prepState.schedule.batches[id||crypto.randomUUID()]=batch;
 },trigger);
}
function renderPlannedBatches(){
 const section=el('section','planner-section'),add=btn('Запланировать','action',()=>batchDialog(null,add),'plus');
 section.append(sectionHead('Заготовки','',add));
 const batches=Object.entries(prepState.schedule.batches).sort(([,a],[,b])=>a.date.localeCompare(b.date));
 if(!batches.length)section.append(el('p','muted','Выбери дату, блюдо и объём. Продукты появятся в покупках.'));
 const list=el('div','planner-list');
 for(const [id,batch] of batches){
  const row=el('article','sheet planner-entry'),info=el('div'),actions=el('div','planner-actions');
  info.append(el('h3','',batchTitle(batch)),el('p','muted',displayDate(batch.date,true)+' · '+batch.count+' шт.'+(batch.done?' · готово':'')));
  const edit=btn('Изменить','action soft',()=>batchDialog(id,edit));
  actions.append(edit,btn(batch.done?'Вернуть в план':'Готово','action soft',()=>{batch.done=!batch.done;saveSchedule();}),
   btn('Убрать','action soft',()=>{delete prepState.schedule.batches[id];saveSchedule();}));
  row.append(info,actions);list.append(row);
 }
 section.append(list);
 if(batches.some(([,batch])=>!batch.done))section.append(btn('К покупкам','action soft',openPlannedPurchases,'shop'));
 app.append(section);
}
function eventDialog(id,trigger){
 const former=prepState.schedule.events[id],title=plannerInput('text',former?.title||''),date=plannerInput('date',former?.date||plannerDate||isoToday());
 const guests=plannerInput('number',former?.guests||4,1,60);
 title.maxLength=80;
 const suggestion=el('input');suggestion.type='checkbox';suggestion.checked=!former;
 const fields=[label('Название',title),label('Когда',date),label('Гостей',guests)];
 if(!former)fields.push(label('Предложить блюда',suggestion));
 plannerForm(former?'Изменить подборку':'Новая подборка',fields,()=>{
  if(!validDate(date.value)||!title.value.trim())return 'Укажи название и дату.';
  const count=Number(guests.value),dishes=former?Object.fromEntries(Object.entries(former.dishes).map(([key,n])=>[key,n===former.guests?count:n])):{};
  if(!former&&suggestion.checked)for(const key of ['chicken-toast','vinegret','roast','side-mash'])dishes[key]=count;
  prepState.schedule.events[id||crypto.randomUUID()]={title:title.value.trim(),date:date.value,guests:count,dishes};
 },trigger);
}
function eventDishDialog(event,former,trigger){
 const recipe=plannerRecipeSelect(former||''),servings=plannerInput('number',event.dishes[former]||event.guests,1,60);
 plannerForm(former?'Изменить блюдо':'Добавить блюдо',[label('Блюдо',recipe),label('Порций',servings)],()=>{
  if(!recipe.value)return 'Выбери блюдо.';
  if(former&&former!==recipe.value)delete event.dishes[former];
  event.dishes[recipe.value]=Number(servings.value);
 },trigger);
}
function renderPlannerEvents(){
 const add=btn('Новая подборка','action',()=>eventDialog(null,add),'plus');
 app.append(sectionHead('Праздники и посиделки','',add));
 const list=el('div','planner-list');
 for(const [id,event] of Object.entries(prepState.schedule.events).sort(([,a],[,b])=>a.date.localeCompare(b.date))){
  const section=el('article','sheet planner-summary'),actions=el('div','planner-actions'),dishes=el('div','planner-list');
  const edit=btn('Изменить','action soft',()=>eventDialog(id,edit)),dish=btn('Добавить блюдо','action soft',()=>eventDishDialog(event,null,dish),'plus');
  section.append(el('h3','',event.title),el('p','muted',displayDate(event.date)+' · гостей: '+event.guests));
  for(const [key,n] of Object.entries(event.dishes)){
   const recipe=recipeData[key],line=el('div','planner-event-dish'),link=recipe?recipeButton(recipe.title,[optionFor(key)]):el('span','','Рецепт загружается');
   const change=btn('Изменить','action soft',()=>eventDishDialog(event,key,change));
   line.append(link,el('span','muted',n+' порц.'+(plannedIngredients(key)?'':' · продукты вручную')),change,
    btn('Убрать','action soft',()=>{delete event.dishes[key];saveSchedule();}));
   dishes.append(line);
  }
  actions.append(dish,edit,btn('Убрать подборку','action soft',()=>{delete prepState.schedule.events[id];saveSchedule();}));
  section.append(dishes,actions);list.append(section);
 }
 if(!list.children.length)list.append(el('p','muted','Создай меню для праздника, гостей или семейного ужина.'));
 app.append(list);
}
