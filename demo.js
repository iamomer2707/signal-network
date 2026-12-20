// Generated locally. The demo has no real profiles or contact links.
function sampleNetwork(){
  const people=[], contacts=[];
  const first='Ari Bea Cam Diego Ellie Finn Gia Hugo Ida Jun Kai Lena Mika Nico Olive Pia Quinn Remi Sora Theo Uma Val Wes Xena Yas Zoe Ezra Nia Ravi Ada Mila Leo'.split(' ');
  const last='Vale Lane Reed Marsh Grey Ash Sage Flynn Hart Brooks Frost Beck Hill Park Lake Quinn Gale Winter Rowan Dawn Stone Birch Field Moss'.split(' ');
  const companies=['Orbit Labs','Vertex Cloud','Atlas Systems','Lumina AI','Prism Works','Quanta','Meridian','Northstar','Helio Labs','Forma','Cobalt Studio','Copper AI','Cascade','Overtone','Tidal','Pilot','Solstice','Shift Labs','Palette','Radiant','Peak Systems','Dune Robotics','Spectral','Apollo Data'];
  const jobs=['ML Engineer','Technical Recruiter','Product Designer','Research Scientist','Backend Engineer','Data Scientist','Talent Acquisition Partner','Platform Engineer','VP of Engineering','Research Assistant','Lead Developer','Analytics Engineer','Recruiting Manager','Data Engineer','Founder','Product Manager','AI Researcher','Software Engineer'];
  const date=days=>{const v=new Date();v.setDate(v.getDate()+days);return v.toISOString().slice(0,10)};
  let seed=158;
  const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  for(let i=0;i<648;i++){
    const n=(i*113)%768;
    const name=first[n%32]+' '+last[Math.floor(n/32)];
    const row=[name,companies[Math.floor(rand()**1.55*companies.length)],jobs[Math.floor(rand()*jobs.length)],date(-Math.round(520*rand()**1.3)),'',rand()<.23?Math.ceil(rand()*14):0];
    people.push(row);
    if(i<12)contacts.push({name,company:row[1],title:row[2],status:i<9?'Sent':'Replied',date:date(-i-1),due:i<9?date(6-i):'',note:'Example only',fee:'Unknown'});
  }
  return {rows:people,contacts,categories:[],insights:[],mode:'Demo',date:date(0)};
}
