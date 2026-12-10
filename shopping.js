'use strict';

let shoppingSelection;
const inRange=(date,from,to)=>date>=from&&date<=to;
const routinePurchase=/^(?:молоко(?: |$)|хлеб(?: |$)|батон(?: |$)|багет(?: |$))/;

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
  if(!item||!Number.isFinite(amount)||amount<=0)return;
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
 return [...demand.values()].map(record=>{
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
 return new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(amount)+' '+unit;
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
 const card=el('article','sheet purchase-line'),info=el('div');
 info.append(el('h3','',entry.item.name),el('p','muted','Нужно '+shoppingLabel(entry.required,entry.unit)+' · Есть '+shoppingLabel(entry.ownedAmount,entry.unit)));
 const check=el('input');check.type='checkbox';check.checked=entry.missing<1e-6;check.disabled=check.checked;
 check.addEventListener('change',()=>{
  undoRangePurchase=recordRangePurchase(entry);saveSchedule();app.querySelector('.purchase-undo')?.focus({preventScroll:true});
 });
 const controls=el('div','purchase-line-controls');
 controls.append(el('strong','',check.checked?'Всё есть':shoppingLabel(entry.missing,entry.unit)),label('Куплено / есть',check));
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
 prices.append(el('summary','','Цены'),priceFields);card.append(info,controls,prices);return card;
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
 if(!entries.length)app.append(el('p','notice','На эти даты нет продуктов для подсчёта. Добавь блюда в меню, праздник или заготовку.'));
 const results=el('div','planner-list purchase-results');entries.sort((a,b)=>Number(b.missing>1e-6)-Number(a.missing>1e-6));
 for(const entry of entries)results.append(rangeProduct(entry));
 app.append(results);
 const links=el('div','planner-actions occasion-templates');
 links.append(btn('Запасы дома и купленное','action soft',()=>openInventory('home')),btn('Прежние списки и резервная копия','action soft',()=>switchTab('legacy-shop',true)));
 app.append(links);
}
