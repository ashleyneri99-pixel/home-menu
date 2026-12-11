'use strict';

let shoppingSelection;
const collapsedPurchaseGroups=new Set();
const inRange=(date,from,to)=>date>=from&&date<=to;
const routinePurchase=/^(?:молоко(?: |$)|хлеб(?: |$)|батон(?: |$)|багет(?: |$))/;

const purchaseCategories=[
 ['Овощи, фрукты и зелень',/овощ|фрукт|картоф|морков|св[её]кл|капуст|кабач|цукини|баклаж|огур|помидор|п[её]рц|перец|зелень|укроп|петруш|лук|чеснок|редис|яблок|груш|банан|ягод|авокад|гриб|драгонфрут|лимон|^тыква(?: |$)/],
 ['Мясо и птица',/мяс|кури[цн]|индей|фарш|говядин|свинин|ветчин|колбас|сосиск|сардель|бекон|печень(?![ея])|грудк/],
 ['Рыба и морепродукты',/рыб|минта|треск|лосос|семг|горбуш|тунец|скумбр|селед|кревет|кальмар|крабов|сардин|сайр|мимоза/],
 ['Молочное и яйца',/молок|сливк|сметан|кефир|йогурт|творог|сыр|яйц|сливочное масло|масло сливочное|ряженк/],
 ['Крупы, макароны и мука',/круп|греч|^рис|макарон|лапш|вермишел|фунчоз|мук|овся|перлов|пшен|булгур|киноа|крахмал|чечевиц|хлопья/],
 ['Хлеб и выпечка',/хлеб|батон|багет|лаваш|булоч|тортиль/],
 ['Консервы и соленья',/консерв|маринован|соленые огур|горошек|фасоль|кукуруз|оливк|маслин/],
 ['Соусы, масло и специи',/соус|майонез|кетчуп|терияки|масло|паст[аы] томат|томатн[а-я]+ паст|горчиц|уксус|приправ|спец|паприк|карри|соль|сахар|разрыхлител/],
 ['Сладости и закуски',/печень[ея]|чипс|попкорн|вафл|конфет|шоколад|десерт|торт|джем|мед|мармелад|орех/],
 ['Напитки',/^сок|лимонад|напит|компот|минеральная вода|газировк|^чай|^кофе/],
 ['Другое',null]
];
const categoryPriority=[2,3,7,6,1,4,5,8,9,0];
const shoppingTitleOverrides={
 'bulk-25':'Болгарский перец','bulk-31':'Рыбные консервы для «Мимозы»',
 'holiday-13':'Твёрдый сыр','holiday-14':'Драгонфрут'
};
function purchaseTitle(entry){
 return shoppingTitleOverrides[entry.item.id]||entry.item.name;
}
function purchaseCategory(entry){
 const name=normalizedName(purchaseTitle(entry)).split(/ для | в общую | на новый год/)[0];
 if(/^замороженная овощная/.test(name))return 0;
 return categoryPriority.find(index=>purchaseCategories[index][1].test(name))??purchaseCategories.length-1;
}
let purchaseView='needed',purchaseCategoryFilter='';

function defaultShoppingRange(type,date=isoToday()){
 let from=date;
 if(type==='weekly'){
  const weekday=new Date(date+'T12:00:00Z').getUTCDay();
  from=shiftDate(date,(6-weekday+7)%7);
 }
 return {type,purchase:from,from,to:shiftDate(from,type==='weekly'?6:29)};
}
function sanitizedShopping(input){
 const result={last:input?.last==='weekly'?'weekly':'large'};
 for(const type of ['large','weekly']){
  const range=input?.[type];
  if(range&&[range.purchase,range.from,range.to].every(validDate)&&range.from<=range.to&&range.to<=shiftDate(range.from,365)){
   result[type]={type,purchase:range.purchase,from:range.from,to:range.to};
  }
 }
 return result;
}
function saveShoppingSelection(range){
 const shopping=prepState.schedule.shopping;shopping.last=range.type;shopping[range.type]=range;
 shoppingSelection=range;persist();render();
}
function openRangeShopping(from,to){
 shoppingSelection={type:'large',purchase:isoToday(),from,to};switchTab('shop',true);
}
function shoppingMeasure(unit){
 if(['кг','г'].includes(unit))return 'г';
 if(['л','мл'].includes(unit))return 'мл';
 return unit;
}
function rangeDemand(from,to,type){
 const demand=new Map();
 function add(item,amount){
  if(!item||!Number.isFinite(amount)||amount===0)return;
  const key=foodKey(item.name),unit=shoppingMeasure(quantity(item).unit);
  if(!key||!unit||(type==='weekly'&&routinePurchase.test(key)))return;
  const id=key+'|'+unit,base=unitConversion(amount,quantity(item).unit,unit);
  const record=demand.get(id)||{item,key,unit,amount:0};record.amount+=base;demand.set(id,record);
 }
 for(let date=from;date<=to;date=shiftDate(date,1)){
  for(const meal of dayMeals(date)){
   if(meal.festive||prepState.schedule.cooked[date+'-'+meal.index])continue;
   mealProducts(meal).forEach(({item,amount})=>add(item,amount));
  }
 }
 visitScheduledExtras((item,amount,date)=>{if(inRange(date,from,to))add(item,amount);});
 const today=isoToday(),needs=prepMenuNeed(from<today?from:today,to),unassigned=needs.map(need=>({...need}));
 const batches=Object.values(prepState.schedule.batches).filter(batch=>batch.date<=to);
 batches.sort((a,b)=>Number(b.done===true)-Number(a.done===true)||a.date.localeCompare(b.date));
 for(const batch of batches)dividePrepBatch(batch,unassigned);
 const presets=freezerPresets();
 for(const [index,need] of needs.entries()){
  const covered=need.count-unassigned[index].count;
  if(covered<=0||!inRange(need.date,from,to))continue;
  for(const {item,amount} of plannedBatchProducts(need,presets,covered))add(item,-amount);
 }
 if(useStarterMenu()&&from<='2027-01-02'&&to>='2026-12-31'){
  const ingredients=new Map(Object.entries(holidayShopping).map(([id,n])=>[id,n*prepState.guests/6]));
  for(const [id,n] of holidayExtraShopping)ingredients.set(id,(ingredients.get(id)||0)+n);
  for(let day=0;day<festiveService.length;day++){
   if(inRange(shiftDate('2026-12-31',day),from,to))continue;
   for(const entry of holidayDishes(day)){
    for(const [id,n] of Object.entries(holidayDishStock(entry.id)||{}))ingredients.set(id,(ingredients.get(id)||0)-n*(entry.portions??prepState.guests));
   }
  }
  for(const [id,n] of ingredients)add(itemIndex.get(id)||holidayExtraProducts.find(i=>i.id===id)||holidayCustomExtraItems.find(i=>i.id===id),n);
 }
 return [...demand.values()].filter(record=>record.amount>1e-8).map(record=>{
  const {item,key,unit}=record;
  const stock=entries.filter(i=>state.rows[i.id]&&foodKey(i.name)===key&&unitConversion(1,originalPlan(i,state.rows[i.id]).unit,unit)!==null);
  const ownedAmount=stock.reduce((sum,i)=>sum+unitConversion(owned(i,state.rows[i.id]),originalPlan(i,state.rows[i.id]).unit,unit),0);
  const required=record.amount,shortage=Math.max(0,required-ownedAmount);
  const missing=discrete.has(unit)?Math.ceil(shortage-1e-8):Math.ceil(shortage*100-1e-6)/100;
  const supplyItem=stock.find(i=>i.id===item.id)||stock[0]||item;
  return {...record,required,missing,ownedAmount,supplyItem,row:state.rows[supplyItem.id]||{}};
 }).sort((a,b)=>a.item.name.localeCompare(b.item.name,'ru'));
}
function shoppingLabel(amount,unit){
 if((unit==='г'||unit==='мл')&&amount>=1000){amount/=1000;unit=unit==='г'?'кг':'л';}
 const abbreviations={шт:'шт.',упак:'упак.',пучок:'пуч.',банка:'бан.',головка:'гол.',пачка:'пач.',бутылка:'бут.'};
 return new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(amount)+' '+(abbreviations[unit]||unit);
}
function recordRangePurchase(entry){
 const i=entry.supplyItem;
 registerStockItem(i,true);
 const row=state.rows[i.id]??={},unit=originalPlan(i,row).unit;
 const amount=unitConversion(entry.missing,entry.unit,unit);
 const purchased=purchasedQuantity(i,row),allocated=number(row.allocatedBoughtQty)||0;
 row.qty=String(purchased+amount);row.bought=true;
 row.allocatedBoughtQty=String(allocated+amount);
 storeHome(row,homeQuantity(i,row)+amount,unit);
 return ()=>{
  const current=state.rows[i.id];if(current!==row||homeQuantity(i,current)<amount-1e-8)return false;
  current.qty=String(Math.max(0,purchasedQuantity(i,current)-amount));current.bought=Number(current.qty)>0;
  current.allocatedBoughtQty=String(Math.max(0,(number(current.allocatedBoughtQty)||0)-amount));
  storeHome(current,homeQuantity(i,current)-amount,unit);saveSchedule();return true;
 };
}
let undoRangePurchase;
function rangeProduct(entry){
 const card=el('article','purchase-line'),info=el('div','purchase-line-name');
 const name=purchaseTitle(entry);
 info.append(el('h4','',name));
 const check=el('input');check.type='checkbox';check.checked=entry.missing<1e-6;check.disabled=check.checked;
 check.addEventListener('change',()=>{
  undoRangePurchase=recordRangePurchase(entry);saveSchedule();app.querySelector('.purchase-undo')?.focus({preventScroll:true});
 });
 const controls=el('div','purchase-line-controls');
 check.setAttribute('aria-label','Куплено / есть: '+name);
 const quantity=el('div','purchase-amount'+(check.checked?' purchase-amount-done':''));
 if(check.checked)quantity.append(el('span','','Всё есть'));
 else quantity.append(el('span','','Купить'),el('strong','',shoppingLabel(entry.missing,entry.unit)));
 controls.append(label('Куплено / есть',check));
 const prices=el('details','purchase-prices'),actual=el('input'),planned=el('input'),priceFields=el('div','planner-actions');
 for(const [key,input,title] of [['planPrice',planned,'План, ₽'],['price',actual,'Факт, ₽']]){
  input.type='number';input.min='0';input.step='any';input.value=entry.row[key]||'';
  input.addEventListener('change',()=>{
   if(!input.checkValidity())return;
   registerStockItem(entry.supplyItem,true);
   (state.rows[entry.supplyItem.id]??={})[key]=input.value;persist();
  });
  priceFields.append(label(title,input));
 }
 prices.append(el('summary','','Расчёт и цены'),
  el('p','','По плану '+shoppingLabel(entry.required,entry.unit)+' · Дома '+shoppingLabel(entry.ownedAmount,entry.unit)),priceFields);
 card.append(info,quantity,controls,prices);return card;
}
function renderGroupedPurchases(entries,actions){
 const groups=purchaseCategories.map(()=>[]);
 for(const entry of entries)groups[purchaseCategory(entry)].push(entry);
 const grid=el('div','purchase-results');
 const sections=[];
 const toggleAll=btn('','chip',()=>{
  const open=sections.every(([,section])=>!section.open);
  for(const [index,section] of sections){
   section.open=open;
   rememberGroup(index,open);
  }
  updateToggleAll();
 });
 function rememberGroup(index,open){
  if(open)collapsedPurchaseGroups.delete(index);
  else collapsedPurchaseGroups.add(index);
 }
 function updateToggleAll(){
  toggleAll.textContent=sections.some(([,section])=>section.open)?'Свернуть все':'Развернуть все';
 }
 for(const [index,items] of groups.entries()){
  if(!items.length)continue;
  const section=el('details','sheet purchase-group'),header=el('summary','purchase-group-title');
  section.open=!collapsedPurchaseGroups.has(index);
  const count=el('span','purchase-count',String(items.length));count.setAttribute('aria-label','Позиций: '+items.length);
  header.append(el('span','purchase-group-name',purchaseCategories[index][0]),count);
  section.addEventListener('toggle',()=>{
   if(!section.isConnected)return;
   rememberGroup(index,section.open);
   updateToggleAll();
  });
  section.append(header,...items.map(rangeProduct));grid.append(section);
  sections.push([index,section]);
 }
 if(sections.length>1){updateToggleAll();actions.append(toggleAll);}
 return grid;
}
function renderRangeShopping(){
 const saved=prepState.schedule.shopping;
 const current=shoppingSelection??=saved[saved.last]||defaultShoppingRange(saved.last),form=el('form','sheet shopping-range'),actions=el('div','planner-actions');
 for(const [type,title] of [['large','Большая закупка'],['weekly','Докупка на неделю']]){
  const choice=btn(title,'chip',()=>{shoppingSelection=saved[type]||defaultShoppingRange(type);render();});
  choice.setAttribute('aria-pressed',String(current.type===type));actions.append(choice);
 }
 const purchase=plannerInput('date',current.purchase),from=plannerInput('date',current.from),to=plannerInput('date',current.to);
 const submit=el('button','action','Посчитать');submit.type='submit';
 const status=el('p','muted','');status.setAttribute('role','status');
 const dates=el('div','shopping-dates');dates.append(label('Дата закупки',purchase),label('Продукты с',from),label('Продукты по',to),submit);
 form.addEventListener('submit',e=>{
  e.preventDefault();
  if(![purchase,from,to].every(input=>validDate(input.value))||to.value<from.value||to.value>shiftDate(from.value,365)){
   status.textContent='Выбери диапазон от одного до 366 дней.';return;
  }
  saveShoppingSelection({type:current.type,purchase:purchase.value,from:from.value,to:to.value});
 });
 form.append(actions,dates,status);
 if(current.type==='weekly')form.append(el('small','muted','По умолчанию с субботы. Хлеб и молоко в докупку не входят.'));
 app.append(sectionHead('Покупки','Список учитывает меню, праздники, заготовки и запасы дома.'),form);
 if(undoRangePurchase)app.append(btn('Отменить последнюю отметку','action soft purchase-undo',()=>{
  const undo=undoRangePurchase;undoRangePurchase=null;
  if(!undo()){render();app.prepend(el('p','notice','Запас уже изменился. Уточни остаток в разделе «Запасы дома».'));}
 }));
 const entries=rangeDemand(current.from,current.to,current.type);
 const needed=entries.filter(item=>item.missing>1e-6),covered=entries.filter(item=>item.missing<=1e-6);
 if(!entries.length)app.append(el('p','notice','На эти даты нет продуктов для подсчёта. Добавь блюда в меню, праздник или заготовку.'));
 else{
  const header=el('header','purchase-list-heading'),tabs=el('div','planner-actions');
  header.append(el('h3','','Список покупок'),tabs);
  for(const [value,title,items] of [['needed','Докупить',needed],['covered','Уже есть',covered]]){
   const button=btn(title+' · '+items.length,'chip',()=>{
    purchaseView=value;render();app.querySelector('.purchase-list-heading [aria-pressed="true"]')?.focus({preventScroll:true});
   });
   button.setAttribute('aria-pressed',String(purchaseView===value));tabs.append(button);
  }
  app.append(header);
  const visible=purchaseView==='needed'?needed:covered;
  if(visible.length){
   const picker=el('select','purchase-category-select'),categories=new Set(visible.map(purchaseCategory));
   picker.setAttribute('aria-label','Категория продуктов');option(picker,'','Все категории');
   purchaseCategories.forEach(([title],index)=>{if(categories.has(index))option(picker,String(index),title);});
   if(purchaseCategoryFilter&&!categories.has(Number(purchaseCategoryFilter)))purchaseCategoryFilter='';
   picker.value=purchaseCategoryFilter;
   picker.addEventListener('change',()=>{purchaseCategoryFilter=picker.value;render();app.querySelector('.purchase-category-select')?.focus({preventScroll:true});});
   tabs.append(picker);
   app.append(renderGroupedPurchases(purchaseCategoryFilter===''?visible:visible.filter(entry=>purchaseCategory(entry)===Number(purchaseCategoryFilter)),tabs));
  }
  else app.append(el('p','notice',purchaseView==='needed'?'Всё для этих дат уже есть.':'Всё для этих дат ещё нужно купить.'));
 }
 const links=el('div','planner-actions occasion-templates');
 links.append(btn('Запасы дома и купленное','action soft',()=>openInventory('home')),btn('Прежние списки и резервная копия','action soft',()=>switchTab('legacy-shop',true)));
 app.append(links);
}
