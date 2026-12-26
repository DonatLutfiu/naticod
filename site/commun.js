// Commande d'installation, bouton Copier et liens GitHub, sur toutes les pages.
const { depot } = window.NATICOD;
const ANGLAIS = document.documentElement.lang === 'en';
const COPIER = ANGLAIS ? 'Copy' : 'Copier';
const commande = `curl -fsSL ${location.origin}/installer.sh | bash${ANGLAIS ? ' -s en' : ''}`;

for (const boite of document.querySelectorAll('[data-commande]')) {
  if (!depot) {
    boite.className = 'commande attente';
    boite.textContent = ANGLAIS ? 'The install command will appear here once Naticod is published.' : 'La commande d’installation apparaîtra ici dès que Naticod sera publié.';
    continue;
  }
  boite.className = 'commande';
  const code = document.createElement('code');
  code.textContent = commande;
  const bouton = document.createElement('button');
  bouton.type = 'button';
  bouton.textContent = COPIER;
  bouton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(commande);
      bouton.textContent = ANGLAIS ? 'Copied' : 'Copié';
      setTimeout(() => (bouton.textContent = COPIER), 2000);
    } catch {
      getSelection().selectAllChildren(code);
    }
  });
  boite.replaceChildren(code, bouton);
}

for (const lien of document.querySelectorAll('[data-github]')) {
  if (depot) { lien.href = `https://github.com/${depot}`; lien.hidden = false; }
}

// La langue choisie à la main l'emporte ensuite sur celle du navigateur.
for (const lien of document.querySelectorAll('[data-langue]')) {
  lien.addEventListener('click', () => { try { localStorage.setItem('langue', lien.dataset.langue); } catch { /* sans mémoire, le lien marche quand même */ } });
}
