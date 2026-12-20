// Generated locally. The demo has no real profiles or contact links.
function sampleNetwork(){
  const people=[], contacts=[];
  const first='Ari Bea Cam Diego Ellie Finn Gia Hugo Ida Jun Kai Lena Mika Nico Olive Pia Quinn Remi Sora Theo Uma Val Wes Xena Yas Zoe Ezra Nia Ravi Ada Mila Leo'.split(' ');
  const last='Vale Lane Reed Marsh Grey Ash Sage Flynn Hart Brooks Frost Beck Hill Park Lake Quinn Gale Winter Rowan Dawn Stone Birch Field Moss'.split(' ');
  const companies=['Orbit Labs','Vertex Cloud','Atlas Systems','Lumina AI','Prism Works','Quanta','Meridian','Northstar','Helio Labs','Forma','Cobalt Studio','Copper AI','Cascade','Overtone','Tidal','Pilot','Solstice','Shift Labs','Palette','Radiant','Peak Systems','Dune Robotics','Spectral','Apollo Data'];
  const jobs=['ML Engineer','Technical Recruiter','Product Designer','Research Scientist','Backend Engineer','Data Scientist','Talent Acquisition Partner','Platform Engineer','VP of Engineering','Research Assistant','Lead Developer','Analytics Engineer','Recruiting Manager','Data Engineer','Founder','Product Manager','AI Researcher','Software Engineer'];
  const sampleTags=['VIP','Hiring','Mentor','AI','Met IRL','Speaker'];
  const stageSeq=['Sent','Replied','Meeting','Invitation sent','Saved','Sent','Replied','Saved','Sent','Meeting','Closed','Replied'];
  const dueOffsets=[-2,0,1,3,-1,5,'',2,0,'','',''];
  const date=days=>{const v=new Date();v.setDate(v.getDate()+days);return v.toISOString().slice(0,10)};
  let seed=158;
  const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  for(let i=0;i<648;i++){
    const n=(i*113)%768;
    const name=first[n%32]+' '+last[Math.floor(n/32)];
    const msgs=rand()<.23?Math.ceil(rand()*14):0;
    const connDate=date(-Math.round(520*rand()**1.3));
    const lastMsg=msgs?date(-Math.round(35 + rand()*360)):'';
    const meta={tags:[],note:'',history:[],starred:i<6||msgs>=11,source:'Demo',firstMsgAt:msgs?connDate:'',lastMsgAt:lastMsg};
    if(i%17===0)meta.tags.push(sampleTags[i%sampleTags.length]);
    if(i<8)meta.note='Synthetic sample contact for offline exploration.';
    const row=[name,companies[Math.floor(rand()**1.55*companies.length)],jobs[Math.floor(rand()*jobs.length)],connDate,'',msgs,[],'',meta];
    people.push(row);
    if(i<12){
      const st=stageSeq[i];
      const off=dueOffsets[i];
      const tp=[{at:date(-i-1),kind:'Initial note',note:'Synthetic outreach touchpoint'}];
      contacts.push({name,company:row[1],title:row[2],status:st,date:date(-i-1),due:off===''?'':date(off),note:'Example only · never synced',fee:i%5===2?'No upfront fee confirmed':'Unknown',cadenceDays:i%3===0?30:0,touchpoints:tp});
    }
  }
  return {rows:people,contacts,categories:[],insights:[],mode:'Demo',date:date(0)};
}
