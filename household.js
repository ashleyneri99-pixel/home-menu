'use strict';

const dishTypes=['Завтрак','Супы','Обед','Ужин','Гарниры','Салаты','Закуски','Десерты','Напитки','Соусы'];
const privateRecipe=id=>typeof id==='string'&&/^own-[0-9a-f-]{36}$/.test(id);
let stockView='home',recipeCategory='';
let finder={text:'',home:true,strict:true,ran:false};

function safeStockChanges(entries){
 if(!Array.isArray(entries))return [];
 return entries.filter(x=>x&&typeof x.id==='string'&&x.id.length<=508&&Object.hasOwn(unitLabels,x.unit)&&[x.home,x.bought].every(n=>Number.isFinite(n)&&n>=0&&n<=1e6)).slice(0,60);
}
const recipePhotoLimit=50000;
function validRecipePhoto(value){
 return typeof value==='string'&&value.length<=recipePhotoLimit&&/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}
function validRecipeMacros(values){
 return Array.isArray(values)&&values.length===4&&values.every(n=>Number.isFinite(n)&&n>=0&&n<=10000);
}
function sanitizeHousehold(input){
 const recipes={},products={},cooked={},freezerUsed={};
 for(const [id,r] of Object.entries(input?.recipes||{}).slice(0,200)){
  if(!privateRecipe(id)||!Array.isArray(r?.ingredients))continue;
  const title=safeText(r.title,100),method=safeText(r.method,2500);
  const ingredients=r.ingredients.map(x=>safeText(x,120)).filter(Boolean).slice(0,25);
  if(!title||!method||!ingredients.length||!integer(r.portions,60))continue;
  const recipe=recipes[id]={title,method,ingredients,portions:r.portions,category:dishTypes.includes(r.category)?r.category:'Обед'};
  if(validRecipePhoto(r.photo))recipe.photo=r.photo;
  if(validRecipeMacros(r.macros?.v))recipe.macros={v:r.macros.v,note:'Указано в моём рецепте'};
 }
 function recipeFlags(values){
  return Object.fromEntries(Object.entries(values||{}).slice(0,1000).filter(([id,marked])=>
   marked===true&&(privateRecipe(id)?Object.hasOwn(recipes,id):recipeExists(id))));
 }
 const favorites=recipeFlags(input?.favorites),blockedRecipes=recipeFlags(input?.blockedRecipes);
 for(const [id,item] of Object.entries(input?.inventoryItems||{}).slice(0,600)){
  const name=safeText(item?.name,70);
  if(/^planned-[a-z0-9-]{1,500}$/.test(id)&&name&&Object.hasOwn(unitLabels,item.unit))products[id]={name,unit:item.unit};
 }
 for(const [id,r] of Object.entries(input?.cooked||{}).slice(0,1500)){
  if(!validDate(id.slice(0,10))||id[10]!=='-'||!validMealSlot(id.slice(11))||!Array.isArray(r?.changes))continue;
  cooked[id]={changes:safeStockChanges(r.changes)};
 }
 for(const [id,n] of Object.entries(input?.freezerUsed||{})){
  if(Number.isInteger(n)&&n>=0&&n<=100000&&prepBatches.some(b=>b[0]===id))freezerUsed[id]=n;
 }
 const people=integer(input?.family?.people,60)?input.family.people:2;
 const children=Number.isInteger(input?.family?.children)?Math.max(0,Math.min(people,input.family.children)):0;
 return {recipes,favorites,blockedRecipes,inventoryItems:products,cooked,freezerUsed,family:{people,children},preferences:sanitizedPreferences(input?.preferences),shopping:sanitizedShopping(input?.shopping)};
}
function installHouseholdRecipes(){
 for(const id of Object.keys(recipeData))if(privateRecipe(id))delete recipeData[id];
 for(const [id,r] of Object.entries(prepState.schedule.recipes)){
  recipeData[id]={...r,id,userRecipe:true,kind:'Мои рецепты',yieldText:r.portions+' порц.'};
 }
}
function editFamily(trigger){
 const family=prepState.schedule.family,people=plannerInput('number',family.people,1,60),children=plannerInput('number',family.children,0,60);
 plannerForm('Состав семьи',[label('Сколько человек в семье',people),label('Сколько из них детей',children),
  el('p','muted','Число человек подставится как число порций. Если есть дети, карри не попадёт в автоматическое меню.')],()=>{
  if(Number(children.value)>Number(people.value))return 'Детей не может быть больше, чем человек в семье.';
  prepState.schedule.family={people:Number(people.value),children:Number(children.value)};
 },trigger);
}
function renderHome(){
 const heading=el('header','home-hero'),title=el('div'),image=el('img');
 image.src='menu-hero.webp';image.alt='';image.fetchPriority='high';
 title.append(el('h1','','К столу'),el('p','','Когда не знаешь, что приготовить, начни с продуктов, которые уже есть дома. А если планируешь меню на несколько дней, сайт учтёт запасы и составит список того, что нужно докупить.'));
 heading.append(image,title);app.append(heading);
 const links=[
  ['Меню дня','calendar','Посмотри блюда по дням и отметь приготовленное.',()=>switchTab('menu',true)],
  ['Что приготовить сейчас','bowl','Подбери блюдо из продуктов, которые уже есть.',()=>switchTab('cook',true)],
  ['Покупки','shop','Проверь, что нужно докупить и что уже куплено.',openPlannedPurchases],
  ['Запасы дома','save','Посмотри остатки продуктов и готовые заготовки.',()=>openInventory('home')],
  ['Заготовки','prep','Запланируй новую партию или отметь готовую.',()=>switchTab('prep',true)],
  ['Рецепты','recipes','Найди блюдо, добавь свой рецепт или сохрани в избранное.',()=>switchTab('recipes',true)],
  ['Праздники','gift','Собери праздничный стол и добавь продукты в закупку.',()=>switchTab('events',true)]
 ];
 const grid=el('div','home-sections');
 for(const [name,svg,description,action] of links){
  const button=btn('','sheet home-tile',action);
  const title=el('span','home-tile-title');title.append(icon(svg),el('strong','',name));
  button.append(title,el('span','muted',description));grid.append(button);
 }
 app.append(grid,telegramHomeGuide());
}
function telegramHomeGuide(){
 const card=el('section','sheet planner-summary');
 card.id='telegram';card.style.cssText='margin-top:16px;padding:clamp(16px,3vw,26px);scroll-margin-top:100px';
 const head=el('div'),copy=el('div'),actions=el('div','planner-actions');
 head.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap';
 copy.style.cssText='flex:1 1 320px;min-width:0';
 const title=el('h3','','«К столу» в Telegram');title.style.margin='0 0 6px';
 const info=el('p','muted','Смотри меню на сегодня, листай рецепты и отмечай покупки прямо в чате. Подключи бота один раз, чтобы сайт и Telegram работали с одним профилем.');info.style.margin='0';copy.append(title,info);
 const setup=btn('Настроить синхронизацию','action',()=>{
  showCloud();
  if(!cloudSession)return;
  const panel=telegramSettings(cloudSession.uid);
  if(cloudDialog.contains(panel)){
   panel.open=true;
   panel.querySelector('summary')?.focus();
   panel.scrollIntoView({block:'nearest'});
  }
 });
 const bot=el('a','action soft','Открыть бота ↗');bot.href='https://t.me/k_stolu_menu_bot';bot.target='_blank';bot.rel='noopener noreferrer';
 actions.style.cssText='display:flex;gap:8px;flex-wrap:wrap;max-width:100%;margin:0';
 for(const a of [setup,bot])a.style.cssText='flex:1 1 auto;white-space:normal;text-align:center;text-decoration:none;justify-content:center';
 actions.append(setup,bot);head.append(copy,actions);
 const guide=el('details','row-more'),summary=el('summary','','Как подключить Telegram и проверить синхронизацию');
 summary.style.cssText='cursor:pointer;font-weight:600;padding:8px 0';
 const steps=el('ol');steps.style.cssText='padding-left:1.4em;max-width:75ch;line-height:1.5;margin:6px 0 12px';
 for(const [lead,body] of [
  ['Войди на сайт.','В «Профиле» укажи почту, с которой сохраняешь меню. Если вход уже выполнен, открой «Профиль» → «Telegram».'],
  ['Получи личную ссылку.','Нажми «Получить ссылку для подключения», затем «Открыть бота в Telegram». Для первой привязки нужна именно эта ссылка. Не пересылай её другим.'],
  ['Запусти бота.','В чате @k_stolu_menu_bot нажми «Старт» или «Запустить». Вернись на сайт в «Профиль» → «Telegram» и нажми «Обновить статус».'],
  ['Подтверди аккаунт.','Убедись, что указан твой аккаунт Telegram. Выбери часовой пояс и нажми «Подключить этот аккаунт».'],
  ['Проверь меню.','Когда появится статус «Подключён», нажми «Сегодня» в чате и сравни меню с сайтом за ту же дату. Для списка продуктов нажми «Покупки».']
 ]){const li=el('li');li.style.marginBottom='8px';li.append(el('strong','',lead),' '+body);steps.append(li)}
 guide.append(summary,steps,el('p','muted','Если ссылка устарела, запроси новую в профиле. Если бот показывает другой день, проверь часовой пояс в разделе Telegram и нажми «Сохранить часовой пояс».'));
 card.append(head,guide);return card;
}
function registerStockItem(item,keep=false){
 if(!itemIndex.has(item.id))itemIndex.set(item.id,item);
 if(!ids.has(item.id)){entries.push(item);ids.add(item.id);}
 if(keep&&item.id.startsWith('planned-'))prepState.schedule.inventoryItems[item.id]={name:item.name,unit:quantity(item).unit};
}
function registerSavedStock(){
 for(const item of [...holidayExtraProducts,...holidayCustomExtraItems,...addedItems.values()])if(state.rows[item.id])registerStockItem(item);
 for(const [id,r] of Object.entries(prepState.schedule.inventoryItems))registerStockItem({id,name:r.name,plan:'0 '+r.unit,cat:'Продукты по плану'});
}
function homeQuantity(item,row){
 const unit=originalPlan(item,row).unit,stock=String(row.stock||'').trim();
 const m=stock.match(/^(\d+(?:[.,]\d+)?)\s*(\S*)/);
 if(stock)return m?unitConversion(number(m[1]),canonicalUnit(m[2])||unit,unit)??0:0;
 return row.have?number(row.checkedHaveQty)??originalPlan(item,row).value:0;
}
function purchasedQuantity(item,row){
 return number(row.qty)??(row.bought?number(row.checkedBoughtQty)??originalPlan(item,row).value:0);
}
function availableBought(item,row){return Math.max(0,purchasedQuantity(item,row)-(number(row.allocatedBoughtQty)||0));}
function storeHome(row,amount,unit){
 row.stock=String(Number(Math.max(0,amount).toFixed(4)))+' '+unit;
 row.have=amount>0;delete row.checkedHaveQty;
}
function inventoryItems(kind){
 return entries.filter(item=>{
  const row=state.rows[item.id];
  if(!row)return false;
  return kind==='bought'?row.bought||purchasedQuantity(item,row)>0:homeQuantity(item,row)>0||!!row.have;
 }).sort((a,b)=>a.name.localeCompare(b.name,'ru'));
}
function openInventory(kind){stockView=kind;switchTab('inventory',true);}
function editStock(item,trigger){
 const row=item&&state.rows[item.id],title=plannerInput('text',item?.name||''),unit=el('select');
 title.maxLength=70;if(item)title.readOnly=true;
 const base=item?originalPlan(item,row||{}).unit:'г';
 for(const [key,text] of Object.entries(unitLabels))if(!item||unitConversion(1,base,key)!==null)option(unit,key,text);
 unit.value=base;
 const count=plannerInput('number',row?homeQuantity(item,row):'',0,1e5);count.step='any';
 plannerForm(item?'Изменить остаток':'Добавить продукт дома',[label('Продукт',title),
  label('Сколько есть',count),label('Единица',unit)],()=>{
  const name=title.value.trim();if(!name||!unit.value)return 'Укажи продукт и единицу.';
  const i=item||purchaseProduct(name,unit.value);registerStockItem(i,true);
  storeHome(state.rows[i.id]??={},Number(count.value),unit.value);
 },trigger);
}
function freezerEntries(){
 const rows=[];
 for(const batch of Object.values(prepState.schedule.batches)){
  const count=batch.remaining??batch.count;
  if(batch.done&&count>0)rows.push({name:batchTitle(batch),date:batch.date,count,max:batch.count,save:n=>{batch.remaining=n;}});
 }
 for(const preset of prepBatches){
  const total=crafted(preset),count=total-(prepState.schedule.freezerUsed[preset[0]]||0);
  if(count>0)rows.push({name:preset[1],count,max:total,save:n=>{prepState.schedule.freezerUsed[preset[0]]=total-n;}});
 }
 return rows.sort((a,b)=>a.name.localeCompare(b.name,'ru'));
}
function renderInventory(){
 const actions=el('div','planner-actions'),add=btn('Добавить продукт','action',()=>editStock(null,add),'plus');
 if(stockView==='home')actions.append(btn('Что приготовить','action soft',()=>switchTab('cook',true),'bowl'),add);
 if(stockView==='freezer')actions.append(btn('К плану заготовок','action soft',()=>switchTab('prep',true),'prep'));
 app.append(sectionHead('Запасы','',actions));
 const filters=el('div','chips planner-summary');
 for(const [id,title] of [['home','Есть дома'],['bought','Уже куплено'],['freezer','Готовые заготовки']]){
  const button=btn(title,'chip',()=>openInventory(id));button.setAttribute('aria-pressed',String(id===stockView));filters.append(button);
 }
 app.append(filters);
 const list=el('div','planner-list');
 if(stockView==='freezer'){
  for(const entry of freezerEntries()){
   const row=el('article','sheet planner-entry'),info=el('div');
   info.append(el('h3','',entry.name),el('p','muted','Осталось '+entry.count+' шт.'+(entry.date?' · '+displayDate(entry.date,true):'')));
   const edit=btn('Изменить остаток','action soft',()=>{
    const n=plannerInput('number',entry.count,0,entry.max);
    plannerForm(entry.name,[label('Осталось штук',n)],()=>entry.save(Number(n.value)),edit);
   });
   row.append(info,edit);list.append(row);
  }
  if(!list.children.length)list.append(el('p','notice','Отметь партию как готовую в разделе «Заготовки».'));
 }else{
  for(const item of inventoryItems(stockView)){
   const r=state.rows[item.id],row=el('article','sheet planner-entry'),info=el('div'),unit=originalPlan(item,r).unit;
   const amount=stockView==='home'?homeQuantity(item,r):purchasedQuantity(item,r);
   info.append(el('h3','',item.name),el('p','muted',amount>0?needLabel(amount,unit):'Количество не указано'));
   if(stockView==='home'){
    const edit=btn('Уточнить остаток','action soft',()=>editStock(item,edit));row.append(info,edit);
   }else{
    const group=plan.groups.find(g=>g.id!=='planned'&&g.items.includes(item))?.title;
    if(group)info.append(el('small','muted',group));
    const remaining=availableBought(item,r);
    const move=btn('Перенести в «Есть дома»','action soft',()=>{
     const now=availableBought(item,r);if(!now)return;
     storeHome(r,homeQuantity(item,r)+now,unit);
     r.allocatedBoughtQty=String((number(r.allocatedBoughtQty)||0)+now);
     registerStockItem(item,true);saveSchedule();
    });
    move.disabled=remaining<=0;row.append(info,move);
   }
   list.append(row);
  }
  if(!list.children.length)list.append(el('p','notice',stockView==='bought'?'Купленные продукты появятся здесь после отметки в покупках.':'Запиши продукты, которые уже есть, или отметь их в покупках.'));
 }
 app.append(list);
}
function favoriteControl(id,compact=false,onChange){
 const button=btn('','action soft recipe-favorite',()=>{
  const values=prepState.schedule.favorites;
  if(values[id])delete values[id];else values[id]=true;
  paint();persist();onChange?.();
 },'heart');
 function paint(){
  const selected=!!prepState.schedule.favorites[id];
  button.replaceChildren(icon('heart'));
  if(!compact)button.append(document.createTextNode(selected?'В избранном':'В избранное'));
  button.setAttribute('aria-label',(selected?'Убрать из избранного: ':'В избранное: ')+(recipeData[id]?.title||'рецепт'));
  button.setAttribute('aria-pressed',String(selected));
 }
 paint();return button;
}
async function resizeRecipePhoto(file){
 if(!file.type.startsWith('image/')||file.size>20*1024*1024)throw new Error('Выбери изображение размером до 20 МБ.');
 const bitmap=await createImageBitmap(file);
 try{
  const canvas=el('canvas'),context=canvas.getContext('2d');
  for(const maxEdge of [720,540,400,300]){
   const scale=Math.min(1,maxEdge/Math.max(bitmap.width,bitmap.height));
   canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
   context.drawImage(bitmap,0,0,canvas.width,canvas.height);
   const photo=canvas.toDataURL('image/webp',.68);
   if(validRecipePhoto(photo))return photo;
  }
  throw new Error('Попробуй выбрать изображение меньшего размера.');
 }finally{bitmap.close();}
}
function recipePhotoField(initial=''){
 let photo=initial,request=0,pending=false;
 const block=el('div','recipe-upload'),input=el('input'),preview=el('img'),status=el('p','muted');
 input.type='file';input.accept='image/*';preview.alt='Предпросмотр фото рецепта';status.setAttribute('role','status');
 const remove=btn('Убрать фото','action soft',()=>{
  request++;pending=false;photo='';input.value='';status.textContent='';paint();
 });
 function paint(){preview.hidden=!photo;remove.hidden=!photo;if(photo)preview.src=photo;else preview.removeAttribute('src');}
 input.addEventListener('change',async()=>{
  const file=input.files[0];if(!file)return;
  const current=++request;pending=true;status.textContent='Подготавливаю фото…';
  try{
   const next=await resizeRecipePhoto(file);if(current!==request)return;
   photo=next;status.textContent='';paint();
  }catch(error){if(current===request)status.textContent=error instanceof DOMException?'Не удалось открыть фото. Попробуй JPEG, PNG или WebP.':error.message;}
  finally{if(current===request)pending=false;}
 });
 block.append(label('Фото блюда',input),preview,remove,status);paint();
 return {block,current:()=>photo,busy:()=>pending};
}
function editOwnRecipe(id,trigger){
 const old=prepState.schedule.recipes[id];
 const title=plannerInput('text',old?.title||''),category=el('select');
 const servings=plannerInput('number',old?.portions||prepState.schedule.family.people,1,60);
 title.maxLength=100;
 for(const name of dishTypes)option(category,name,name);
 category.value=old?.category||'Обед';
 const ingredients=el('textarea'),method=el('textarea'),photo=recipePhotoField(old?.photo);
 const nutrition=el('fieldset','own-recipe-nutrition');nutrition.append(el('legend','','КБЖУ на 1 порцию'));
 const macroNames=['Ккал','Белки, г','Жиры, г','Углеводы, г'];
 const macros=macroNames.map((name,i)=>{
  const input=plannerInput('number',old?.macros?.v[i]??'',0,10000);input.required=false;input.step='any';
  nutrition.append(label(name,input));return input;
 });
 ingredients.required=true;ingredients.rows=5;ingredients.maxLength=3000;
 ingredients.placeholder='Макароны — 200 г\nЯйца — 3 шт.';
 ingredients.value=old?.ingredients.join('\n')||'';
 method.required=true;method.rows=5;method.maxLength=2500;method.value=old?.method||'';
 plannerForm(old?'Изменить рецепт':'Добавить рецепт',[
  label('Название',title),label('Категория',category),label('На сколько порций',servings),photo.block,nutrition,
  label('Ингредиенты, по одному в строке',ingredients),label('Как приготовить',method),
  el('p','muted','Для покупок и списания укажи количество: «Макароны — 200 г».')
 ],()=>{
  const name=title.value.trim(),lines=ingredients.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),steps=method.value.trim();
  if(!name||!lines.length||!steps)return 'Добавь название, ингредиенты и способ приготовления.';
  if(lines.length>25||lines.some(x=>x.length>120))return 'Укажи до 25 ингредиентов. До 120 знаков на строку.';
  if(photo.busy())return 'Дождись загрузки фото.';
  if(macros.some(input=>input.value!=='')&&macros.some(input=>input.value===''))return 'Заполни все четыре значения КБЖУ или оставь поля пустыми.';
  const storedPhotos=Object.entries(prepState.schedule.recipes).reduce((sum,[key,recipe])=>sum+(key===id?0:recipe.photo?.length||0),0);
  if(storedPhotos+photo.current().length>2000000)return 'Места для фото больше нет. Удали фото из другого рецепта или сохрани этот рецепт без фото.';
  const recipe={title:name,ingredients:lines,method:steps,portions:Number(servings.value),category:category.value};
  if(photo.current())recipe.photo=photo.current();
  if(macros[0].value!=='')recipe.macros={v:macros.map(input=>Number(input.value)),note:'Указано в моём рецепте'};
  prepState.schedule.recipes[id||('own-'+crypto.randomUUID())]=recipe;
  recipeGroup='mine';recipePage=0;recipeQuery='';recipeCategory='';tab='recipes';
 },trigger);
}
function placeRecipe(r){
 const area=el('details','recipe-block'),date=plannerInput('date',plannerDate||isoToday()),meal=el('select');
 const count=plannerInput('number',r.portions||prepState.schedule.family.people,1,60);
 function refreshMeals(){
  if(!validDate(date.value))return;
  const previous=meal.value;meal.replaceChildren();
  for(const {name,index,time} of mealSlots(date.value))option(meal,String(index),name+' · '+time);
  if([...meal.options].some(o=>o.value===previous))meal.value=previous;
 }
 function mealPortions(){
  const slot=mealSlots(date.value).find(slot=>String(slot.index)===meal.value);
  count.value=slot?.portions??r.portions??prepState.schedule.family.people;
 }
 refreshMeals();mealPortions();
 date.addEventListener('change',()=>{refreshMeals();mealPortions();});
 meal.addEventListener('change',mealPortions);
 const status=el('p','status');status.setAttribute('role','status');
 const button=btn('Добавить в меню','action',()=>{
  if(!date.reportValidity()||!count.reportValidity()||!validDate(date.value))return;
  if(prepState.schedule.cooked[date.value+'-'+meal.value]){status.textContent='Сначала отмени отметку «Приготовлено» у выбранного блюда.';return;}
  const day=prepState.schedule.days[date.value]??={};
  day[meal.value]={id:r.id,portions:Number(count.value)};
  plannerDate=date.value;pickedDay=true;tab='menu';recipeDialog.close();saveSchedule();
 });
 area.append(el('summary','','Добавить в меню дня'),label('Дата',date),label('Приём пищи',meal),label('Порций',count),button,status);
 return area;
}
const homeRecipeCategories=new Map();
for(const [categories,ids] of [
 [['Завтрак'],['omelet','eggs','терияки','mince-pancakes']],
 [['Завтрак','Десерты'],['curd','curd-pancakes']],
 [['Завтрак','Закуски'],['ham-toast','chicken-toast','fish-toast','serve-egg']],
 [['Супы','Обед'],['borsch','meatball-soup','dumpling-soup','cheese-soup','cabbage-soup','chicken-soup','okroshka']],
 [['Салаты','Обед','Ужин'],['cabbage-salad','krab','vinegret','holiday-funchoza','mimosa']],
 [['Закуски'],['veg-sticks','plate','serve-bread']],
 [['Закуски','Гарниры','Обед','Ужин'],['potato-fritters']],
 [['Обед','Ужин','Закуски'],['lavash']],
 [['Десерты'],['event-apples']],
 [['Напитки'],['drinks']],
 [['Соусы'],['serve-cream']]
])for(const id of ids)homeRecipeCategories.set(id,categories);

function categoriesFor(r){
 if(r.categories?.length)return r.categories;
 if(r.category)return [r.category];
 const categories=homeRecipeCategories.get(r.id);
 if(categories)return categories;
 if(r.kind==='side')return ['Гарниры'];
 if(r.kind==='sauce')return ['Соусы'];
 return ['Обед','Ужин'];
}

function readIngredient(line){
 const [name,rest]=line.trim().split(/\s+[—–-]\s+/,2),measure=rest?.match(/^(\d+(?:[.,]\d+)?)\s*(\S*)/);
 const counted=name.match(/^(\d+(?:[.,]\d+)?)\s+(.+)$/);
 return {name:counted?.[2]||name,amount:measure?Number(measure[1].replace(',','.')):counted?Number(counted[1].replace(',','.')):null,
  unit:canonicalUnit(measure?.[2])||(counted?'шт':'')};
}
function measuredIngredients(r){
 return r.ingredients.map(line=>{
  const simple=readIngredient(line);
  if(simple.unit&&simple.amount>0)return simple;
  const weight=line.match(/^(.+?)\s*\(\s*(\d+(?:[.,]\d+)?)\s*(г|гр\.?|кг|мл|л)\s*\)[;.]?$/i);
  if(weight)return {name:weight[1],amount:Number(weight[2].replace(',','.')),unit:canonicalUnit(weight[3])};
  return simple;
 }).filter(i=>i.name&&i.unit&&i.amount>0&&!/^(?:вода|кипяток)$/.test(foodKey(i.name)));
}
function ingredientCoverage(id){
 if(Object.hasOwn(portionAmounts,id)||prepBatches.some(b=>b[4]===id)||holidayDishStock(id))return 'full';
 const recipe=recipeData[id];
 return recipe&&measuredIngredients(recipe).length?'partial':'manual';
}
function recipeProducts(id,count){
 const list=[],add=(item,amount,unit)=>{
  if(item&&quantity(item).unit&&amount>0)list.push({item,amount:unitConversion(amount,unit,quantity(item).unit)});
 };
 const recipe=recipeData[id],quantities=plannedIngredients(id);
 if(!quantities||privateRecipe(id)){
  if(!recipe)return [];
  for(const i of measuredIngredients(recipe))add(purchaseProduct(i.name,i.unit),i.amount*count/(recipe.portions||1),i.unit);
 }else{
  for(const [key,n] of Object.entries(quantities)){
   const item=itemIndex.get(key)||itemIndex.get('bulk-'+key)||holidayExtraProducts.find(i=>i.id===key)||holidayCustomExtraItems.find(i=>i.id===key),fresh=freshMenuProducts[key];
   if(item)add(item,n*count,quantity(item).unit);
   else if(fresh)add(purchaseProduct(fresh[0],fresh[1]),n*count,fresh[1]);
  }
 }
 return list.filter(x=>x.amount>0);
}
function mealProducts(meal){
 const amounts=new Map(),option=meal.options[0];
 if(!option)return [];
 for(const id of [option.id,...option.extras.map(key=>linkedExtras[key]).filter(Boolean)]){
  for(const {item,amount} of recipeProducts(id,meal.servings||1)){
   amounts.set(item.id,{item,amount:(amounts.get(item.id)?.amount||0)+amount});
  }
 }
 return [...amounts.values()];
}
function convertPantry(name,n,from,to){
 return typeof productConvert==='function'?productConvert(name,n,from,to):unitConversion(n,from,to);
}
function consumeForMeal(amounts){
 const changes=[];
 for(const {item,amount} of amounts){
  if(!(amount>0))continue;
  const sourceUnit=quantity(item).unit,key=foodKey(item.name);
  const candidates=[item,...entries.filter(entry=>entry.id!==item.id&&state.rows[entry.id]&&foodKey(entry.name)===key)];
  let remaining=amount;
  for(const candidate of candidates){
   const row=state.rows[candidate.id];
   if(!row)continue;
   const unit=originalPlan(candidate,row).unit,available=homeQuantity(candidate,row);
   const wanted=convertPantry(item.name,remaining,sourceUnit,unit);
   if(wanted===null||!unit)continue;
   const home=Math.min(available,wanted),bought=Math.min(availableBought(candidate,row),Math.max(0,wanted-home));
   if(!home&&!bought)continue;
   if(home)storeHome(row,available-home,unit);
   if(bought)row.allocatedBoughtQty=String((number(row.allocatedBoughtQty)||0)+bought);
   registerStockItem(candidate,true);changes.push({id:candidate.id,unit,home,bought});
   remaining-=convertPantry(item.name,home+bought,unit,sourceUnit);
   if(remaining<=1e-8)break;
  }
 }
 return changes;
}
function restoreConsumedProducts(changes){
 for(const change of changes){
  const item=itemIndex.get(change.id),row=state.rows[change.id];
  if(!item||!row)continue;
  const unit=originalPlan(item,row).unit,home=unitConversion(change.home,change.unit,unit),bought=unitConversion(change.bought,change.unit,unit);
  if(home)storeHome(row,homeQuantity(item,row)+home,unit);
  if(bought)row.allocatedBoughtQty=String(Math.max(0,(number(row.allocatedBoughtQty)||0)-bought));
 }
}
function undoCooked(key){
 const record=prepState.schedule.cooked[key];
 if(!record)return;
 restoreConsumedProducts(record.changes);delete prepState.schedule.cooked[key];saveSchedule();
}
function cookedControl(date,meal){
 const key=date+'-'+meal.index;
 if(prepState.schedule.cooked[key]){
  const row=el('div','planner-actions cooked-status');
  row.append(el('strong','','Приготовлено'),btn('Отменить','planner-text-button',()=>undoCooked(key)));
  return row;
 }
 const button=btn('Приготовила','action soft',()=>{
  const amounts=mealProducts(meal),list=el('div','planner-list'),fields=[];
  if(amounts.length){
   fields.push(el('p','muted','Сверь количество. Сайт спишет продукты из записанных запасов. Если продукт уже был подготовлен, можно поставить 0.'));
   for(const entry of amounts){
    const n=plannerInput('number',Number(entry.amount.toFixed(3)),0,100000);n.step='any';entry.input=n;
    list.append(label(entry.item.name+' ('+quantity(entry.item).unit+')',n));
   }
   fields.push(list);
  }else fields.push(el('p','muted','Для этого блюда пока нет рассчитанного списка ингредиентов. После отметки остатки можно уточнить в разделе «Запасы».'));
  plannerForm(meal.title,fields,()=>{
   if(!prepState.schedule.cooked[key])prepState.schedule.cooked[key]={changes:consumeForMeal(amounts.map(x=>({item:x.item,amount:Number(x.input.value)})))};
  },button);
 },'save');
 return button;
}

const productAliases=[
 [/макарон|^(паста|спагетти|вермишель)$/,'макароны'],
 [/яйц/,'яйца'],[/морков/,'морковь'],[/^(репчатый |красный )?лук( репчатый)?$|^луковиц/,'лук'],
 [/курин.*(филе|грудк)|^филе курицы|^грудк/,'куриное филе'],[/картофел|картошк/,'картофель'],
 [/^(томат|помидор)/,'помидоры'],[/^(сладкий |болгарский )?перец( болгарский| сладкий)?$/,'сладкий перец'],
 [/^кабач|цукини/,'кабачки'],[/^яблок/,'яблоки'],[/^огур/,'огурцы'],[/^сметан/,'сметана'],[/^редис/,'редис'],[/^колбаса|^вареная колбаса/,'варёная колбаса'],[/^(пшеничная )?мука( пшеничная)?$/,'мука']
];
function foodKey(raw){
 if(typeof isSpread==='function'&&isSpread(raw))return 'плавленый сыр';
 if(/^(?:рис сухой|сухой рис|рисовая крупа)$/i.test(String(raw).trim()))return 'рис';
 const s=normalizedName(raw).replace(/^(?:сухие|сухая|свежая|свежий|свежие|вареные|вареный|вареная|отварной|отварная)\s+/,'').replace(/\s*\(.*$/,'').replace(/\s+по вкусу$/,'').trim();
 return productAliases.find(([regex])=>regex.test(s))?.[1]||s;
}
const basicIngredient=/^(?:вода|кипяток|соль(?: и перец)?|черный перец|молотый перец|специи|приправы|растительное масло|масло растительное|паприка)$/;
function matchRecipe(recipe,products,strict){
 const listed=recipe.ingredients.map(line=>line.split(/\s+или\s+/).map(readIngredient))
  .map(parts=>parts.map(p=>({...p,key:foodKey(p.name)})).filter(p=>p.key&&!basicIngredient.test(p.key))).filter(list=>list.length);
 if(!listed.length)return null;
 const matches=alternatives=>alternatives.some(i=>{
  const supply=products.get(i.key);if(!supply)return false;
  if(supply.amount===null||i.amount===null||!i.unit||!supply.unit)return true;
  const available=convertPantry(i.name,supply.amount,supply.unit,i.unit);
  return available===null||available>=i.amount-1e-8;
 });
 const missing=listed.filter(group=>!matches(group));
 if(strict?missing.length>0:!listed.slice(0,2).every(matches))return null;
 return {recipe,missing:missing.map(group=>group[0].name),hits:listed.length-missing.length};
}
function cookMatches(input,includeHome,strict){
 const products=new Map();
 if(includeHome)for(const item of inventoryItems('home')){
  const row=state.rows[item.id],amount=homeQuantity(item,row),key=foodKey(item.name),unit=originalPlan(item,row).unit,previous=products.get(key);
  if(previous&&previous.amount!==null&&amount>0){
   const sum=convertPantry(item.name,amount,unit,previous.unit);
   if(sum!==null){previous.amount+=sum;continue;}
  }
  products.set(key,{amount:amount||null,unit});
 }
 for(const line of input.split(/[\n;]|,(?!\d)/).map(s=>s.trim()).filter(Boolean)){
  const entry=readIngredient(line),key=foodKey(entry.name);
  if(key)products.set(key,entry);
 }
 return Object.values(recipeData).filter(recipe=>recipeAllowed(recipe)).map(r=>matchRecipe(r,products,strict)).filter(Boolean)
  .sort((a,b)=>a.missing.length-b.missing.length||b.hits-a.hits||a.recipe.title.localeCompare(b.recipe.title,'ru')).slice(0,24);
}
function renderCookNow(){
 app.append(sectionHead('Что приготовить сейчас?',''));
 const form=el('form','sheet planner-summary planner-form'),input=el('textarea'),fromHome=el('input'),mode=el('select'),submit=el('button','action cook-submit','Подобрать блюда');
 input.rows=3;input.placeholder='Макароны, 3 яйца, морковь, лук';input.value=finder.text;
 fromHome.type='checkbox';fromHome.checked=finder.home;
 option(mode,'all','Есть все продукты');option(mode,'main','Есть основные продукты');mode.value=finder.strict?'all':'main';
 submit.type='submit';
 form.append(label('Какие продукты есть',input),label('Учесть список «Есть дома»',fromHome),label('Как подбирать',mode),
  el('p','muted','Вода, соль, растительное масло и базовые специи считаются доступными. В режиме «Основные» проверяются первые два основных ингредиента.'),submit);
 form.addEventListener('submit',e=>{e.preventDefault();finder={text:input.value,home:fromHome.checked,strict:mode.value==='all',ran:true};render();});
 app.append(form);
 if(!finder.ran)return;
 const results=cookMatches(finder.text,finder.home,finder.strict),list=el('div','planner-list');
 if(!results.length)list.append(el('p','notice','Совпадений пока нет. Уточни список продуктов или попробуй режим «Есть основные продукты».'));
 for(const {recipe,missing} of results){
  const card=el('article','sheet planner-entry'),info=el('div'),actions=el('div','planner-actions');
  info.append(el('h3','',recipe.title),el('p','muted',missing.length?'Не хватает: '+missing.join(', '):'Все указанные продукты есть'));
  actions.append(recipeButton('Открыть рецепт',[optionFor(recipe.id)],'action soft'),favoriteControl(recipe.id,true));
  card.append(info,actions);list.append(card);
 }
 app.append(list);
}
