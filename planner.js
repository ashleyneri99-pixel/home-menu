'use strict';

const periods=[['1','День'],['7','Неделя'],['month','Месяц']];
const dinnerRecipes=['pasta','plov','pork-stew','rice-chicken','fish','goulash','lavash','tefteli','manty','funchoza','roast','curry','potato-fritters','pasta-eggs'];
const lunchGroups=[
 ['borsch','meatball-soup','cheese-soup','cabbage-soup','chicken-soup','okroshka'],
 dinnerRecipes.concat('bean-stew'),
 ['krab','holiday-funchoza']
];
const mealPools=[
 ['omelet','eggs','curd','chicken-toast','fish-toast','curd-pancakes'],
 lunchGroups.flat(),
 dinnerRecipes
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

function validPrepPeriod(period){
 return period&&validDate(period.from)&&validDate(period.to)&&period.from<=period.to;
}
function prepPeriod(){
 const today=isoToday();
 return prepState.schedule.prepRange??{from:today,to:shiftDate(today,6)};
}
function prepPeriodForm(period){
 const form=el('form','sheet prep-period');
 const title=el('div','prep-period-heading');
 title.append(el('h3','','Период заготовок'),el('p','muted','«По меню» считается по блюдам за выбранные даты.'));
 const from=plannerInput('date',period.from),to=plannerInput('date',period.to);
 const fields=el('div','prep-period-fields'),apply=el('button','action','Показать'),status=el('p','status');
 apply.type='submit';status.setAttribute('role','status');
 fields.append(label('С',from),label('По',to),apply);
 form.append(title,fields,status);
 form.addEventListener('submit',event=>{
  event.preventDefault();
  const next={from:from.value,to:to.value};
  if(!validPrepPeriod(next)){
   status.textContent='Дата «По» должна быть такой же или позже даты «С».';
   return;
  }
  prepState.schedule.prepRange=next;persist();render();
  app.querySelector('.prep-period button')?.focus({preventScroll:true});
 });
 return form;
}
function safeSchedule(input){
 const days={},events={},batches={},products={},household=sanitizeHousehold(input);
 const known=id=>privateRecipe(id)?Object.hasOwn(household.recipes,id):recipeExists(id);
 for(const [date,slots] of Object.entries(input?.days||{}).slice(0,500)){
  if(!validDate(date)||!slots||typeof slots!=='object')continue;
  const day={};
  for(const [i,recipe] of Object.entries(slots).slice(0,24)){
   if(!validMealSlot(i))continue;
   if(recipe===null)day[i]=null;
   else if(known(recipe?.id)&&integer(recipe.portions,60))day[i]={id:recipe.id,portions:recipe.portions};
  }
  if(Object.keys(day).length)days[date]=day;
 }
 for(const [id,event] of Object.entries(input?.events||{}).slice(0,120)){
  const title=safeText(event?.title,80);
  if(!validRecordId(id)||!title||!validDate(event.date)||!integer(event.guests,60))continue;
  const dishes=Object.fromEntries(Object.entries(event.dishes||{}).filter(([recipe,n])=>known(recipe)&&integer(n,60)).slice(0,40));
  const courses=Object.fromEntries(Object.entries(event.courses||{}).filter(([recipe,course])=>Object.hasOwn(dishes,recipe)&&eventCourses.includes(course)));
  const template=Object.hasOwn(eventTemplates,event.template)?event.template:'custom';
  events[id]={title,date:event.date,guests:event.guests,dishes,courses,template};
 }
 const presets=freezerPresets();
 for(const [id,batch] of Object.entries(input?.batches||{}).slice(0,240)){
  if(!validRecordId(id)||!validDate(batch?.date)||!integer(batch.count,500))continue;
  const batchData={date:batch.date,count:batch.count,recipe:batch.recipe,done:batch.done===true};
  if(batchData.done&&Array.isArray(batch.changes))batchData.changes=safeStockChanges(batch.changes);
  if(batchData.done&&Number.isInteger(batch.remaining))batchData.remaining=Math.max(0,Math.min(batch.count,batch.remaining));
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
 const period=input?.prepRange;
 return {days,events,batches,products,...household,...(validPrepPeriod(period)?{prepRange:{from:period.from,to:period.to}}:{})};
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
 if(privateRecipe(id))return recipeData[id]&&measuredIngredients(recipeData[id]).length?{}:null;
 if(id==='event-apples')return {apple:150};
 if(id==='pasta-eggs')return {3:.09,egg:1,carrot:.04,14:.035,8:.005};
 const batch=prepBatches.find(b=>b[4]===id&&!Object.hasOwn(holidayBatchRates,b[0]));
 if(batch){
  const count=prepMenuUse[id]?.[1]||batch[3];
  return Object.fromEntries(Object.keys(batch[5]).map(key=>[key,batchIngredientPerPiece(batch,key)*count]));
 }
 if(id==='meatball-soup'){
  const meatballs=prepBatches.find(batch=>batch[0]==='balls');
  return {...portionAmounts[id],...Object.fromEntries(Object.keys(meatballs[5]).map(key=>[key,batchIngredientPerPiece(meatballs,key)*prepMenuUse[id][1]]))};
 }
 return portionAmounts[id]??holidayDishStock(id);
}
function prepMenuNeed(from,to){
 const needs=[];
 const dates=new Set(Object.keys(prepState.schedule.days));
 if(useStarterMenu()){
  plan.weeks.forEach((week,w)=>week.days.forEach((_,d)=>dates.add(legacyDate(w,d))));
 }
 function add(date,id,portions){
  const prep=prepMenuUse[id];
  if(prep&&portions>0)needs.push({date,recipe:prep[0],count:prep[1]*portions});
 }
 for(const date of dates){
  if(date<from||to&&date>to)continue;
  for(const meal of dayMeals(date)){
   if(!meal.options.length||prepState.schedule.cooked[date+'-'+meal.index])continue;
   add(date,meal.options[0].id,meal.servings||1);
  }
 }
 for(const event of Object.values(prepState.schedule.events)){
  if(event.date<from||to&&event.date>to)continue;
  for(const [id,portions] of Object.entries(event.dishes))add(event.date,id,portions);
 }
 return needs.sort((a,b)=>a.date.localeCompare(b.date));
}
function prepMenuCount(needs,recipe){
 return needs.reduce((total,need)=>total+(need.recipe===recipe?need.count:0),0);
}
function dividePrepBatch(batch,needs){
 let left=batch.done?(batch.remaining??batch.count):batch.count;
 const quantity=left;
 for(const need of needs){
  if(need.recipe!==batch.recipe||need.date<batch.date)continue;
  const assigned=Math.min(left,need.count);
  left-=assigned;need.count-=assigned;
  if(left===0)break;
 }
 return {menu:quantity-left,reserve:left};
}
function prepBreakdown({menu,reserve}){
 const row=el('dl','prep-breakdown');
 for(const [title,count] of [['По меню',menu],['Сверх меню',reserve]]){
  const part=el('div');part.append(el('dt','',title),el('dd','',count+' шт.'));row.append(part);
 }
 return row;
}
function plannedBatchProducts(batch,presets=freezerPresets(),count=batch.count){
 if(batch.recipe==='custom')return batch.ingredients.map(ingredient=>{
  const item=purchaseProduct(ingredient.name,ingredient.unit);
  return {item,amount:unitConversion(ingredient.amount,ingredient.unit,quantity(item).unit)};
 });
 return Object.entries(presets[batch.recipe].products).flatMap(([id,amount])=>{
  const item=itemIndex.get(id);return item?[{item,amount:amount*count}]:[];
 });
}
function visitScheduledExtras(add){
 const schedule=prepState.schedule,presets=freezerPresets();
 for(const event of Object.values(schedule.events)){
  for(const [id,portions] of Object.entries(event.dishes))for(const {item,amount} of recipeProducts(id,portions))add(item,amount,event.date);
 }
 for(const product of Object.values(schedule.products)){
  const item=purchaseProduct(product.name,product.unit);
  add(item,unitConversion(product.amount,product.unit,quantity(item).unit),product.date);
 }
 for(const batch of Object.values(schedule.batches)){
  if(!batch.done)for(const {item,amount} of plannedBatchProducts(batch,presets))add(item,amount,batch.date);
 }
}
function rebuildScheduledShopping(){
 scheduledDemand.clear();
 registerSavedStock();
 const schedule=prepState.schedule;
 for(const date of Object.keys(schedule.days)){
  for(const meal of dayMeals(date)){
   if(!meal.personal||schedule.cooked[date+'-'+meal.index])continue;
   for(const {item,amount} of mealProducts(meal))addScheduled(item,amount,date);
  }
 }
 visitScheduledExtras(addScheduled);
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
 installHouseholdRecipes();calculateMenu();rebuildScheduledShopping();persist();render();
 if(cloudDialog.open){
  const old=cloudDialog.querySelector('.profile-settings'),next=profileSettings();
  const focus=old?.contains(document.activeElement)?document.activeElement.textContent:null;
  old?.replaceWith(next);
  if(focus)[...next.querySelectorAll('button')].find(button=>button.textContent===focus)?.focus();
 }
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
function generateSchedule(start,range,portions,replaceExisting=false){
 const schedule=prepState.schedule,allowed=Object.values(recipeData).filter(recipe=>recipeAllowed(recipe)&&(!schedule.family.children||recipe.id!=='curry'));
 const allowedIds=new Set(allowed.map(recipe=>recipe.id));
 const favorites=new Map(allowed.filter(recipe=>schedule.favorites[recipe.id]).map(recipe=>[recipe.id,categoriesFor(recipe)]));
 const withFavorites=(pool,matches)=>[...new Set([
  ...pool.filter(id=>allowedIds.has(id)),
  ...[...favorites].filter(([,categories])=>matches(categories)).map(([id])=>id)
 ])];
 const primary=[withFavorites(mealPools[0],tags=>tags.includes('Завтрак')),[],withFavorites(mealPools[2],tags=>tags.includes('Ужин'))];
 const lunchMatches=[
  tags=>tags.includes('Супы'),
  tags=>tags.includes('Обед')&&!tags.includes('Салаты')&&!tags.includes('Супы'),
  tags=>tags.includes('Салаты')
 ];
 const lunches=lunchGroups.map((pool,index)=>withFavorites(pool,lunchMatches[index])).filter(pool=>pool.length);
 const snackBase=allowed.filter(recipe=>(categoriesFor(recipe).includes('Закуски')||['curd','veg-sticks'].includes(recipe.id))&&plannedIngredients(recipe.id)).map(recipe=>recipe.id);
 const snacks=withFavorites(snackBase,tags=>tags.some(tag=>['Закуски','Десерты','Напитки'].includes(tag)));
 const offsets=new Map(),assignments=new Map(),previousMeal=new Map();
 const score=id=>((assignments.get(id)||0)+1)/(favorites.has(id)?3:1);
 let generated=0,unfilled=0;
 for(let i=0;i<rangeDays(start,range);i++){
  const date=shiftDate(start,i),day=schedule.days[date],meals=dayMeals(date);
  const lunchIndex=lunches.length?((Date.parse(date+'T00:00:00Z')/86400000)%lunches.length+lunches.length)%lunches.length:0;
  const keep=meal=>schedule.cooked[date+'-'+meal.index]||!replaceExisting&&(Object.hasOwn(day||{},meal.index)||meal.title);
  const used=new Set(meals.filter(keep).flatMap(meal=>meal.options.map(option=>option.id)));
  for(const meal of meals){
   if(keep(meal)){
    previousMeal.set(meal.index,meal.options[0]?.id);
    continue;
   }
   const isLunch=meal.index===1&&lunches.length>0;
   const pool=isLunch?lunches[lunchIndex]:primary[meal.index]??(meal.type==='breakfast'?primary[0]:meal.type==='snack'?snacks:primary[2]);
   if(!pool.length){unfilled++;continue;}
   const orderKey=isLunch?'lunch-'+lunchIndex:meal.index;
   if(!offsets.has(orderKey))offsets.set(orderKey,Math.floor(Math.random()*pool.length));
   const rotation=isLunch?Math.floor(i/lunches.length):i;
   const offset=(offsets.get(orderKey)+rotation)%pool.length;
   const available=pool.slice(offset).concat(pool.slice(0,offset)).filter(candidate=>!used.has(candidate));
   let id=available[0]??pool[offset];
   if(available.some(candidate=>favorites.has(candidate))){
    const varied=available.filter(candidate=>candidate!==previousMeal.get(meal.index));
    id=(varied.length?varied:available).reduce((best,candidate)=>score(candidate)<score(best)?candidate:best);
   }
   (schedule.days[date]??={})[meal.index]={id,portions:meal.portions??portions};
   assignments.set(id,(assignments.get(id)||0)+1);
   previousMeal.set(meal.index,id);
   used.add(id);generated++;
  }
 }
 if(unfilled&&!generated)return 'Для свободных приёмов пищи нет рецептов с этими ограничениями.';
}
function generateDialog(trigger){
 const start=plannerInput('date',plannerDate),range=el('select'),servings=plannerInput('number',prepState.schedule.family.people,1,60),overwrite=el('input');
 overwrite.type='checkbox';periods.forEach(([value,text])=>option(range,value,text));
 const fields=[label('С какого дня',start),label('Период',range),label('Порций на общий приём пищи',servings),label('Пересоставить уже заполненные дни',overwrite)];
 if(Object.keys(prepState.schedule.favorites).length)fields.push(el('p','muted','Избранные рецепты этого профиля появляются чаще, если подходят к приёму пищи и настройкам.'));
 plannerForm('Составить меню',fields,()=>{
  if(!validDate(start.value))return 'Укажи дату.';
  const error=generateSchedule(start.value,range.value,Number(servings.value),overwrite.checked);if(error)return error;plannerDate=start.value;pickedDay=true;
 },trigger);
}
function changeMeal(date,index,trigger){
 if(prepState.schedule.cooked[date+'-'+index])return;
 const meal=dayMeals(date).find(slot=>slot.index===index);
 if(!meal)return;
 pickRecipe({title:meal.title?'Заменить блюдо · '+meal.name:meal.name,initial:meal.options[0]?.id,trigger,
  servings:meal.servings||meal.portions||prepState.schedule.family.people,save:(recipe,count)=>setDailyMeal(date,index,recipe,count),
  remove:meal.title?()=>setDailyMeal(date,index,null,0):null});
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
const mealSides={
 tefteli:['mash','rice','macaroni','buckwheat'],
 cutlet:['mash','buckwheat','cabbage','potatoes'],
 'fried-meatballs':['mash','buckwheat','rice','macaroni'],
 chop:['potatoes','mash','buckwheat','cabbage'],
 fish:['rice','potatoes','carrot','mash'],
 goulash:['buckwheat','mash','rice','macaroni'],
 grilled:['potatoes','rice','buckwheat','carrot'],
 cream:['rice','macaroni','buckwheat','mash'],
 curry:['rice','buckwheat','potatoes'],
 liver:['buckwheat','mash','rice']
};
const sideExtras=new Set(['mash','potatoes','buckwheat','rice','macaroni','cabbage','carrot']);
function menuSides(option){
 return (option?.extras||[]).filter(key=>sideExtras.has(key)).map(key=>linkedExtras[key]);
}
function optionsWithSide(options,date,slot,schedule=prepState.schedule){
 if(slot.name!=='Обед'&&slot.name!=='Ужин'&&slot.type!=='supper')return options;
 return options.map(option=>{
  if(menuSides(option).length)return option;
  const sides=recipeData[option.id]?.recommendedSides??mealSides[option.id]??[];
  const candidates=sides.filter(key=>recipeAllowed(recipeData[linkedExtras[key]],schedule));
  if(!candidates.length)return option;
  const day=Date.parse(date+'T00:00:00Z')/86400000;
  const rotation=((day+(slot.name==='Обед'?0:1))%candidates.length+candidates.length)%candidates.length;
  return optionFor(option.id,[...option.extras,candidates[rotation]]);
 });
}
function plannerMealCard(mealData,edit){
 const {name,title,options,servings}=mealData;
 const card=el('article','planner-meal'),copy=el('div','planner-meal-copy'),meal=el('p','planner-meal-label');
 const id=options[0]?.id;
 const photo=id?catalogImage(id):null;
 meal.append(icon(mealData.icon),el('span','',name),el('time','meal-time',mealData.time));
 if(mealData.location)meal.append(el('span','meal-location',mealData.location));
 if(photo){
  const media=el('div','planner-meal-media');media.append(photo,meal);card.append(media);
 }else{
  card.classList.add('planner-meal-no-photo');copy.append(meal);
 }
 if(id){
  const recipe=btn('Открыть рецепт','action soft planner-recipe-open',()=>openRecipe(title,options,servings||undefined),'recipes');
  recipe.setAttribute('aria-label','Открыть рецепт: '+title);
  recipe.setAttribute('aria-haspopup','dialog');
  copy.append(el('h3','planner-meal-title',title));
  for(const side of menuSides(options[0])){
   const title=recipeData[side].title;
   const sideLink=btn('Гарнир · '+title,'planner-side-link',()=>openRecipe(title,[optionFor(side)],servings));
   sideLink.setAttribute('aria-haspopup','dialog');copy.append(sideLink);
  }
  if(bookedRecipeId(id)&&ingredientCoverage(id)!=='full')copy.append(el('span','muted',ingredientCoverage(id)==='partial'?'Проверь количества по рецепту.':'Добавь продукты вручную.'));
  copy.append(recipe);
 }else copy.append(el('h3','planner-meal-title',title||'Блюдо не выбрано'));
 const tools=el('div','planner-meal-tools');
 if(servings&&mealData&&!mealData.festive)tools.append(portionStepper(plannerDate,mealData));
 else if(servings)tools.append(el('span','muted',servings+' порц.'));
 tools.append(edit);copy.append(tools);card.append(copy);return card;
}
function dayMeals(date,planner=prepState,menu=editedMenu){
 const {schedule}=planner,custom=schedule.days[date],legacy=planner.starter?legacySlot(date):null;
 return mealSlots(date,schedule.preferences).map(slot=>{
  const {index}=slot,key=legacy&&typeof index==='number'&&slotId(...legacy,index),entry=key?menuAt(key,menu):null;
  const personal=Object.hasOwn(custom||{},index),meal=custom?.[index],recipe=meal&&(privateRecipe(meal.id)?schedule.recipes[meal.id]:recipeData[meal.id]);
  const festive=!personal&&entry&&fromHoliday.test(entry.title);
  const title=personal?(recipe?.title||(meal?'Рецепт загружается…':'')):entry?.title||'';
  const options=personal?(recipe?[optionFor(meal.id)]:[]):entry&&!festive?menuOptions(entry.title,entry.recipeId):[];
  return {...slot,key,personal,festive,title,servings:personal?meal?.portions:entry?(Object.hasOwn(menu,key)?entry.portions:slot.portions??entry.portions):undefined,
   options:optionsWithSide(options,date,slot,schedule)};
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
  else changeMeal(plannerDate,meal.index,edit);
 });
 if(!meal.festive)edit.setAttribute('aria-label',(meal.title?'Изменить ':'Добавить на ')+meal.name.toLocaleLowerCase('ru'));
 if(prepState.schedule.cooked[plannerDate+'-'+meal.index])edit.disabled=true;
 return edit;
}
function emptyDay(meals){
 const feature=el('section','planner-empty'),photo=el('img','planner-empty-photo'),copy=el('div','planner-empty-copy');
 const make=btn('Составить меню','action',()=>generateDialog(make),'plus');
 const manual=el('div','planner-empty-manual');
 photo.src='menu-hero.webp';photo.alt='';photo.fetchPriority='high';
 for(const {name,index,icon:mealIcon,time} of meals){
  const add=btn(name,'planner-empty-slot',()=>changeMeal(plannerDate,index,add),mealIcon);
  add.append(el('time','meal-time',time));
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
  for(const meal of meals){
   const card=plannerMealCard(meal,mealEditButton(meal));
   if(meal.title&&!meal.festive)card.lastElementChild.append(cookedControl(plannerDate,meal));
   cards.append(card);
  }
  day.append(cards);
 }else day.append(emptyDay(meals));
 day.append(dailySnacks());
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
 const list=el('div','timeline-list');
 for(let i=0;i<rangeDays(plannerDate,timelinePeriod);i++){
  const date=shiftDate(plannerDate,i),meals=dayMeals(date);
  const row=el('article','sheet timeline-day'),header=el('header','timeline-header');
  const open=()=>{plannerDate=date;pickedDay=true;switchTab('menu',true);};
  header.append(el('h3','',displayDate(date)),btn('Открыть день','action soft',open,'calendar'));row.append(header);
  if(!meals.some(meal=>meal.title))row.append(el('p','muted','Меню пока нет'));
  else{
   const cards=el('div','timeline-meals');
   for(const meal of meals){
    if(!meal.title)continue;
    const link=btn('','timeline-meal',open);
    const image=meal.options[0]?.id?catalogImage(meal.options[0].id):null;
    const thumb=el('span','timeline-photo');thumb.append(image||icon(meal.festive?'gift':'bowl'));
    const copy=el('span','timeline-meal-copy');
    copy.append(el('small','muted',[meal.time,meal.name,meal.location].filter(Boolean).join(' · ')),el('strong','',meal.title));
    for(const side of menuSides(meal.options[0]))copy.append(el('small','muted','Гарнир · '+recipeData[side].title));
    link.append(thumb,copy);cards.append(link);
   }
   row.append(cards);
  }
  list.append(row);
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
function batchDialog(id,trigger,suggestion){
 const period=prepPeriod();
 const former=prepState.schedule.batches[id],recipe=el('select'),date=plannerInput('date',former?.date||suggestion?.date||period.from);
 const count=plannerInput('number',former?.count||suggestion?.count||40,1,500),title=plannerInput('text',former?.title||'');
 title.maxLength=80;
 Object.entries(freezerPresets()).forEach(([key,preset])=>option(recipe,key,preset.title));
 option(recipe,'custom','Своя заготовка');recipe.value=former?.recipe||suggestion?.recipe||'pelmeni';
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
 const split=el('div'),menu=prepMenuNeed(period.from,period.to);
 function showSplit(){
  if(!validDate(date.value)||!integer(Number(count.value),500)){split.replaceChildren();return;}
  const batch={date:date.value,recipe:recipe.value,count:Number(count.value)};
  const needs=menu.map(need=>({...need}));
  const candidates=Object.values({...prepState.schedule.batches,[id||'new']:batch});
  candidates.sort((a,b)=>Number(b.done===true)-Number(a.done===true)||a.date.localeCompare(b.date));
  for(const other of candidates){
   if(other===batch)break;
   dividePrepBatch(other,needs);
  }
  split.replaceChildren(prepBreakdown(dividePrepBatch(batch,needs)));
 }
 date.addEventListener('change',showSplit);count.addEventListener('input',showSplit);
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
 recipe.addEventListener('change',()=>{toggle();showSplit();});toggle();showSplit();
 plannerForm(former?'Изменить заготовку':'Запланировать заготовку',[label('Что готовим',recipe),label('Дата',date),label('Сколько штук',count),split,own],()=>{
  if(!validDate(date.value))return 'Укажи дату.';
  const batch={recipe:recipe.value,date:date.value,count:Number(count.value),done:former?.done||false};
  if(former?.done&&Number.isInteger(former.remaining))batch.remaining=Math.min(batch.count,former.remaining);
  if(recipe.value==='custom'){
   batch.title=title.value.trim();batch.ingredients=entries.map(({name,amount,unit})=>({name:name.value.trim(),amount:Number(amount.value),unit:unit.value}));
   if(!batch.title||!batch.ingredients.length||batch.ingredients.some(i=>!i.name))return 'Добавь название и хотя бы один продукт.';
  }
  prepState.schedule.batches[id||crypto.randomUUID()]=batch;
 },trigger);
}
function renderPlannedBatches(needs,period){
 const section=el('section','planner-section'),add=btn('Запланировать','action',()=>batchDialog(null,add),'plus'),actions=el('div','planner-actions');
 actions.append(btn('Готовые заготовки','action soft',()=>openInventory('freezer'),'prep'),add);
 section.append(sectionHead('Заготовки','',actions),prepPeriodForm(period),freezerSummary());
 const batches=Object.entries(prepState.schedule.batches).sort(([,a],[,b])=>a.date.localeCompare(b.date));
 const shown=batches.filter(([,batch])=>inRange(batch.date,period.from,period.to));
 const pending=shown.filter(([,batch])=>!batch.done);
 const unassigned=needs.map(need=>({...need})),splits=new Map();
 for(const [id,batch] of [...batches.filter(([,batch])=>batch.done),...batches.filter(([,batch])=>!batch.done)]){
  splits.set(id,dividePrepBatch(batch,unassigned));
 }
 const list=el('div','prep-grid'),finished=el('div','prep-grid');
 for(const [id,batch] of shown){
  const row=el('article','sheet batch-card'),info=el('div','prep-card-info'),actions=el('div','planner-actions prep-item-actions');
  const recipe=prepBatches.find(item=>item[0]===batch.recipe)?.[4];
  if(recipe)row.append(catalogImage(recipe));
  info.append(el('h4','',batchTitle(batch)),el('strong','prep-qty',(batch.done?'Готово ':'Приготовить ')+(batch.done?(batch.remaining??batch.count):batch.count)+' шт.'),
   el('p','muted',displayDate(batch.date,true)),prepBreakdown(splits.get(id)));
  const edit=btn('Изменить','action soft',()=>batchDialog(id,edit));
  const done=btn(batch.done?'Вернуть в план':'Готово','action soft',()=>{
   if(batch.done){restoreConsumedProducts(batch.changes||[]);delete batch.changes;delete batch.remaining;}
   else batch.changes=consumeForMeal(plannedBatchProducts(batch));
   batch.done=!batch.done;saveSchedule();
  });
  if(!batch.done)actions.append(edit);
  if(!batch.done||batch.remaining===undefined||batch.remaining===batch.count)actions.append(done);
  actions.append(btn('Убрать','action soft',()=>{delete prepState.schedule.batches[id];saveSchedule();}));
  info.append(actions);row.append(info);(batch.done?finished:list).append(row);
 }
 if(pending.length){
  const heading=el('header','prep-list-heading');heading.append(el('h3','prep-section-title','Что приготовить'),btn('К покупкам','action soft',()=>openRangeShopping(period.from,period.to),'shop'));
  section.append(heading,list);
 }
 const remaining=unassigned.some(need=>need.count>0);
 if(!shown.length&&!remaining&&!useStarterMenu())section.append(el('p','notice','За выбранные даты запланированных заготовок нет.'));
 if(!useStarterMenu()){
  const remainder=new Map();
  for(const {recipe,count} of unassigned)if(count>0)remainder.set(recipe,(remainder.get(recipe)||0)+count);
  if(remainder.size){
   const menuCards=el('div','prep-grid');
   for(const [recipe,count] of remainder){
    const date=unassigned.find(need=>need.recipe===recipe&&need.count>0).date;
    const overview=el('article','sheet batch-card'),info=el('div','prep-card-info');
    const title=batchTitle({recipe});
    const planBatch=btn('Запланировать','action soft',()=>batchDialog(null,planBatch,{recipe,date,count:Math.min(count,500)}));
    info.append(el('h4','',title),prepBreakdown({menu:count,reserve:0}),planBatch);
    overview.append(info);menuCards.append(overview);
   }
   section.append(el('h3','prep-section-title','Ещё нужно по меню'),menuCards);
  }
 }
 if(finished.children.length){
  const details=el('details','sheet planner-summary');details.append(el('summary','','Готовые партии'),finished);section.append(details);
 }
 app.append(section);
 return unassigned;
}
