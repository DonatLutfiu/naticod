#!/usr/bin/env bash
# shellcheck disable=SC1111
# Installe Naticod sur un Mac ou un serveur Linux (Ubuntu, Debian).
#   curl -fsSL https://naticod.vercel.app/installer.sh | bash
#   curl -fsSL https://naticod.vercel.app/installer.sh | bash -s en    (English)
# Tout va dans ~/.naticod, sans toucher à tes projets. « naticod desinstaller » retire tout sauf tes données.

# Tout est dans une fonction : si le téléchargement est coupé, rien ne s'exécute à moitié.
main() {
  set -euo pipefail

  DEPOT="${NATICOD_DEPOT:-DonatLutfiu/naticod}" # compte/projet sur GitHub
  BRANCHE="${NATICOD_BRANCHE:-main}"
  BASE="${NATICOD_HOME:-$HOME/.naticod}"
  PORT="${NATICOD_PORT:-$(lire PORT)}" # une mise à jour garde le même
  PORT="${PORT:-4310}"
  APPLI="$BASE/app"
  BIN="${NATICOD_BIN:-$HOME/.local/bin}"
  SERVICE="${NATICOD_SERVICE:-com.naticod.editeur}"
  OUI="${NATICOD_OUI:-}"
  TRAVAIL="$(mktemp -d)"
  trap 'rm -rf "$TRAVAIL"' EXIT

  # Français par défaut ; « bash -s en » pour l'anglais. Une mise à jour garde la langue choisie.
  L="${1:-$(lire LANGUE)}"
  [ "$L" = en ] || L=fr
  m() { if [ "$L" = en ]; then printf '%s' "$2"; else printf '%s' "$1"; fi; }

  if [ -t 1 ]; then ORANGE=$'\033[38;5;208m'; GRAS=$'\033[1m'; FIN=$'\033[0m'; else ORANGE=''; GRAS=''; FIN=''; fi
  etape() { printf '\n%s●%s %s%s%s\n' "$ORANGE" "$FIN" "$GRAS" "$1" "$FIN"; }
  dire() { printf '  %s\n' "$1"; }
  stop() { printf '\n  %s %s\n\n' "$(m "Arrêt :" "Stopped:")" "$1" >&2; exit 1; }
  a() { command -v "$1" >/dev/null 2>&1; }

  # Les questions passent par le clavier, car l'entrée du script est le téléchargement.
  demander() { # question, réponse par défaut
    local r=''
    if [ -z "$OUI" ] && { : </dev/tty; } 2>/dev/null; then
      printf '  %s [%s] ' "$1" "$2" >/dev/tty
      IFS= read -r r </dev/tty || true
    fi
    REPONSE="${r:-$2}"
  }
  accepte() { demander "$1" "$(m oui yes)"; case "$REPONSE" in [oOyY]*) return 0 ;; *) return 1 ;; esac; }

  printf '\n%snaticod%s\n' "$GRAS" "$FIN"
  [ "$(id -u)" -ne 0 ] || stop "$(m "n'installe pas Naticod en root. Connecte-toi avec un compte normal (« ubuntu » sur la plupart des serveurs)." "don't install Naticod as root. Sign in with a normal account (“ubuntu” on most servers).")"

  case "$(uname -s)" in
    Darwin) OS=mac ;;
    Linux) OS=linux ;;
    *) stop "$(m "Naticod s'installe sur Mac ou Linux. Sous Windows, utilise WSL." "Naticod runs on Mac or Linux. On Windows, use WSL.")" ;;
  esac
  [ -n "${NATICOD_SOURCE:-}" ] || [ -n "$DEPOT" ] || stop "$(m "cette version de Naticod n'est pas encore publiée." "this version of Naticod isn't published yet.")"
  a curl || stop "$(m "il manque « curl »." "“curl” is missing.")"

  ### Outils nécessaires
  etape "$(m "Vérification de la machine" "Checking this machine")"
  if [ "$OS" = linux ]; then
    local manque=''
    a git || manque="$manque git"
    a python3 || manque="$manque python3"
    { a make && a g++; } || manque="$manque build-essential"
    a xz || manque="$manque xz-utils"
    if [ -n "$manque" ]; then
      a apt-get || stop "$(m "installe d'abord :$manque" "install these first:$manque")"
      accepte "$(m "Installer$manque ? (demande ton mot de passe administrateur)" "Install$manque? (asks for your administrator password)")" || stop "$(m "ces outils sont indispensables." "these tools are required.")"
      sudo apt-get update -qq
      # shellcheck disable=SC2086
      sudo apt-get install -y -qq $manque
    fi
    a systemctl || stop "$(m "ce système n'a pas systemd, nécessaire pour garder Naticod allumé." "this system doesn't have systemd, which keeps Naticod running.")"
  elif ! xcode-select -p >/dev/null 2>&1; then
    stop "$(m "installe d'abord les outils d'Apple avec « xcode-select --install », puis relance." "install Apple's tools first with “xcode-select --install”, then run this again.")"
  fi

  # Node.js : celui de la machine s'il est assez récent, sinon une copie réservée à Naticod.
  NODE=''
  for n in "$(command -v node || true)" "$BASE/node/bin/node"; do
    if [ -x "$n" ] && "$n" -e 'process.exit(+process.versions.node.split(".")[0] >= 20 ? 0 : 1)' 2>/dev/null; then NODE="$n"; break; fi
  done
  if [ -z "$NODE" ]; then
    etape "$(m "Téléchargement de Node.js" "Downloading Node.js")"
    local arch nom somme
    case "$(uname -m)" in x86_64|amd64) arch=x64 ;; arm64|aarch64) arch=arm64 ;; *) stop "$(m "processeur non pris en charge : $(uname -m)" "unsupported processor: $(uname -m)")" ;; esac
    [ "$OS" = mac ] && nom="darwin-$arch.tar.gz" || nom="linux-$arch.tar.xz"
    curl -fsSL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt -o "$TRAVAIL/sommes"
    nom="$(awk -v n="$nom" 'index($2, n) { print $2; exit }' "$TRAVAIL/sommes")"
    [ -n "$nom" ] || stop "$(m "version de Node.js introuvable." "Node.js version not found.")"
    curl -fsSL "https://nodejs.org/dist/latest-v24.x/$nom" -o "$TRAVAIL/$nom"
    somme="$(awk -v n="$nom" '$2 == n { print $1 }' "$TRAVAIL/sommes")"
    if a sha256sum; then echo "$somme  $TRAVAIL/$nom" | sha256sum -c - >/dev/null; else echo "$somme  $TRAVAIL/$nom" | shasum -a 256 -c - >/dev/null; fi || stop "$(m "le téléchargement de Node.js est abîmé." "the Node.js download is corrupted.")"
    rm -rf "$BASE/node"
    mkdir -p "$BASE/node"
    tar -xf "$TRAVAIL/$nom" -C "$BASE/node" --strip-components 1
    NODE="$BASE/node/bin/node"
  fi
  dire "Node.js $("$NODE" -v)"
  PATH="$(dirname "$NODE"):$BIN:$HOME/.local/bin:$PATH"
  export PATH

  if a claude; then
    dire "$(m "Claude Code est installé" "Claude Code is installed")"
  elif accepte "$(m "Claude Code n'est pas installé. Le télécharger depuis claude.ai ?" "Claude Code isn't installed. Download it from claude.ai?")"; then
    curl -fsSL https://claude.ai/install.sh | bash
  else
    dire "$(m "D'accord. Naticod marchera, mais sans Claude." "OK. Naticod will work, but without Claude.")"
  fi

  ### Naticod
  etape "$(m "Installation de Naticod" "Installing Naticod")"
  if [ -n "${NATICOD_SOURCE:-}" ]; then
    cp -R "$NATICOD_SOURCE" "$TRAVAIL/editeur"
    rm -rf "$TRAVAIL/editeur/node_modules"
  else
    curl -fsSL "https://codeload.github.com/$DEPOT/tar.gz/refs/heads/$BRANCHE" | tar -xz -C "$TRAVAIL" --strip-components 1
  fi
  [ -f "$TRAVAIL/editeur/server.js" ] || stop "$(m "le téléchargement de Naticod est incomplet." "the Naticod download is incomplete.")"
  (cd "$TRAVAIL/editeur" && NPM_CONFIG_UPDATE_NOTIFIER=false npm ci --no-audit --no-fund --loglevel=error >/dev/null && npm run build --silent >/dev/null 2>&1) || stop "$(m "l'installation des modules a échoué." "installing the packages failed.")"
  (cd "$TRAVAIL/editeur" && "$NODE" -e 'import("node-pty").then((p) => { const t = p.default.spawn("/bin/sh", ["-c", "exit 0"], {}); t.onExit(() => process.exit(0)); })') || stop "$(m "le terminal intégré ne fonctionne pas sur cette machine." "the built-in terminal doesn't work on this machine.")"

  mkdir -p "$BASE" "$BIN"
  chmod 700 "$BASE"
  local projets
  if [ -f "$BASE/reglages" ]; then
    projets="$(lire PROJETS)"
  else
    [ "$OS" = mac ] && [ -d "$HOME/Desktop" ] && projets="$HOME/Desktop" || projets="$HOME/projets"
    [ -n "${NATICOD_PROJETS:-}" ] && projets="$NATICOD_PROJETS"
    demander "$(m "Dossier de tes projets ?" "Folder for your projects?")" "$projets"
    projets="${REPONSE/#\~/$HOME}"
  fi
  case "$projets" in /*) ;; *) stop "$(m "donne un chemin complet pour le dossier des projets." "give a full path for the projects folder.")" ;; esac
  mkdir -p "$projets"

  VEILLE="$(lire EVEIL)"
  if [ -z "$VEILLE" ]; then
    VEILLE=non
    if [ "$OS" = mac ] && accepte "$(m "Empêcher la veille du Mac quand il est branché, pour y accéder à distance ?" "Keep the Mac awake while plugged in, so you can reach it remotely?")"; then VEILLE=oui; fi
  fi

  # L'ancienne version reste en place jusqu'ici : si quelque chose a échoué plus haut, rien n'a changé.
  rm -rf "$APPLI.ancienne"
  [ -d "$APPLI" ] && mv "$APPLI" "$APPLI.ancienne"
  mv "$TRAVAIL/editeur" "$APPLI"
  {
    printf 'PORT=%q\nPROJETS=%q\nNODE=%q\nSERVICE=%q\nBIN=%q\nEVEIL=%q\nLANGUE=%q\n' "$PORT" "$projets" "$NODE" "$SERVICE" "$BIN" "$VEILLE" "$L"
  } >"$BASE/reglages"

  ecrire_service
  ecrire_commande

  local passe=''
  if [ ! -f "$BASE/config.json" ]; then
    passe="$(NATICOD_LANG="$L" NATICOD_HOME="$BASE" "$NODE" "$APPLI/server.js" --new-password | sed -n 's/.*: \([A-Za-z0-9_-]*\)$/\1/p' | head -1)"
  fi
  "$BIN/naticod" redemarrer >/dev/null || stop "$(m "le service ne démarre pas. Regarde $BASE/journal.log" "the service won't start. See $BASE/journal.log")"
  local i=0
  until curl -fs -o /dev/null "http://127.0.0.1:$PORT/"; do
    i=$((i + 1)); [ "$i" -lt 40 ] || stop "$(m "Naticod ne répond pas. Regarde $BASE/journal.log" "Naticod isn't responding. See $BASE/journal.log")"
    sleep 0.5
  done
  dire "$(m "Naticod est lancé, et se relancera tout seul au démarrage." "Naticod is running, and will start again on its own.")"

  ### Accès à distance
  ADRESSE=''
  [ -n "${NATICOD_SANS_TAILSCALE:-}" ] || tailscale_regler

  etape "$(m "C'est prêt" "All set")"
  dire "$(m "Sur cette machine : http://localhost:$PORT" "On this machine: http://localhost:$PORT")"
  [ -n "$ADRESSE" ] && dire "$(m "Sur ton iPad      : $ADRESSE" "On your iPad:    $ADRESSE")"
  [ -n "$passe" ] && { dire "$(m "Mot de passe      : $passe" "Password:        $passe")"; dire "$(m "Note-le maintenant : il ne sera plus affiché." "Write it down now: it won't be shown again.")"; }
  [ -n "$ADRESSE" ] || dire "$(m "Pour ton iPad, installe Tailscale ici et sur l'iPad, puis tape : naticod adresse" "For your iPad, install Tailscale here and on the iPad, then run: naticod address")"
  case ":$PATH_DEPART:" in *":$BIN:"*) ;; *) dire "$(m "La commande « naticod » est dans $BIN" "The “naticod” command is in $BIN")" ;; esac
  printf '\n'
}

# Réglage choisi lors d'une installation précédente.
lire() {
  [ -f "$BASE/reglages" ] || return 0
  # shellcheck disable=SC1091
  (. "$BASE/reglages"; eval "printf '%s' \"\${$1:-}\"")
}

xml() { printf '%s' "$1" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g'; }
unite() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g; s/%/%%/g'; }

ecrire_service() {
  local chemins
  chemins="$(dirname "$NODE"):$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
  if [ "$OS" = mac ]; then
    local fichier="$HOME/Library/LaunchAgents/$SERVICE.plist" eveil=''
    [ "$VEILLE" = oui ] && eveil='<string>/usr/bin/caffeinate</string><string>-s</string>'
    mkdir -p "$HOME/Library/LaunchAgents"
    cat >"$fichier" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$SERVICE</string>
<key>ProgramArguments</key><array>$eveil<string>$(xml "$NODE")</string><string>$(xml "$APPLI/server.js")</string></array>
<key>WorkingDirectory</key><string>$(xml "$APPLI")</string>
<key>EnvironmentVariables</key><dict>
<key>PORT</key><string>$PORT</string>
<key>NATICOD_LANG</key><string>$L</string>
<key>PROJECTS_DIR</key><string>$(xml "$projets")</string>
<key>NATICOD_HOME</key><string>$(xml "$BASE")</string>
<key>PATH</key><string>$(xml "$chemins")</string>
<key>SHELL</key><string>$(xml "${SHELL:-/bin/zsh}")</string>
<key>LANG</key><string>${LANG:-fr_FR.UTF-8}</string>
</dict>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>5</integer>
<key>StandardOutPath</key><string>$(xml "$BASE/journal.log")</string>
<key>StandardErrorPath</key><string>$(xml "$BASE/journal.log")</string>
</dict></plist>
PLIST
  else
    local dossier="$HOME/.config/systemd/user"
    mkdir -p "$dossier"
    cat >"$dossier/$SERVICE.service" <<UNITE
[Unit]
Description=Naticod, éditeur de code
After=network.target

[Service]
ExecStart="$(unite "$NODE")" "$(unite "$APPLI/server.js")"
WorkingDirectory=$(unite "$APPLI")
Environment="PORT=$PORT" "NATICOD_LANG=$L" "PROJECTS_DIR=$(unite "$projets")" "NATICOD_HOME=$(unite "$BASE")" "PATH=$(unite "$chemins")" "SHELL=$(unite "${SHELL:-/bin/bash}")" "LANG=${LANG:-C.UTF-8}"
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
UNITE
    # Sans cela, Naticod s'arrêterait dès que tu quittes le serveur.
    [ "$(loginctl show-user "$USER" -p Linger --value 2>/dev/null)" = yes ] || sudo loginctl enable-linger "$USER"
    export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
    systemctl --user daemon-reload
    systemctl --user enable "$SERVICE" >/dev/null 2>&1
  fi
}

ecrire_commande() {
  {
    printf '#!/usr/bin/env bash\n# Commande « naticod », écrite par installer.sh.\nset -euo pipefail\nBASE=%q\n' "$BASE"
    cat <<'COMMANDE'
. "$BASE/reglages"
m() { if [ "${LANGUE:-fr}" = en ]; then echo "$2"; else echo "$1"; fi; }
if [ "$(uname -s)" = Darwin ]; then
  PLIST="$HOME/Library/LaunchAgents/$SERVICE.plist"; CIBLE="gui/$(id -u)"
  marche() { launchctl print "$CIBLE/$SERVICE" 2>/dev/null | grep -q 'state = running'; }
  arreter() {
    launchctl bootout "$CIBLE/$SERVICE" 2>/dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do launchctl print "$CIBLE/$SERVICE" >/dev/null 2>&1 || return 0; sleep 0.3; done
  }
  demarrer() { launchctl print "$CIBLE/$SERVICE" >/dev/null 2>&1 || launchctl bootstrap "$CIBLE" "$PLIST"; }
  journal() { tail -n 60 "$BASE/journal.log"; }
  retirer() { rm -f "$PLIST"; }
  TS=tailscale; command -v tailscale >/dev/null 2>&1 || TS=/Applications/Tailscale.app/Contents/MacOS/Tailscale
else
  export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
  marche() { systemctl --user is-active -q "$SERVICE"; }
  arreter() { systemctl --user stop "$SERVICE"; }
  demarrer() { systemctl --user start "$SERVICE"; }
  journal() { journalctl --user -u "$SERVICE" -n 60 --no-pager; }
  retirer() { systemctl --user disable "$SERVICE" >/dev/null 2>&1 || true; rm -f "$HOME/.config/systemd/user/$SERVICE.service"; systemctl --user daemon-reload; }
  TS=tailscale
fi
nom() { "$TS" status --json 2>/dev/null | "$NODE" -e 'let s="";process.stdin.on("data",(d)=>s+=d).on("end",()=>{try{const d=JSON.parse(s);if(d.BackendState==="Running")console.log(d.Self.DNSName.replace(/\.$/,""))}catch{}})'; }
cible() { "$TS" serve status --json 2>/dev/null | "$NODE" -e 'let s="";process.stdin.on("data",(d)=>s+=d).on("end",()=>{try{const w=JSON.parse(s).Web||{};const k=Object.keys(w).find((x)=>x.endsWith(":"+process.argv[1]));console.log(k?w[k].Handlers["/"].Proxy:"")}catch{}})' "$1"; }
case "${1:-}" in
  demarrer|start) demarrer; m "Naticod est lancé." "Naticod is running." ;;
  arreter|stop) arreter; m "Naticod est arrêté jusqu'au prochain démarrage de la machine." "Naticod is stopped until the machine restarts." ;;
  redemarrer|restart) arreter; demarrer; m "Naticod est relancé." "Naticod restarted." ;;
  etat|status) if marche; then m "Naticod tourne : http://localhost:$PORT" "Naticod is running: http://localhost:$PORT"; else m "Naticod est arrêté. Lance-le avec : naticod demarrer" "Naticod is stopped. Start it with: naticod start"; exit 1; fi ;;
  journal|logs) journal ;;
  adresse|address)
    n="$(nom)"
    [ -n "$n" ] || { m "Tailscale n'est pas connecté sur cette machine. Installe-le (https://tailscale.com/download), connecte-toi, puis recommence." "Tailscale isn't connected on this machine. Install it (https://tailscale.com/download), sign in, then try again."; exit 1; }
    site=$((PORT + 100)); deja="$(cible 443)"
    if [ -n "$deja" ] && [ "$deja" != "http://127.0.0.1:$PORT" ]; then m "Tailscale sert déjà $deja à cette adresse. Libère-la avec : tailscale serve --https=443 off" "Tailscale already serves $deja at this address. Free it with: tailscale serve --https=443 off"; exit 1; fi
    # La première fois, Tailscale affiche un lien à ouvrir et attend : il doit rester visible.
    "$TS" serve --bg "$PORT" >&2 && "$TS" serve --bg --https="$site" "$site" >&2
    echo "https://$n" ;;
  mot-de-passe|password) NATICOD_LANG="${LANGUE:-fr}" NATICOD_HOME="$BASE" "$NODE" "$BASE/app/server.js" --new-password; arreter; demarrer ;;
  desinstaller|uninstall)
    m "Retirer Naticod ? Tes projets et $BASE/envois, corbeille sont gardés. [oui/non]" "Remove Naticod? Your projects and $BASE/envois, corbeille are kept. [yes/no]"; read -r r
    case "$r" in oui|yes) ;; *) exit 0 ;; esac
    arreter; retirer
    if [ "$(cible 443)" = "http://127.0.0.1:$PORT" ]; then "$TS" serve --https=443 off || true; "$TS" serve --https=$((PORT + 100)) off || true; fi
    rm -rf "$BASE/app" "$BASE/app.ancienne" "$BASE/node" "$BASE/liaisons" "$BASE/reglages"
    rm -f "$BIN/naticod"; m "C'est fait." "Done." ;;
  *) m "Usage : naticod etat | demarrer | arreter | redemarrer | adresse | mot-de-passe | journal | desinstaller" "Usage: naticod status | start | stop | restart | address | password | logs | uninstall" ;;
esac
COMMANDE
  } >"$BIN/naticod"
  chmod 755 "$BIN/naticod"
}

tailscale_regler() {
  local ts=tailscale
  [ "$OS" = mac ] && ! a tailscale && ts=/Applications/Tailscale.app/Contents/MacOS/Tailscale
  if ! a "$ts" && [ "$OS" = linux ]; then
    etape "$(m "Accès depuis ton iPad" "Access from your iPad")"
    accepte "$(m "Installer Tailscale, le réseau privé qui relie ton iPad à ce serveur ?" "Install Tailscale, the private network that links your iPad to this server?")" || return 0
    curl -fsSL https://tailscale.com/install.sh | sh
  fi
  a "$ts" || return 0
  etape "$(m "Accès depuis ton iPad" "Access from your iPad")"
  if [ "$OS" = linux ]; then
    dire "$(m "Ouvre le lien qui s'affiche pour relier ce serveur à ton compte Tailscale." "Open the link shown to connect this server to your Tailscale account.")"
    sudo tailscale up --operator="$USER" || return 0
  fi
  dire "$(m "Si Tailscale affiche un lien, ouvre-le et active « HTTPS », mais pas « Funnel »." "If Tailscale shows a link, open it and turn on “HTTPS”, but not “Funnel”.")"
  if "$BIN/naticod" adresse >"$TRAVAIL/adresse"; then ADRESSE="$(tail -n 1 "$TRAVAIL/adresse")"; else cat "$TRAVAIL/adresse"; fi
}

PATH_DEPART="$PATH"
main "$@"
