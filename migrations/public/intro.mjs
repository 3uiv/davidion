// DDPR start-up sequence: the animation is pure CSS (see style.css, "studio intro").
// This file only handles skipping and removing the overlay when it finishes.
const el = document.getElementById('studio-intro');
if (el) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let gone = false;
  const remove = () => { if (gone) return; gone = true; removeEventListener('keydown', onKey); el.remove(); };
  const skip = () => { if (gone) return; el.classList.add('si-skipped'); setTimeout(remove, 450); };
  const onKey = e => { if (['Escape', 'Enter', ' '].includes(e.key)) skip(); };
  if (reduce) remove();
  else {
    el.addEventListener('click', skip);
    addEventListener('keydown', onKey);
    el.addEventListener('animationend', e => { if (e.target === el && e.animationName === 'si-out') remove(); });
    setTimeout(remove, 9000); // safety net
  }
}
