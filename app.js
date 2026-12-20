'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const num=n=>n.toLocaleString('en-US');
const norm=s=>(s||'').trim().replace(/\s+/g,' ').toLowerCase();
const today=(d=new Date())=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const later=n=>{const d=new Date();d.setDate(d.getDate()+n);return today(d)};
const day=s=>s?new Date(s+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'—';
const paths={
 overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 people:'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M16 4a3.5 3.5 0 0 1 0 7 M17 14q5 1 5 7',
 outreach:'M3 10 21 3 14 21l-3-8-8-3z M11 13 21 3',
 feedback:'M3 4h18v13H9l-6 4z M8 9h8 M8 13h5',
 company:'M3 21h18M5 21V4h10v17m0-13h4v13M9 8h2m-2 4h2m-2 4h2',
 star:'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
 pulse:'M2 12h5l3-8 4 16 3-8h5',
 download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
 lock:'M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3 M12 14v3'
};
const icon=k=>'<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="'+paths[k]+'"/></svg>';
const B=(label,action,cls='',v='')=>'<button class="'+cls+'" data-do="'+action+'" data-val="'+esc(v)+'">'+label+'</button>';
const link=(label,url)=>'<a href="'+esc(url)+'" rel="noopener noreferrer" target="_blank">'+esc(label)+' ↗</a>';
const optionList=(list,selected)=>list.map(x=>'<option '+(x===selected?'selected':'')+'>'+esc(x)+'</option>').join('');
const field=(label,id,value='',type='text')=>'<label class="field">'+label+'<input id="'+id+'" type="'+type+'" value="'+esc(value)+'" maxlength="300"></label>';
const textarea=(label,id,value='',placeholder='')=>'<label class="field">'+label+'<textarea id="'+id+'" rows="4" maxlength="2000" placeholder="'+esc(placeholder)+'">'+esc(value)+'</textarea></label>';
const header=(title,desc,action='')=>'<div class="between heading"><div><div class="eyebrow">NETWORK / '+esc(page.toUpperCase())+'</div><h1>'+title+'</h1><p>'+esc(desc)+'</p></div><div class="row">'+action+'</div></div>';
const colors=['#50efd1','#7facff','#bf9aff','#ffbd72','#94a9c3'];
const groups=['Recruiting','AI & data','Leadership','Research','Other'];
const patterns=[/recruit|staffing|talent acquisition|bench sales|sourcer/i,/\b(ai|ml|llm|nlp|data|genai)\b|machine learning/i,/founder|director|president|chief|\b(ceo|cto|vp|coo)\b/i,/research|professor|ph\.?d/i];
function classify(r){r[6]=groups.filter((_,i)=>patterns[i]?.test(r[2]));if(!r[6].length)r[6]=['Other'];return r}
const statuses=['Saved','Sent','Replied','Meeting','Closed','Invitation sent'];
const fees=['Unknown','No upfront fee confirmed','Fee requested','Not applicable'];
const labels={overview:'Overview',people:'People',outreach:'Outreach',feedback:'Feedback'};
const key='signal.network.v1.'+(window.privateSeed?'personal':'web');
const disk={get(k,def){try{return JSON.parse(localStorage.getItem(key+k))??def}catch{return def}},
 put(k,x){try{localStorage.setItem(key+k,JSON.stringify(x));return true}catch{return false}},
 clear(k){try{localStorage.removeItem(key+k)}catch{}}};
let net=disk.get('data',null) || (window.privateSeed ? structuredClone(window.privateSeed) : sampleNetwork());
let remember=!!disk.get('data',null);
let reviews=disk.get('reviews',[]),events=disk.get('activity',[]),opt=disk.get('opt',false);
let page='overview',filter='',query='',company='',month='',chat='All histories',sort='Newest first',offset=0,chart='Companies',statusFilter='',backup=null,pending=null,toastTimer;
const dialog=$('modal'), main=$('main');
const modal=(title,body)=>{
 dialog.innerHTML='<div class="between"><h2 id="modalTitle">'+esc(title)+'</h2>'+B('Close','close','bare')+'</div>'+body+'<p class="warn" id="error" role="alert"></p>';
 if(!dialog.open)dialog.showModal();dialog.scrollTop=0
};
function toast(s){clearTimeout(toastTimer);$('notice').textContent=s;toastTimer=setTimeout(()=>$('notice').textContent='',4000)}
function fail(s){if(dialog.open&&$('error'))$('error').textContent=s;else toast(s)}
function track(action){if(!opt)return;events.push({at:new Date().toISOString(),action});events=events.slice(-500);disk.put('activity',events)}
function save(){
 if(remember&&!disk.put('data',net)){remember=false;disk.clear('data');toast('Storage unavailable. Export a backup before closing.')}
}
function update(action){save();track(action);dialog.close();render()}
function download(filename,content,type='application/json'){
 const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000)
}
function maskLink(url){return /^https:\/\/www\.linkedin\.com\/(?:in|company)\/[^/?#\s]+\/?$/i.test(url||'')?url:''}
function isDue(c){return c.due&&c.due<=today()&&c.status!=='Closed'}
function clearFilters(){filter=query=company=month=statusFilter='';chat='All histories';sort='Newest first';offset=0}
function go(p){if(location.hash!=='#'+p){history.pushState(null,'','#'+p);openPage()}else render()}
function openPage(){page=Object.hasOwn(labels,location.hash.slice(1))?location.hash.slice(1):'overview';render();window.scrollTo(0,0);track('View '+labels[page])}
function render(){
 $('nav').innerHTML=Object.entries(labels).map(([id,n])=>'<a href="#'+id+'" '+(id===page?'aria-current="page" class="active"':'')+'>'+icon(id)+n+'</a>').join('');
 $('saveState').textContent=remember?'Saved in this browser • Unencrypted':net.mode==='Demo'?'Sample network • No account required':'Session changes only • Back up edits before closing';
 if(page==='overview')overview();
 if(page==='people')directory();
 if(page==='outreach')outreach();
 if(page==='feedback')feedback();
}
function buckets(rows,fn){const m=new Map;for(const row of rows){const k=fn(row);if(k)m.set(k,(m.get(k)||0)+1)}return [...m].sort((a,b)=>b[1]-a[1])}
function spark(rows){
 const b=buckets(rows,r=>r[3]?.slice(0,7)).sort((a,b)=>a[0].localeCompare(b[0])).slice(-12);
 if(b.length<2)return '';
 const max=Math.max(...b.map(x=>x[1]));
 const d=b.map((x,i)=>(i?'L':'M')+(i/(b.length-1)*100).toFixed(1)+' '+(30-26*x[1]/max).toFixed(1)).join(' ');
 return '<svg class="spark" viewBox="0 0 102 34" aria-hidden="true"><path d="'+d+' L100 34H0Z" fill="currentColor" opacity=".08"/><path d="'+d+'" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>'
}
function metric(i,title,k,rows,detail,action,val=''){
 return '<button class="metric" style="--tone:'+colors[i]+'" data-do="'+action+'" data-val="'+esc(val)+'"><span class="stathead">'+title+icon(k)+'</span><strong>'+num(rows.length)+'</strong>'+spark(rows)+'<small>'+detail+'</small></button>'
}
function overview(){
 const d=net.rows,t=net.contacts,due=t.filter(isDue),orgs=buckets(d,r=>r[1]),active=d.filter(r=>r[5]>0);
 const badge='<span class="badge '+(net.mode==='Demo'?'demo':'')+'"><i class="dot"></i>'+esc(net.mode)+' data</span>';
 main.innerHTML=header('Network overview',(net.mode==='Demo'?'Try this sample network or add your own LinkedIn export.':'Snapshot updated '+day(net.date)+' · Changes stay on this device.'),badge+B('Explore archive','archive')+B(icon('lock')+' Data controls','sources'))+
 '<section class="grid kpis">'+metric(0,'Connections','people',d,num(orgs.length)+' companies','group')+
 metric(1,'Recruiting','company',d.filter(r=>r[6].includes(groups[0])),'Matched by title','group',groups[0])+
 metric(2,'AI & data','pulse',d.filter(r=>r[6].includes(groups[1])),'Matched by title','group',groups[1])+
 metric(3,'Outreach','outreach',t.map(x=>['','','',x.date]),due.length+' follow-ups due','pipeline')+'</section>'+
 '<section class="grid charts"><article class="panel graph"><div class="between"><h2>Network map</h2><span class="mono">01 / ROLE CLUSTERS</span></div><div class="map">'+networkMap(d)+'</div><small>Select a group to explore · Titles can match multiple groups</small></article><article class="panel" id="distribution"></article></section>'+
 '<section class="panel"><div class="between"><h2>Recent connections</h2>'+B('View all →','group','bare')+'</div><div style="height:13px"></div>'+table(d.map((r,i)=>[r,i]).sort((a,b)=>b[0][3].localeCompare(a[0][3])).slice(0,5))+'</section>'+
 '<div class="box"><div class="between"><h3>Data coverage</h3>'+B('Explore source data →','sources','bare')+'</div><p>'+num(active.length)+' records with message history · '+num(d.filter(r=>!r[2]).length)+' without job titles · '+num(d.filter(r=>!r[1]).length)+' without companies. Sparklines reflect monthly additions over up to 12 active months.</p></div>';
 bars()
}
// Each cluster represents a category, not actual edges between people.
function networkMap(rows){
 const centers=[[137,83],[499,74],[522,200],[117,205],[307,240]];
 let draw='',text='',seed=170;
 const rand=()=>((seed=seed*16807%2147483647)/2147483647);
 for(const [i,g] of groups.entries()){
   const [x,y]=centers[i],c=colors[i],n=rows.filter(r=>r[6].includes(g)).length;
   const total=n?Math.min(84,Math.ceil(Math.sqrt(n)*4.2)):0;
   const points=[[x,y]];
   draw+='<g stroke="'+c+'" fill="'+c+'"><path d="M320 133 Q'+x+' 132 '+x+' '+y+'" fill="none" stroke-opacity=".6" stroke-dasharray="3 4"/>';
   for(let j=0;j<total;j++){
     const a=rand()*6.283,r=9+Math.pow(rand(),.73)*66,px=x+Math.cos(a)*r*1.45,py=y+Math.sin(a)*r*.71;
     let closest=points.slice().sort((a,b)=>Math.hypot(a[0]-px,a[1]-py)-Math.hypot(b[0]-px,b[1]-py)).slice(0,3);
     for(let [cx,cy] of closest)draw+='<path stroke-opacity=".24" stroke-width=".75" d="M'+px+' '+py+'L'+cx+' '+cy+'"/>';
     draw+='<circle cx="'+px+'" cy="'+py+'" r="'+(1+rand()*1.45)+'" opacity="'+(.4+rand()*.6)+'" stroke="none"/>';
     points.push([px,py])
   }
   const w=144;
   draw+='</g>';
   text+='<g tabindex="0" role="button" aria-label="'+esc(g)+' '+n+'" data-do="group" data-val="'+esc(g)+'" transform="translate('+x+' '+y+')"><ellipse class="halo" rx="90" ry="24" fill="'+c+'" opacity=".09"/><rect x="-72" y="-14" width="'+w+'" height="28" rx="6" fill="#0d1c2a" stroke="'+c+'" stroke-opacity=".66"/><text x="0" y="5" text-anchor="middle" fill="'+c+'" font-size="14" font-weight="550">'+esc(g)+' · '+num(n)+'</text></g>'
 }
 return '<svg viewBox="0 0 640 285" aria-label="Network grouped by title"><g fill="none" stroke="#578aa6" opacity=".28"><ellipse cx="320" cy="137" rx="272" ry="116" stroke-dasharray="2 6"/><circle cx="320" cy="133" r="87" stroke-dasharray="2 5"/><circle cx="320" cy="133" r="70"/></g>'+draw+text+'<circle cx="320" cy="133" r="58" fill="#0b202c" stroke="#45d6bf"/><circle cx="320" cy="133" r="64" fill="none" stroke="#48ebd3" stroke-width="3" stroke-dasharray="72 28" opacity=".65"/><text x="320" y="137" text-anchor="middle" font-size="28" font-weight="700" fill="white">'+num(rows.length)+'</text><text x="320" y="155" font-size="10" fill="#72eed7" letter-spacing="2" text-anchor="middle">PEOPLE</text></svg>'
}
function bars(){
 let companies=chart==='Companies',a=buckets(net.rows,r=>companies?r[1]:r[3].slice(0,7));
 if(!companies)a.sort((a,b)=>a[0].localeCompare(b[0]));
 a=companies?a.slice(0,6):a.slice(-6);
 let max=Math.max(...a.map(x=>x[1]));
 $('distribution').innerHTML='<div class="between"><h2>'+(companies?'Top companies':'New connections')+'</h2><div class="segment">'+['Companies','Growth'].map(x=>B(x,'chart',x===chart?'active':'',x)).join('')+'</div></div>'+
 (!a.length?'<p class="empty">No data in this snapshot</p>':companies?'<div class="bars">'+a.map(([k,n])=>B('<span class="between"><span>'+esc(k)+'</span><span class="number">'+n+'</span></span><div class="track"><div style="width:'+n/max*100+'%"></div></div>','company','',k)).join('')+'</div>':'<div class="trend">'+a.map(([k,n])=>B(n+'<i style="height:'+n/max*155+'px"></i>'+day(k+'-01').slice(0,3)+' '+k.slice(2,4),'month','',k)).join('')+'</div><small>Latest six months with additions</small>')
}
function person(name,i,action='detail'){
 const initials=(name||'?').split(/\s+/).slice(0,2).map(x=>Array.from(x)[0]).join('').toUpperCase();
 return B('<span class="avatar" style="color:'+colors[i%5]+'">'+esc(initials)+'</span>'+esc(name||'Name unavailable'),action,'person',i)
}
function table(a){
 if(!a.length)return '<p class="empty">No matches. Try a shorter search or clear filters.</p>';
 return '<div class="table"><table><thead><tr><th>Connection</th><th>Company</th><th>Position</th><th>Connected</th><th>Messages</th><th></th></tr></thead><tbody>'+a.map(([r,i])=>'<tr><td>'+person(r[0],i)+'</td><td>'+esc(r[1]||'—')+'</td><td class="muted">'+esc(r[2]||'—')+'</td><td class="date">'+day(r[3])+'</td><td>'+r[5]+'</td><td>'+(r[4]?link('Profile',maskLink(r[4])):'')+'</td></tr>').join('')+'</tbody></table></div>'
}
function directory(){
 main.innerHTML=header('People','Search your directory and select a name to review or update a contact.',B(icon('download')+' Export results','export'))+'<section class="panel"><div class="tools"><input type="search" id="search" placeholder="Search names, companies or roles" aria-label="Search people" value="'+esc(query)+'"><select aria-label="Sort people" id="sort">'+optionList(['Newest first','Name A–Z','Most messages'],sort)+'</select><select id="chat" aria-label="Filter people">'+optionList(['All histories','Has messages','No matched messages','Missing title or company','Has email'],chat)+'</select>'+B('Reset','reset')+'</div><div class="tools" id="tags"></div><div id="results"></div></section>';
 $('search').oninput=e=>{query=e.target.value;offset=0;showRows()};$('search').onchange=()=>track('Search directory');
 $('sort').onchange=e=>{sort=e.target.value;offset=0;showRows()};$('chat').onchange=e=>{chat=e.target.value;offset=0;showRows()};showRows()
}
function filtered(){
 return net.rows.map((r,i)=>[r,i]).filter(([r])=>(!filter||r[6].includes(filter))&&(!company||r[1]===company)&&(!month||r[3].startsWith(month))&&norm(r.slice(0,3).join(' ')).includes(norm(query))&&(chat==='All histories'||(chat==='Has messages'?r[5]>0:chat==='No matched messages'?!r[5]:chat==='Has email'?!!r[7]:!r[1]||!r[2]))).sort(([a],[b])=>sort==='Name A–Z'?a[0].localeCompare(b[0]):sort==='Most messages'?b[5]-a[5]:b[3].localeCompare(a[3]))
}
function showRows(){
 const a=filtered();offset=Math.min(offset,Math.max(0,Math.floor((a.length-1)/25)*25));
 $('tags').innerHTML=['',...groups].map(g=>B(esc(g||'All')+' · '+num(g?net.rows.filter(r=>r[6].includes(g)).length:net.rows.length),'tag','pill '+(g===filter?'active':''),g)).join('')+((company||month)?B(esc(company||month)+' ×','clearScope','pill active'):'');
 const pager='<div class="between pager"><small>'+(a.length?(offset+1)+'–'+Math.min(offset+25,a.length)+' of '+num(a.length):'0 matches')+'</small><div class="row"><button data-do="prev" '+(!offset?'disabled':'')+'>Previous</button><button data-do="next" '+(offset+25>=a.length?'disabled':'')+'>Next</button></div></div>';
 $('results').innerHTML=table(a.slice(offset,offset+25))+pager
}
function detail(i){
 const r=net.rows[i]||['','','','','',0,[]];
 modal(i<0?'Add a person':'Contact details','<p>'+num(r[5])+' matched messages '+(r[4]?' · '+link('LinkedIn profile',maskLink(r[4])):'')+'</p>'+
 field('Full name','pName',r[0])+field('Company','pCompany',r[1])+field('Position','pTitle',r[2])+field('Email shared with you','pEmail',r[7]||'','email')+field('LinkedIn profile URL','pUrl',r[4],'url')+field('Connected on','pDate',r[3],'date')+
 '<div class="actions">'+B('Save contact','savePerson','primary',i)+(i<0?'':B('Track outreach','track','',i))+'</div><small>Only enter contact information you have permission to keep. Tracking a person does not send a message.</small>');track('Open contact')
}
function savePerson(i){
 const old=net.rows[i],v=id=>$(id).value.trim(),url=v('pUrl');
 if(!v('pName'))return fail('Enter a name.');
 if(url&&!maskLink(url))return fail('Use a full https://www.linkedin.com/in/ or /company/ URL without query parameters.');
 if(!$('pEmail').checkValidity())return fail('Check the email address.');
 const r=classify([v('pName'),v('pCompany'),v('pTitle'),v('pDate'),url,old?.[5]||0,[],v('pEmail')]);
 if(url&&net.rows.some((x,j)=>j!==i&&norm(x[4])===norm(url)))return fail('That profile already exists. Search for it to edit the record.');
 if(i<0){if(net.mode==='Demo'){backup=net;net={rows:[],contacts:[],mode:'Local',categories:[],insights:[],date:today()}}net.rows.push(r)}
 else {net.rows[i]=r;if(old[4])for(const c of net.contacts)if(c.url===old[4])Object.assign(c,{name:r[0],company:r[1],title:r[2],url})}
 net.date=today();update('Save contact')
}
function outreach(){
 const list=net.contacts.map((c,i)=>[c,i]).filter(([c])=>!statusFilter||(statusFilter==='Due'?isDue(c):c.status===statusFilter)).sort(([a],[b])=>Number(!!isDue(b))-Number(!!isDue(a))||(a.due||'z').localeCompare(b.due||'z')||b.date.localeCompare(a.date));
 main.innerHTML=header('Outreach','Manual log · Select a name to update fees, replies or your next follow-up.',B('＋ Log outreach','edit','primary',-1))+
 '<section class="panel"><div class="tools">'+['','Due',...statuses].map(s=>B((s||'All')+' · '+net.contacts.filter(c=>!s||(s==='Due'?isDue(c):c.status===s)).length,'status','pill '+(s===statusFilter?'active':''),s)).join('')+'</div>'+
 (!list.length?'<p class="empty">No matching entries.</p>':'<div class="table"><table><thead><tr><th>Contact</th><th>Organization</th><th>Status</th><th>Logged</th><th>Fee policy</th><th>Follow-up</th><th>Actions</th></tr></thead><tbody>'+list.map(([c,i])=>'<tr><td>'+person(c.name,i,'edit')+'</td><td>'+esc(c.company||'—')+'</td><td class="green">'+esc(c.status)+'</td><td class="date">'+day(c.date)+'</td><td>'+esc(c.fee||'Unknown')+'</td><td class="date '+(isDue(c)?'warn':'')+'">'+(c.status==='Closed'?'—':day(c.due))+'</td><td><div class="row">'+(isDue(c)?B('Snooze 7d','snooze','bare',i):'')+B('Edit','edit','bare',i)+'</div></td></tr>').join('')+'</tbody></table></div>')+'</section><div class="box">These entries do not sync with LinkedIn. Confirm replies and costs directly before updating a record. Due dates use the local calendar.</div>'
}
function edit(i,r){
 const c=net.contacts[i]||{name:r?.[0],company:r?.[1],url:r?.[4],date:today(),status:'Saved'};
 modal('Outreach record',(c.url?link('Open profile',maskLink(c.url)):'')+field('Contact','oName',c.name)+field('Company','oOrg',c.company)+
 '<label class="field">Stage<select id="stage">'+optionList(statuses,c.status)+'</select></label><label class="field">Candidate fees<select id="fee">'+optionList(fees,c.fee)+'</select></label>'+
 field('Logged on','date',c.date,'date')+field('Next follow-up','due',c.due,'date')+textarea('Private notes','note',c.note)+
 '<div class="actions">'+B('Save entry','saveEntry','primary',i)+(i<0?'':B('Remove','removeEntry','',i))+'</div>');
 $('oName').dataset.url=c.url||''
}
function entry(i){
 if(!$('oName').value.trim()||!$('date').value)return fail('A name and date are required.');
 const c={name:$('oName').value.trim(),url:$('oName').dataset.url,company:$('oOrg').value,status:$('stage').value,date:$('date').value,due:$('due').value,note:$('note').value,fee:$('fee').value};
 if(i===-1)net.contacts.unshift(c);else net.contacts[i]=c;statusFilter='';update('Log outreach');go('outreach')
}
function feedback(){
 const rated=reviews.filter(x=>x.kind==='Review');
 main.innerHTML=header('Feedback & activity','Private on this device. Nothing is sent automatically.')+
 '<section class="grid half"><article class="panel stack"><h2>Leave a review</h2><p>Record a rating or send yourself a feature idea. Keep private information out of feedback.</p>'+
 '<label class="field">Type<select id="kind">'+optionList(['Review','Idea','Issue'],'Review')+'</select></label><label class="field" id="scoreLabel">Rating<select id="score"><option value="">Choose a rating</option>'+[5,4,3,2,1].map(x=>'<option value="'+x+'">'+'★'.repeat(x)+' · '+x+'/5</option>').join('')+'</select></label>'+
 textarea('Your feedback','review','','What worked well? What could improve?')+B('Save on this device','addReview','primary')+
 '<p>Want to tell the project owner? '+link('Open a public GitHub review','https://github.com/iamomer2707/signal-network/issues/new?template=review.yml')+'. Only submit what you want to publish on GitHub.</p></article>'+
 '<article class="panel"><h2>Interaction log</h2><p>Optional · Keeps the latest 500 actions with timestamps in this browser. No names, searches, notes, addresses or message contents are logged.</p><label class="row box"><input type="checkbox" id="opt" '+(opt?'checked':'')+'>Record interactions locally</label><div id="eventList"></div><div class="actions">'+B('Inspect & export','events')+B('Clear activity','wipeEvents')+'</div></article></section>'+
 '<section class="panel"><div class="between"><h2>Local feedback · '+reviews.length+'</h2>'+B('Preview & export','reviews')+'</div><p>'+(rated.length?'Your average rating is '+(rated.reduce((a,v)=>a+v.rating,0)/rated.length).toFixed(1)+' / 5.':'No ratings saved here yet.')+'</p>'+reviews.map((x,i)=>'<div class="box"><div class="between"><strong>'+esc(x.kind)+' '+(x.rating?'★'.repeat(x.rating):'')+'</strong><small>'+day(x.date)+'</small>'+B('Delete','removeReview','bare',i)+'</div><p>'+esc(x.text)+'</p></div>').join('')+'</section>';
 $('kind').onchange=()=>$('scoreLabel').style.display=$('kind').value==='Review'?'grid':'none';
 $('opt').onchange=e=>{opt=e.target.checked;disk.put('opt',opt);track('Enable activity log');eventList()};eventList()
}
function eventList(){
 $('eventList').innerHTML='<p>'+events.length+' events on this device</p>'+events.slice(-7).reverse().map(x=>'<div class="between"><span>'+esc(x.action)+'</span><small>'+new Date(x.at).toLocaleString()+'</small></div>').join('')
}
function inspectLog(kind){
 const data=kind==='reviews'?reviews:events;
 modal(kind==='reviews'?'Review export':'Activity export','<p>Inspect this JSON before sharing. Written feedback includes exactly what you typed.</p><pre class="box">'+esc(JSON.stringify(data,null,2))+'</pre>'+B('Download JSON','exportLog','primary',kind))
}
function controls(){
 modal('Data & privacy','<p>'+esc(net.mode)+' · '+num(net.rows.length)+' records · '+day(net.date)+'</p><div class="box"><h3>Local storage</h3><p>Imports are held in memory by default. Saving keeps an unencrypted copy in this browser, including your notes and any imported emails. Avoid shared devices.</p>'+
 B(remember?'Stop saving & remove browser copy':'Remember on this device','remember')+
 '<small>Feedback and activity have separate controls. Removing the browser copy does not erase files on disk.</small></div>'+
 '<div class="actions">'+B('Back up network','backup','primary')+B('Open file','import')+(backup?B('Undo last import','undo'):'')+B('Reset workspace','resetWorkspace')+'</div>'+
 '<p>Backups include contacts, email addresses if present, notes and outreach. Keep the file private. Load it from Add data to restore.</p>'+
 '<h3>Coverage</h3><p>'+net.rows.filter(r=>r[7]).length+' shared emails · '+net.rows.filter(r=>!r[0]).length+' unnamed connections. No emails are inferred. Role groups are title keyword matches, not verified qualifications.</p>'+
 (net.categories.length?'<div class="box"><h3>Last archive</h3>'+net.categories.map(x=>'<div class="between"><span>'+esc(x.name)+'</span><span class="number">'+esc(x.count)+'</span></div>').join('')+'</div>'+net.insights.map(x=>'<p>'+esc(x)+'</p>').join(''):'')+
 '<p>Message counts include group threads matched by profile URL. A zero may mean no match or missing history. Message text is never imported. Data views use source records, not a live feed.</p>'+B('Manage activity and reviews','openFeedback','bare'))
}
function intake(){
 modal('Add network data','<p>Start with an older file to keep job titles and companies. Merge newer files to fill gaps without erasing details. All parsing runs in this browser.</p>'+
 '<label class="row box"><input type="checkbox" id="includeEmail">Include email addresses shared with me</label>'+
 '<label class="field">LinkedIn ZIP, CSV, contacts vCard or Signal JSON backup<input type="file" id="file" accept=".zip,.csv,.vcf,.json"></label>'+
 '<small>Choose a full archive with Connections.csv, a connections or address book CSV, or a .vcf file. No upload to this site.</small>'+
 '<div class="actions">'+B('Read file & preview','loadFile','primary')+B('Explore ZIP only','archive')+B('Add one person','newPerson')+'</div>'+
 '<details><summary>Paste contact updates</summary>'+textarea('One person per block, separated by a blank line','pasted','','Full name\\nML engineer at Example\\nhttps://www.linkedin.com/in/example'.replaceAll('\\\\n','\\n'))+B('Preview pasted data','paste')+'</details>'+
 '<details id="direct"><summary>Connect LinkedIn · availability</summary><p>LinkedIn restricts the connections API to approved apps. The public site has no access to your account. The optional local connector retrieves only permitted names and IDs, not private profile fields.</p><div id="oauth">'+link('Set up an approved local connector','https://github.com/iamomer2707/signal-network/blob/main/CONNECT.md')+'</div></details>'+
 '<p>'+link('LinkedIn data settings','https://www.linkedin.com/mypreferences/d/download-my-data')+' · '+link('Export help','https://www.linkedin.com/help/linkedin/answer/a566336/exporting-connections-from-linkedin')+'</p>');
 if(location.hostname==='127.0.0.1'||(location.protocol==='https:'&&!location.hostname.endsWith('github.io')))connector()
}
async function connector(){
 try{
  const a=await (await fetch('/api/status')).json();if(!a.configured||!$('oauth'))return;
  $('direct').open=true;
  $('direct').querySelector('p').textContent=a.canReadConnections?'Permission requested for accessible first-degree connection names only.':'Permission requested to display your own name only. Import connections separately.';
  $('oauth').innerHTML=a.connected?((a.canReadConnections?B('Preview permitted connections','sync'):'Linked as '+esc(a.profileName)+' ')+B('Disconnect','disconnect')):'<a href="/auth/linkedin">Authorize with LinkedIn ↗</a>'
 }catch{}
}
function rowFromBackup(r,email){
 if(!Array.isArray(r)||r.length<5||!r.slice(0,5).every(x=>typeof x==='string'))throw Error('Invalid contact in backup.');
 return classify([r[0],r[1],r[2],/^\d{4}-\d\d-\d\d$/.test(r[3])?r[3]:'',maskLink(r[4]),Number.isSafeInteger(r[5])?r[5]:0,[],email&&typeof r[7]==='string'?r[7]:''])
}
function readBackup(text,email){
 const x=JSON.parse(text);
 if(x.format!=='signal-1'||!Array.isArray(x.rows)||!Array.isArray(x.contacts))throw Error('Choose a Signal network backup.');
 const contacts=x.contacts.map(c=>{
  if(typeof c.name!=='string'||typeof c.date!=='string'||!statuses.includes(c.status))throw Error('Invalid outreach record.');
  return {name:c.name,date:c.date,due:String(c.due||''),company:String(c.company||''),status:c.status,fee:String(c.fee||'Unknown'),note:String(c.note||''),url:maskLink(c.url)}
 });
 return {rows:x.rows.map(r=>rowFromBackup(r,email)),contacts,restore:true,categories:[],insights:[]}
}
async function loadFile(paste=false){
 const opts={includeEmail:$('includeEmail').checked};
 if(paste)return preview({rows:ContactCards.parse($('pasted').value,opts)});
 const f=$('file').files[0];if(!f)return fail('Select a file first.');
 if(!/\.zip$/i.test(f.name)&&f.size>16*1024*1024)return fail('Choose a file smaller than 16 MiB.');
 $('error').textContent='Reading locally…';
 if(/\.zip$/i.test(f.name))return preview(await NetworkArchive.read(f,opts));
 const text=await f.text();
 if(/\.json$/i.test(f.name))return preview(readBackup(text,opts.includeEmail));
 if(/\.vcf$/i.test(f.name))return preview({rows:ContactCards.parse(text,opts)});
 preview({rows:NetworkCSV.parse(text,opts)})
}
// Only identical profile links are joined without the viewer resolving the match.
// Imported blanks never remove older fields. Explicit edits take priority.
function planMerge(existing,incoming){
 const rows=existing.map(r=>r.slice()),urls=new Map,names=new Map;
 const pendingMatches=[],filled=[0,0,0,0,0,0,0,0],conflicts=[];
 let added=0,matched=0;
 function index(r,i){
  if(r[4])urls.set(norm(r[4]).replace(/\/$/,''),i);
  if(r[0]){const n=norm(r[0]);if(!names.has(n))names.set(n,[]);names.get(n).push(i)}
 }
 rows.forEach(index);
 function add(r){index(r,rows.length);rows.push(r.slice());added++}
 function join(i,r){
  const old=rows[i];matched++;
  for(const j of [0,1,2,3,4,7]){
   if(!old[j]&&r[j]){old[j]=r[j];filled[j]++}
   else if([1,2,7].includes(j)&&old[j]&&r[j]&&norm(old[j])!==norm(r[j]))conflicts.push({i,j,value:r[j]})
  }
  old[5]=Math.max(old[5],r[5]);classify(old)
 }
 for(const r of incoming){
  const hit=r[4]?urls.get(norm(r[4]).replace(/\/$/,'')):undefined;
  if(hit!==undefined){join(hit,r);continue}
  const options=(names.get(norm(r[0]))||[]).filter(i=>!rows[i][4]||!r[4]);
  if(options.length)pendingMatches.push({r,options});
  else add(r)
 }
 return {rows,added,matched,filled,conflicts,pendingMatches,join,add}
}
function preview(source){
 if(source.rows.length>100000)throw Error('Use a file with fewer than 100,000 contacts.');
 if(!source.rows.length)throw Error('No readable connections were returned.');
 const old=net.mode==='Demo'||source.restore?[]:net.rows;
 const plan=source.restore||!old.length?{rows:source.rows.map(classify),added:source.rows.length,matched:0,filled:Array(8).fill(0),pendingMatches:[],conflicts:[]}:planMerge(old,source.rows.map(classify));
 pending={source,plan};
 const {added,matched,filled,pendingMatches,conflicts}=plan;
 modal('Preview import','<p>'+num(source.rows.length)+' rows · '+num(added)+' new · '+num(matched)+' matched by URL · '+num(pendingMatches.length)+' to review</p>'+
 '<div class="box">'+(source.restore?'Restoring replaces the current directory and outreach.':old.length?'Existing company, title and email values are kept by default.':'This replaces the demo. No sample contacts will be kept.')+
 '<p>'+num(filled[1])+' companies, '+num(filled[2])+' positions and '+num(filled[7])+' emails added to known profiles. Counts exclude unresolved matches.</p><p>'+num(source.rows.filter(r=>r[7]).length)+' emails in this import.</p></div>'+
 (source.insights||[]).map(x=>'<small>'+esc(x)+'</small>').join('')+
 (pendingMatches.length?'<h3>Review name matches</h3><p>A shared name is not proof of identity. Choose a profile or skip it.</p>'+pendingMatches.map(({r,options},j)=>'<label class="field">'+esc([r[0],r[2],r[1],r[7]].filter(Boolean).join(' · '))+'<select id="choice'+j+'"><option value="">Skip</option><option value="add">Add separately</option>'+options.map(i=>'<option value="'+i+'">Merge with '+esc([plan.rows[i][0],plan.rows[i][2],plan.rows[i][1],plan.rows[i][4],plan.rows[i][7]].filter(Boolean).join(' · '))+' (#'+(i+1)+')</option>').join('')+'</select></label>').join(''):'')+
 (conflicts.length?'<details><summary>'+conflicts.length+' differences · keep current unless checked</summary>'+conflicts.map(({i,j,value},k)=>'<label class="row box"><input type="checkbox" id="replace'+k+'">'+esc(plan.rows[i][0]+' · '+plan.rows[i][j]+' → '+value)+'</label>').join('')+'</details>':'')+
 '<p>Updates only fill gaps for manual name matches. Check your results and edit details in People.</p><div class="actions">'+B('Apply import','apply','primary')+B('Cancel','close')+'</div>')
}
function applyImport(){
 const {source,plan}=pending;
 for(const [k,c] of plan.conflicts.entries())if($('replace'+k)?.checked)plan.rows[c.i][c.j]=c.value;
 for(const [j,m] of plan.pendingMatches.entries()){
  const x=$('choice'+j).value;
  if(x==='add')plan.add(m.r);else if(x!=='')plan.join(+x,m.r)
 }
 backup=net;
 net={rows:plan.rows.map(classify),contacts:source.contacts??(net.mode==='Demo'?[]:net.contacts),categories:source.categories||net.categories,insights:source.insights||net.insights,mode:'Local',date:today()};
 pending=null;clearFilters();update('Import contacts');go('overview');toast('Import applied. Undo is available in Data controls.')
}
let sheet=null,sheetOffset=0,sheetFile=null;
function archiveViewer(){
 modal('Explore your archive','<p>Open a ZIP from LinkedIn to browse all included CSV columns. This can reveal private messages, identifiers and contact information. Only open your own file in a private setting.</p><label class="field">Archive ZIP<input type="file" id="archive" accept=".zip"></label>'+B('List files','listFiles','primary')+'<div id="sheets"></div><small>Raw rows stay in memory until you close this viewer. They are excluded from backups, reviews and analytics.</small>')
}
async function listFiles(){
 const file=$('archive').files[0];if(!file)return fail('Choose a ZIP archive.');
 const files=await NetworkArchive.list(file);if(!dialog.open||!$('sheets'))return;
 sheetFile=file;sheet=null;dialog.style.width='min(1060px,96vw)';
 $('sheets').innerHTML='<label class="field">'+files.length+' CSV files<select id="sheetSelect"><option value="">Choose a file to inspect</option>'+files.map(f=>'<option value="'+Number(f.index)+'">'+esc(f.name)+'</option>').join('')+'</select></label><div id="sheetBody"></div>';
 $('sheetSelect').onchange=async e=>{
  const index=e.target.value;$('sheetBody').replaceChildren();sheet=null;
  if(index==='')return;
  try{const current=await NetworkArchive.sheet(file,+index);if(!dialog.open||sheetFile!==file||$('sheetSelect')?.value!==index)return;
   sheet=current;sheetOffset=0;$('sheetBody').innerHTML='<div class="tools"><input aria-label="Find in this file" id="findSheet" placeholder="Find text in this file"></div><div id="sheetTable"></div>';
   $('findSheet').oninput=()=>{sheetOffset=0;showSheet()};showSheet()
  }catch(e){fail(e.message)}
 }
}
function showSheet(){
 const needle=norm($('findSheet').value),matches=needle?sheet.rows.filter(r=>r.some(c=>norm(c).includes(needle))):sheet.rows;
 $('sheetTable').innerHTML='<p>'+num(matches.length)+' rows · '+sheet.headers.length+' fields</p><div class="table" style="max-height:46vh"><table id="csvTable"></table></div><div class="actions"><button data-do="sheetPrev" '+(sheetOffset?'':'disabled')+'>Previous</button> '+(matches.length?sheetOffset+1:0)+'–'+Math.min(sheetOffset+20,matches.length)+' <button data-do="sheetNext" '+(sheetOffset+20>=matches.length?'disabled':'')+'>Next</button></div>';
 const table=$('csvTable');
 for(const [i,r] of [sheet.headers,...matches.slice(sheetOffset,sheetOffset+20)].entries()){
  const tr=table.insertRow();for(const value of r){const td=document.createElement(i?'td':'th');td.textContent=value;td.style.minWidth='135px';tr.append(td)}
 }
}
function resetDetails(){sheetFile=sheet=pending=null;dialog.style.width='';dialog.replaceChildren()}
dialog.addEventListener('close',()=>{if(!dialog.open)resetDetails()});
document.addEventListener('keydown',e=>{
 if(e.target.matches('svg [role="button"]')&&['Enter',' '].includes(e.key)){e.preventDefault();e.target.dispatchEvent(new Event('click',{bubbles:true}))}
 if(e.key==='/'&&!dialog.open&&!e.target.matches('input,textarea,select')){e.preventDefault();clearFilters();go('people');setTimeout(()=>$('search')?.focus(),60)}
});
const actions={
 close:()=>dialog.close(),import:intake,sources:controls,archive:archiveViewer,listFiles,
 sheetPrev:()=>{sheetOffset-=20;showSheet()},sheetNext:()=>{sheetOffset+=20;showSheet()},
 group:v=>{clearFilters();filter=v;go('people')},tag:v=>{filter=v;offset=0;showRows();track('Filter roles')},
 pipeline:()=>{statusFilter='';go('outreach')},chart:v=>{chart=v;bars();track('Switch chart')},
 company:v=>{clearFilters();company=v;go('people')},month:v=>{clearFilters();month=v;go('people')},
 clearScope:()=>{company=month='';offset=0;showRows()},reset:()=>{clearFilters();directory()},
 next:()=>{offset+=25;showRows();$('tags').scrollIntoView()},prev:()=>{offset-=25;showRows();$('tags').scrollIntoView()},
 detail:v=>detail(+v),newPerson:()=>detail(-1),savePerson:v=>savePerson(+v),
 track:v=>{const r=net.rows[+v];edit(net.contacts.findIndex(c=>r[4]?c.url===r[4]:c.name===r[0]&&c.company===r[1]),r)},
 status:v=>{statusFilter=v;outreach()},edit:v=>edit(+v),saveEntry:v=>entry(+v),
 removeEntry:v=>{if(confirm('Remove this entry from the outreach log?')){net.contacts.splice(+v,1);update('Remove outreach')}},
 snooze:v=>{net.contacts[+v].due=later(7);update('Snooze follow-up')},
 openFeedback:()=>{dialog.close();go('feedback')},events:()=>inspectLog('activity'),reviews:()=>inspectLog('reviews'),
 exportLog:v=>download('signal-'+v+'.json',JSON.stringify(v==='reviews'?reviews:events,null,2)),
 wipeEvents:()=>{if(confirm('Clear all recorded actions on this device?')){events=[];disk.clear('activity');eventList()}},
 addReview:()=>{
  const kind=$('kind').value,rating=kind==='Review'?Number($('score').value):0,text=$('review').value.trim();
  if(!text||(kind==='Review'&&!rating))return toast('Add feedback and choose a rating for reviews.');
  reviews.unshift({date:today(),rating,kind,text});const ok=disk.put('reviews',reviews);track('Save feedback');feedback();toast(ok?'Saved locally. Nothing was published.':'Storage unavailable. Export before leaving.')
 },
 removeReview:v=>{if(confirm('Remove this local entry?')){reviews.splice(+v,1);disk.put('reviews',reviews);feedback()}},
 loadFile:()=>loadFile(),paste:()=>loadFile(true),apply:applyImport,
 remember:()=>{remember=!remember;if(!remember)disk.clear('data');save();render();controls()},
 undo:()=>{if(backup&&confirm('Restore the previous snapshot? Changes since import will be lost.')){net=backup;backup=null;clearFilters();update('Undo import')}},
 resetWorkspace:()=>{if(confirm('Remove workspace changes and return to the original data? Export a backup first.')){net=structuredClone(window.privateSeed||sampleNetwork());net.rows.forEach(classify);backup=null;disk.clear('data');remember=false;clearFilters();update('Reset workspace')}},
 backup:()=>download('signal-private-'+today()+'.json',JSON.stringify({format:'signal-1',rows:net.rows,contacts:net.contacts})),
 export:()=>{download('signal-directory.csv',NetworkCSV.stringify([['Name','Company','Position','Connected On','URL','Messages'],...filtered().map(([r])=>r.slice(0,6))]),'text/csv');track('Export directory');toast('CSV excludes email addresses and private notes.')},
 sync:async()=>{const x=await (await fetch('/api/connections')).json();if(x.error)return fail(x.error);preview({rows:x.rows,insights:[x.rows.length+' accessible names returned out of '+x.total+' connections.']})},
 disconnect:async()=>{const resp=await fetch('/api/disconnect',{method:'POST'});if(!resp.ok)return fail('Could not disconnect.');intake()}
};
document.addEventListener('click',async e=>{
 const button=e.target.closest('[data-do]');if(!button||button.disabled)return;
 try{await actions[button.dataset.do](button.dataset.val)}
 catch(err){fail(err instanceof SyntaxError?'Check the format of the selected file.':err.message)}
});
window.addEventListener('hashchange',()=>{clearFilters();openPage()});
net.rows.forEach(classify);
openPage();
if(location.search.includes('linked=')){intake();$('error').textContent=location.search.includes('linked=1')?'LinkedIn authorization complete.':'LinkedIn authorization was not completed.'}

