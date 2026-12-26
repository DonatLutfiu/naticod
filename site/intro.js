// Une personne dont le navigateur n'est pas en français arrive sur la page anglaise, sauf si elle a choisi le français.
if (location.pathname === '/') {
  let choix = null;
  try { choix = localStorage.getItem('langue'); } catch { /* pas de mémoire */ }
  if ((choix || navigator.language || 'fr').slice(0, 2).toLowerCase() !== 'fr') location.replace(`/en/${location.hash}`);
}

// Les animations ne s'activent que si la personne ne les a pas réduites. Sans JavaScript, tout est visible.
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) document.documentElement.classList.add('anime');

// Écran d'ouverture : à l'arrivée et à chaque rechargement, mais jamais si la personne a réduit les animations.
try {
  const recharge = performance.getEntriesByType('navigation')[0]?.type === 'reload';
  if ((recharge || (!sessionStorage.getItem('naticod-intro') && !location.hash)) && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    sessionStorage.setItem('naticod-intro', '1');
    document.documentElement.classList.add('intro');
    addEventListener('DOMContentLoaded', () => {
      const ecran = document.getElementById('intro');
      const fin = () => document.documentElement.classList.remove('intro');
      ecran.addEventListener('animationend', e => { if (e.target === ecran) fin(); });
      ecran.addEventListener('click', fin);
    });
  }
} catch { /* mémoire du navigateur bloquée : on affiche le site directement */ }
