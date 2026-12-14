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
 if(isSpread(entry.item.name))return 'Плавленый сыр';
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
function shoppingStamp(s){
 let h=2166136261;
 function visit(o){if(o&&typeof o==='object'){for(const k of Object.keys(o).sort()){visit(k);visit(o[k])}}else for(const c of String(o)+'|')h=Math.imul(h^c.charCodeAt(0),16777619)}
 visit([s.days,s.cooked,s.events,s.products,s.batches,s.family,s.preferences]);return (h>>>0).toString(36);
}
function sanitizedShopping(input){
 const result={last:input?.last==='weekly'?'weekly':'large'};
 for(const type of ['large','weekly']){
  const range=input?.[type];
  if(range&&[range.purchase,range.from,range.to].every(validDate)&&range.from<=range.to&&range.to<=shiftDate(range.from,365)){
   result[type]={type,purchase:range.purchase,from:range.from,to:range.to};
  }
 }
 const shared=input?.shared;
 if(shared&&validDate(shared.from)&&validDate(shared.to)&&Array.isArray(shared.items)&&shared.items.length<=1000&&shared.items.every(a=>Array.isArray(a)&&a.length===7&&a.slice(0,4).every(x=>typeof x==='string'&&x.length<=500)&&a.slice(4).every(Number.isFinite)))result.shared={from:shared.from,to:shared.to,type:shared.type==='weekly'?'weekly':'large',stamp:String(shared.stamp).slice(0,10),items:shared.items};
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
  const key=purchaseIngredientKey(item.name),unit=isSpread(item.name)&&quantity(item).unit==='упак'?'г':shoppingMeasure(quantity(item).unit);
  if(!key||!unit||(type==='weekly'&&routinePurchase.test(key)))return;
  const id=key+'|'+unit,base=productConvert(item.name,amount,quantity(item).unit,unit);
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
  const stock=entries.filter(i=>state.rows[i.id]&&purchaseIngredientKey(i.name)===key&&productConvert(i.name,1,originalPlan(i,state.rows[i.id]).unit,unit)!==null);
  const ownedAmount=stock.reduce((sum,i)=>sum+productConvert(i.name,owned(i,state.rows[i.id]),originalPlan(i,state.rows[i.id]).unit,unit),0);
  const required=record.amount,shortage=Math.max(0,required-ownedAmount);
  const missing=discrete.has(unit)?Math.ceil(shortage-1e-8):Math.ceil(shortage*100-1e-6)/100;
  const supplyItem=stock.find(i=>i.id===item.id)||stock.find(i=>!i.id.startsWith('planned-receipt-'))||item;
  return {...record,required,missing,ownedAmount,supplyItem,row:state.rows[supplyItem.id]||{}};
 }).sort((a,b)=>a.item.name.localeCompare(b.item.name,'ru'));
}
function shoppingLabel(amount,unit){
 if((unit==='г'||unit==='мл')&&amount>=1000){amount/=1000;unit=unit==='г'?'кг':'л';}
 const abbreviations={шт:'шт.',упак:'упак.',пучок:'пуч.',банка:'бан.',головка:'гол.',пачка:'пач.',бутылка:'бут.'};
 return new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(amount)+' '+(abbreviations[unit]||unit);
}
function isSpread(name){
 return /^(?:плавленн?ый сыр|сыр плавленн?ый)(?: в ванночк(?:е|ах)| для тостов| без добавок| сливочный)?$/i.test(String(name).toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim());
}
function productConvert(name,n,from,to){
 if(isSpread(name)){
  const units={'упак':180,'г':1,'кг':1000};
  if(units[from]&&units[to])return n*units[from]/units[to];
 }
 return unitConversion(n,from,to);
}
function purchaseIngredientKey(raw){
 if(isSpread(raw))return 'плавленый сыр';
 const clean=String(raw).toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim().replace(/^(?:сухой|сухая|сухие|сухое) /,'').replace(/ (?:сухой|сухая|сухие|сухое)$/,'');
 if(/^(?:рис|рисовая крупа)$/.test(clean))return 'рис';
 if(/^(?:паста томатная|томатная паста)$/.test(clean))return 'томатная паста';
 if(/^(?:копченая колбаса|колбаса копченая)$/.test(clean))return 'копченая колбаса';
 return foodKey(clean);
}
function receiptRow(amount,unit,total){
 const qty=String(+amount.toFixed(4));
 return {qty,allocatedBoughtQty:qty,stock:qty+' '+unit,have:true,bought:true,price:total==null?'':Number(total).toFixed(2),basis:'total'};
}
function voidReceipt(r,unit){
 if(!r?.bought||!(+r.qty>0)||r.stock!==r.qty+' '+unit||r.allocatedBoughtQty!==r.qty)return null;
 return {...r,qty:'0',allocatedBoughtQty:'0',stock:'0 '+unit,have:false,bought:false,price:''};
}
function saleUnit(unit){return unit==='г'?'кг':unit==='мл'?'л':unit}
function receiptText(r,unit){
 const scale=saleUnit(unit)===unit?1:1000;
 return (+r.qty)+' '+unit+(r.price===''?'':' · '+r.price+' ₽ · '+Number((+r.price*scale/+r.qty).toFixed(2))+' ₽/'+saleUnit(unit));
}
function recentPurchases(entry){
 return Object.entries(prepState.schedule.inventoryItems).filter(([id,i])=>id.startsWith('planned-receipt-')&&state.rows[id]?.bought&&(i.unit===entry.unit||isSpread(i.name)&&i.unit==='упак'&&entry.unit==='г')&&purchaseIngredientKey(i.name)===entry.key).map(([id])=>id).sort().reverse();
}
function undoReceipt(id,unit){
 const next=voidReceipt(state.rows[id],unit);if(!next)return false;
 state.rows[id]=next;saveSchedule();return true;
}
function recordRangePurchase(entry,amount=entry.missing,total=null){
 if(Object.keys(prepState.schedule.inventoryItems).length>=600){alert('Нет места для новой записи в запасах. Покупка не сохранена.');return null;}
 const id='planned-receipt-'+Date.now().toString(36)+'-'+crypto.randomUUID().slice(0,8),unit=entry.unit;
 registerStockItem({id,name:entry.item.name,plan:'0 '+unit,cat:'Продукты по плану'},true);
 state.rows[id]={...receiptRow(amount,unit,total),purchaseDate:shoppingSelection?.purchase||isoToday()};
 return id;
}
function receiptDay(id){
 const stored=state.rows[id]?.purchaseDate;
 if(stored&&validDate(stored))return stored;
 const d=new Date(parseInt(id.split('-')[2],36));
 return Number.isFinite(+d)?new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow'}).format(d):'';
}
function receiptMoney(cents){return (cents/100).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽'}
function receiptDateLabel(d){return d.split('-').reverse().join('.')}
function priceBasket(items,receipts){
 const result=[];
 for(const entry of items){
  if(!entry.missing)continue;
  const unit=entry.unit,per=saleUnit(unit),scale=unit===per?1:1000;
  const qty=isSpread(entry.item.name)&&unit==='г'?Math.ceil(entry.missing/180)*180:entry.missing;
  let cents=null,source='Нет цены';
  for(const rec of receipts){
   if(rec.cents===null||rec.key!==entry.key)continue;
   const n=productConvert(rec.name,rec.qty,rec.unit,unit);
   if(!(n>0))continue;
   cents=Math.round(rec.cents*qty/n);
   source=receiptMoney(Math.round(rec.cents*scale/n))+'/'+per+' · '+receiptDateLabel(rec.date);
   break;
  }
  if(cents===null&&String(entry.row.planPrice??'').trim()&&number(entry.row.planPrice)!=null&&number(entry.row.planPrice)>=0){cents=Math.round(number(entry.row.planPrice)*100);source='Ручной план'}
  entry.budget={cents,source,qty};result.push(entry);
 }
 return result;
}
let receiptPeriod;
function shoppingBudget(current,items){
 const receipts=[];
 for(const [id,i] of Object.entries(prepState.schedule.inventoryItems)){
  const r=state.rows[id];if(!id.startsWith('planned-receipt-')||!r?.bought||!(+r.qty>0))continue;
  const date=receiptDay(id),paid=String(r.price??'').trim()?number(r.price):null;
  receipts.push({id,date,name:i.name,key:purchaseIngredientKey(i.name),unit:i.unit,qty:+r.qty,cents:paid==null||paid<0?null:Math.round(paid*100)});
 }
 receipts.sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
 const box=el('section','sheet basket-budget'),actual=el('div'),forecast=el('div');
 box.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,295px),1fr));gap:18px;margin:12px 0';
 const metric=(title,text,sub)=>{const div=el('div'),sum=el('strong','',text);sum.style.cssText='display:block;font-size:1.55rem;line-height:1.4;margin:3px 0';div.append(el('b','',title),sum,el('small','muted',sub));return div};
 const period=(a,b)=>receiptDateLabel(a)+(a===b?'':' — '+receiptDateLabel(b));
 const lines=()=>{const panel=el('div');panel.style.cssText='max-height:250px;overflow:auto;line-height:1.6;font-size:.88rem;margin-top:8px';return panel};
 const key=[current.type,current.from,current.to,current.purchase].join('|');
 if(receiptPeriod?.key!==key)receiptPeriod={key,from:current.from,to:current.to};
 const totals=el('div'),details=el('details'),controls=el('div','planner-actions'),a=plannerInput('date',receiptPeriod.from),b=plannerInput('date',receiptPeriod.to),body=lines();
 controls.style.marginTop='8px';details.style.marginTop='8px';
 function update(){
  if(!validDate(a.value)||!validDate(b.value)||a.value>b.value){body.textContent='Проверь даты расходов';return}
  receiptPeriod={key,from:a.value,to:b.value};
  const list=receipts.filter(x=>inRange(x.date,a.value,b.value)),priced=list.filter(x=>x.cents!==null);
  const sum=priced.reduce((n,x)=>n+x.cents,0);
  totals.replaceChildren(metric('Потрачено',list.length&&!priced.length?'Нет сумм':receiptMoney(sum),period(a.value,b.value)+(list.length>priced.length?' · Без суммы — '+(list.length-priced.length):'')));
  body.replaceChildren();if(!list.length)body.textContent='За эти даты нет покупок.';
  for(const x of list)body.append(el('div','',receiptDateLabel(x.date)+' · '+x.name+' · '+(x.cents===null?'Без суммы':receiptMoney(x.cents))));
 }
 a.onchange=b.onchange=update;
 controls.append(label('Расходы с',a),label('Расходы по',b),btn('День закупки','chip',()=>{a.value=b.value=current.purchase;update()}),btn('Даты меню','chip',()=>{a.value=current.from;b.value=current.to;update()}));
 details.append(el('summary','','Выбрать даты и посмотреть чеки'),controls,body);actual.append(totals,details);update();
 function estimate(entries,from,to,title){
  const list=priceBasket(entries,receipts),known=list.filter(x=>x.budget.cents!==null),sum=known.reduce((n,x)=>n+x.budget.cents,0);
  const part=metric(title,!entries.length?'Нет списка':!list.length?'Всё есть':!known.length?'Пока нет цен':'≈ '+receiptMoney(sum),period(from,to)+(list.length?' · Учтено '+known.length+' из '+list.length:''));
  if(list.length){
   const d=el('details'),rows=lines();d.style.marginTop='8px';
   d.append(el('summary','',known.length<list.length?'Без цены — '+(list.length-known.length)+' · Расчёт':'Расчёт по продуктам'),rows);
   rows.append(el('small','muted','Из количества по меню вычтены запасы. Цена берётся из последнего чека с суммой. Если её нет, используется ручной план.'));
   for(const e of list){const x=e.budget;rows.append(el('div','',purchaseTitle(e)+' · '+shoppingLabel(x.qty,e.unit)+' · '+(x.cents===null?x.source:receiptMoney(x.cents)+' ('+x.source+')')))}
   part.append(d);
  }
  return part;
 }
 const next=el('details'),nextBody=el('div');next.style.marginTop='8px';next.append(el('summary','','Следующая корзина'),nextBody);
 next.ontoggle=()=>{if(!next.open||nextBody.childElementCount)return;
  const from=shiftDate(current.to,1),to=shiftDate(from,Math.round((Date.parse(current.to)-Date.parse(current.from))/86400000));
  const following=rangeDemand(from,to,current.type);
  for(const item of following){const now=items.find(x=>x.key===item.key&&x.unit===item.unit);if(!now)continue;
   const rest=Math.max(0,item.ownedAmount-now.required),short=Math.max(0,item.required-rest);
   item.missing=discrete.has(item.unit)?Math.ceil(short-1e-8):Math.ceil(short*100-1e-6)/100;
  }
  nextBody.append(estimate(following,from,to,'Прогноз на следующий период'),el('small','muted','По меню на следующие даты. Запасы, нужные для текущего меню, повторно не учитываются.'));
 };
 forecast.append(estimate(items,current.from,current.to,'Осталось купить'),next);
 box.append(actual,forecast);app.append(box);
}
function purchaseLog(){
 const list=Object.entries(prepState.schedule.inventoryItems).filter(([id])=>id.startsWith('planned-receipt-')&&state.rows[id]?.bought).sort(([a],[b])=>b.localeCompare(a));
 if(!list.length)return;
 const box=el('section','sheet'),past=el('details');
 box.style.marginTop='12px';
 past.append(el('summary','','Все покупки и отмена · '+list.length));
 const body=el('div');body.style.cssText='max-height:45vh;overflow:auto';past.append(body);
 for(const [index,[id,i]] of list.entries()){
  const r=state.rows[id],line=el('div','planner-actions'),info=el('div');
  line.style.cssText='display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 0';info.style.flex='1 1 190px';
  const date=new Date(parseInt(id.split('-')[2],36));
  info.append(el('small','muted',(index===0?'Последняя покупка · ':'')+receiptDateLabel(receiptDay(id))),el('div','',(isSpread(i.name)?'Плавленый сыр':i.name)+' · '+receiptText(r,i.unit)));
  line.append(info);
  if(voidReceipt(r,i.unit))line.append(btn('Отменить покупку','action soft purchase-undo',()=>{
   if(state.rows[id]!==r||!undoReceipt(id,i.unit)){render();app.prepend(el('p','notice','Запасы изменились. Проверь покупку ещё раз.'));}
  }));else line.append(el('small','muted','Остаток уже изменился'));
  if(!index)box.append(line);else body.append(line);
 }
 if(list.length>1){past.firstChild.textContent='Предыдущие покупки · '+(list.length-1);box.append(past)}
 app.append(box);
}

function rangeProduct(entry){
 const card=el('article','purchase-line'),info=el('div','purchase-line-name');
 const name=purchaseTitle(entry);
 info.append(el('h4','',name));
 const spread=isSpread(name)&&entry.unit==='г';
 if(spread&&entry.missing)info.append(el('small','muted','Ванночки по 180 г × '+Math.ceil(entry.missing/180)));
 const check=el('input');check.type='checkbox';check.checked=entry.missing<1e-6;check.disabled=check.checked;
 check.addEventListener('change',()=>{
  recordRangePurchase(entry);saveSchedule();app.querySelector('.purchase-undo')?.focus({preventScroll:true});
 });
 const controls=el('div','purchase-line-controls');
 check.setAttribute('aria-label','Куплено / есть: '+name);
 const quantity=el('div','purchase-amount'+(check.checked?' purchase-amount-done':''));
 if(check.checked)quantity.append(el('span','','Всё есть'));
 else quantity.append(el('span','','Купить'),el('strong','',shoppingLabel(entry.missing,entry.unit)));
 controls.append(label('Куплено / есть',check));
 const prices=el('details','purchase-prices'),unit=entry.unit,per=saleUnit(unit),history=recentPurchases(entry);
 prices.append(el('summary','','Количество и цены'),el('p','','По плану '+shoppingLabel(discrete.has(unit)?Math.ceil(entry.required-1e-8):entry.required,unit)+' · Дома '+shoppingLabel(entry.ownedAmount,unit)));
 for(const id of history){
  const r=state.rows[id],unit=prepState.schedule.inventoryItems[id].unit,line=el('p','','Куплено '+receiptText(r,unit)+' ');
  if(voidReceipt(r,unit))line.append(btn('Отменить покупку','chip',()=>{undoReceipt(id,unit)}));
  prices.append(line);
 }
 const form=el('form'),fields=el('div');fields.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:12px 0';
 function field(title,value='',min=0){const input=el('input');input.type='number';input.inputMode='decimal';input.step='any';input.min=min;input.value=value;input.style.cssText='width:100%;min-width:0;display:block;margin-top:4px';fields.append(label(title,input));return input}
 const q=field('Взяла, '+unit,entry.missing||'',discrete.has(unit)?1:0.0001),plan=field('План, ₽',entry.budget?.cents!=null?(entry.budget.cents/100).toFixed(2):''),total=field('Сумма, ₽'),rate=field('Цена, ₽/'+per);
 q.required=true;if(discrete.has(unit)){q.step='1';q.inputMode='numeric'}q.max=100000000;
 total.step='0.01';rate.step='0.01';
 let byRate=false;
 function calc(){const n=+q.value/(per===unit?1:1000),source=byRate?rate:total,target=byRate?total:rate;target.value=n>0&&source.value!==''?(byRate?+rate.value*n:+total.value/n).toFixed(2):''}
 q.oninput=calc;total.oninput=()=>{byRate=false;calc()};rate.oninput=()=>{byRate=true;calc()};
 if(entry.budget?.cents!=null&&entry.budget.source!=='Ручной план'){
  plan.readOnly=true;prices.append(el('small','muted','По последнему чеку · '+entry.budget.source));
 }
 plan.onchange=()=>{if(plan.checkValidity()){registerStockItem(entry.supplyItem,true);(state.rows[entry.supplyItem.id]??={}).planPrice=plan.value;persist();const summary=app.querySelector('.basket-budget');if(summary){const anchor=summary.nextSibling;summary.remove();shoppingBudget(shoppingSelection,rangeDemand(shoppingSelection.from,shoppingSelection.to,shoppingSelection.type));app.insertBefore(app.lastChild,anchor)}}};
 const save=el('button','action','Записать покупку');save.type='submit';if(spread)form.append(btn('Взяла целые ванночки по 180 г','chip',()=>{q.value=Math.max(1,Math.ceil(entry.missing/180))*180;calc()}));form.append(fields,save);prices.append(form);
 form.onsubmit=e=>{e.preventDefault();if(discrete.has(unit)&&!Number.isInteger(+q.value))return;recordRangePurchase(entry,+q.value,total.value===''?null:+total.value);saveSchedule()};
 if(entry.budget?.cents!=null)info.append(el('small','muted','План ≈ '+receiptMoney(entry.budget.cents)));
 if(history.length)info.append(el('small','muted','Взяла '+receiptText(state.rows[history[0]],prepState.schedule.inventoryItems[history[0]].unit)));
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
 const entries=rangeDemand(current.from,current.to,current.type);
 shoppingBudget(current,entries);purchaseLog();
 // Share the gross demand. New receipts are applied separately by both clients.
 const shared={from:current.from,to:current.to,type:current.type,stamp:shoppingStamp(prepState.schedule),items:entries.map(e=>{
  const receipts=recentPurchases(e).reduce((n,id)=>n+productConvert(e.item.name,homeQuantity(itemIndex.get(id),state.rows[id]),prepState.schedule.inventoryItems[id].unit,e.unit),0);
  return [e.key,e.item.name,purchaseTitle(e),e.unit,e.required,Math.max(0,+(e.ownedAmount-receipts).toFixed(6)),purchaseCategory(e)];
 })};
 if(JSON.stringify(saved.shared)!==JSON.stringify(shared)&&sanitizedShopping({shared}).shared){saved.shared=shared;persist()}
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
