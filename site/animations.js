// Joue chaque animation quand son bloc arrive à l'écran, une seule fois.
if (document.documentElement.classList.contains('anime')) {
  const blocs = document.querySelectorAll('.trajet li, .fonction > div, .vue, .aussi > div, .compare tbody tr, .etapes > li, .questions details, main h2');
  const vigie = new IntersectionObserver(entrees => {
    let rang = 0; // les blocs qui arrivent ensemble se suivent
    for (const { target, isIntersecting } of entrees) {
      if (!isIntersecting) continue;
      target.style.setProperty('--retard', `${Math.min(rang++, 5) * 45}ms`);
      target.classList.add('vu');
      vigie.unobserve(target);
    }
  }, { rootMargin: '0px 0px -4% 0px' });
  // Attend la fin de l'écran d'ouverture.
  const partir = () => blocs.forEach(b => vigie.observe(b));
  if (document.documentElement.classList.contains('intro')) {
    new MutationObserver((_, moi) => { if (!document.documentElement.classList.contains('intro')) { moi.disconnect(); partir(); } })
      .observe(document.documentElement, { attributeFilter: ['class'] });
  } else partir();
}
