  const tabs = [...document.querySelectorAll('.tab')];
  const pages = [...document.querySelectorAll('.page')];
  const show = (key) => {
    tabs.forEach(t => t.setAttribute('aria-selected', String(t.dataset.tab === key)));
    pages.forEach(p => p.classList.toggle('is-active', p.dataset.page === key));
    document.querySelector('.body').scrollTop = 0;
  };
  tabs.forEach(t => t.addEventListener('click', () => show(t.dataset.tab)));
  document.querySelectorAll('.tgl').forEach(b =>
    b.addEventListener('click', () => b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true')));
