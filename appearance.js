(()=>{
  'use strict';
  const key=profileKey(activeId()).replace('hc-v2-profile','hc-v2-appearance');
  const fonts=['Helvetica, Arial, sans-serif','Georgia, serif','Times New Roman, serif','Courier New, monospace','system-ui, sans-serif'];
  const defaults={bg:'#E1E5EA',fg:'#252522',title:fonts[0],images:'yes',body:fonts[0],size:24,weight:400,space:22,mode:'light'};
  let theme={...defaults};
  try{theme={...defaults,...JSON.parse(localStorage.getItem(key)||'{}')}}catch{}
  const media=matchMedia('(prefers-color-scheme: dark)');
  const dialog=document.querySelector('#modal'), box=document.querySelector('#modalbody');
  function apply(){
    const dark=theme.mode==='dark'||theme.mode==='auto'&&media.matches;
    const style=document.documentElement.style;
    const values={bg:dark?'#222321':theme.bg,fg:dark?'#F5F3ED':theme.fg,
      title:fonts.includes(theme.title)?theme.title:defaults.title,body:fonts.includes(theme.body)?theme.body:defaults.body,
      size:Math.min(38,Math.max(18,Number(theme.size)||24))+'px',weight:theme.weight===700?700:400,
      space:theme.space===12?'12px':'22px'};
    for(const [k,v] of Object.entries(values))style.setProperty('--hc-'+k,v);
    document.querySelector('meta[name=theme-color]').content=values.bg;
    const compact=theme.space===12,off=theme.images==='no', cls=document.body.classList;
    const changed=cls.contains('compact')!==compact || cls.contains('no-images')!==off;
    cls.toggle('compact',compact);cls.toggle('no-images',off);
    if(changed) document.dispatchEvent(new Event('hc-layout'));
  }
  function save(){
    apply();
    try{localStorage.setItem(key,JSON.stringify(theme))}catch{
      const hint=box.querySelector('.hint');
      if(hint)hint.textContent='Réglages temporaires. Stockage indisponible.';
    }
  }
  function open(){
    dialog.dataset.kind='settings';
    box.innerHTML='<h2>Réglages</h2><button id="account"><span>Mon profil</span><span aria-hidden="true">›</span></button><h3>Apparence</h3><p class="hint">Aperçu en direct</p><div class="sample"><span class="kind">Concerts · Bruxelles</span><h2>Une soirée à Flagey</h2><span class="sampleInfo">Vendredi · 20 h</span><div class="sampleTags">#jazz &nbsp; #concerts</div></div>';
    box.querySelector('#account').onclick=()=>document.dispatchEvent(new Event('hc-profile'));
    function group(name,field,items,typography=false){
      const section=document.createElement('section');
      const heading=document.createElement('h3');
      heading.textContent=name;section.append(heading);
      const choices=document.createElement('div');choices.className=typography?'segments typefaces':'segments';
      for(const [value,title] of items){
        const b=document.createElement('button');b.textContent=title;
        if(typography)b.style.fontFamily=value;
        b.setAttribute('aria-pressed',theme[field]===value);
        b.onclick=()=>{
          theme[field]=value;
          for(const x of choices.children)x.setAttribute('aria-pressed',x===b);
          save();
        };
        choices.append(b);
      }
      section.append(choices);box.append(section);
    }
    group('Densité','space',[[22,'Aéré'],[12,'Compact']]);
    group('Photos officielles','images',[['yes','Afficher'],['no','Masquer']]);
    group('Mode','mode',[['light','Clair'],['dark','Sombre'],['auto','Auto']]);
    const colors=document.createElement('div');colors.className='colors';
    for(const [name,field] of [['Fond','bg'],['Texte','fg']]){
      const label=document.createElement('label');label.textContent=name;
      const picker=document.createElement('input');picker.type='color';picker.value=theme[field];
      picker.oninput=()=>{
        theme[field]=picker.value;theme.mode='light';
        const modes=box.querySelectorAll('.segments')[2];
        for(const b of modes.children)b.setAttribute('aria-pressed',b===modes.firstChild);
        save();
      };
      label.append(picker);colors.append(label);
    }
    box.append(colors);
    const range=document.createElement('label');range.className='range';
    const out=document.createElement('span');out.textContent='Titres · '+theme.size+' px';
    const size=document.createElement('input');size.type='range';size.min=18;size.max=38;size.value=theme.size;
    size.oninput=()=>{theme.size=Number(size.value);out.textContent='Titres · '+size.value+' px';save()};
    range.append(out,size);box.append(range);
    const options=fonts.map((f,i)=>[f,['Helvetica','Georgia','Times','Courier','Système'][i]]);
    group('Police des titres','title',options,true);
    group('Texte courant','body',options,true);
    group('Graisse','weight',[[400,'Normal'],[700,'Gras']]);
    const info=document.createElement('p');
    info.id='syncInfo';info.className='hint';
    info.textContent=document.body.dataset.catalogue||'Date de collecte indisponible';
    box.append(info);
    const reset=document.createElement('button');reset.className='subtle';reset.textContent='Réinitialiser les paramètres';
    reset.onclick=()=>{theme={...defaults};save();open()};
    box.append(reset);
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
  }
  document.querySelector('#appearance').onclick=open;
  media.addEventListener('change',apply);
  apply();
})();
