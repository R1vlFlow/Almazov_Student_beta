let installed=false;
let template:HTMLElement|undefined;

/** Capture the original text before interface localization so the preview is reversible. */
export function initSplashPreview():void {
 if(installed)return;installed=true;
 template=document.getElementById('penguin-splash')?.cloneNode(true) as HTMLElement|undefined;
 document.addEventListener('click',event=>{
  if(!(event.target instanceof Element)||!event.target.closest('[data-action="preview-splash"]')||!template)return;
  event.preventDefault();
  let dialog=document.getElementById('splashPreviewDialog') as HTMLDialogElement|null;
  if(!dialog){
   dialog=document.createElement('dialog');dialog.id='splashPreviewDialog';dialog.className='app-splash splash-preview-dialog';dialog.setAttribute('aria-labelledby','splashPreviewTitle');
   const content=template.cloneNode(true) as HTMLElement;
   content.id='splashPreview-penguin';content.classList.add('penguin-splash-preview');
   content.querySelectorAll<HTMLElement>('[id]').forEach(node=>{node.id='splashPreview-'+node.id;});
   const title=content.querySelector('h2');if(title)title.id='splashPreviewTitle';
   const status=content.querySelector<HTMLElement>('.status');if(status)status.textContent='Команда готова. И ты тоже.';
   const note=content.querySelector<HTMLElement>('.footnote');if(note)note.textContent='Заставка приложения';
   const fill=content.querySelector<HTMLElement>('.fill');if(fill)fill.style.width='100%';
   content.querySelector('[role="progressbar"]')?.setAttribute('aria-valuenow','100');
   const close=document.createElement('button');close.type='button';close.className='splash-preview-close';close.setAttribute('aria-label','Закрыть заставку');close.textContent='×';
   close.addEventListener('click',()=>dialog!.close());
   dialog.addEventListener('click',event=>{if(event.target===dialog)dialog!.close();});
   dialog.append(content,close);document.body.append(dialog);
  }
  if(!dialog.open)dialog.showModal();dialog.querySelector<HTMLButtonElement>('.splash-preview-close')?.focus();
 });
}
