#!/usr/bin/env bash
# Depuis le PC, téléphone branché en USB (débogage activé) :
# copie le pont dans Termux, installe Node, active le démarrage automatique et lance le pont.
#
# Prérequis sur le téléphone : Termux et Termux:Boot en version GitHub (« +github-debug »),
# car ce script passe par `run-as com.termux`, qui n'existe que pour les applis debuggables.
#
#   bash web/deploy/termux/deploy-adb.sh            # installation complète
#   bash web/deploy/termux/deploy-adb.sh --update   # recopie seulement les fichiers et relance le pont
set -euo pipefail
export MSYS_NO_PATHCONV=1   # Git Bash : ne pas transformer /data/... en chemin Windows

ROOT=$(cd "$(dirname "$0")/../../.." && pwd)   # dossier home_cinema/
T=/data/data/com.termux/files
ENV="export PREFIX=$T/usr HOME=$T/home PATH=$T/usr/bin:/system/bin TMPDIR=$T/usr/tmp LANG=en_US.UTF-8 LD_PRELOAD=$T/usr/lib/libtermux-exec.so;"

# Exécute un script shell dans l'environnement de Termux (stdin = script)
termux() { adb shell -T run-as com.termux /system/bin/sh; }

step() { printf '\n\033[1m▶ %s\033[0m\n' "$1"; }

step "Téléphone"
adb get-state >/dev/null
adb shell -T run-as com.termux true 2>/dev/null || { echo "Termux (version GitHub) n'est pas installé."; exit 1; }

if [ "${1:-}" != "--update" ]; then
  step "Premier lancement de Termux (installation de son environnement)"
  if ! echo "test -x $T/usr/bin/bash" | termux; then
    adb shell am start -n com.termux/.app.TermuxActivity >/dev/null
    for _ in $(seq 60); do echo "test -x $T/usr/bin/bash" | termux && break; sleep 2; done
    echo "test -x $T/usr/bin/bash" | termux || { echo "L'environnement Termux ne s'est pas installé."; exit 1; }
  fi
  echo "OK"
fi

step "Copie des fichiers"
tar -czf - -C "$ROOT" src/homecinema/config.ts web/server.ts web/bridge web/public web/package.json web/deploy \
  | adb shell -T "run-as com.termux /system/bin/sh -c 'cat > $T/home/hc.tgz'"
echo "$ENV
mkdir -p \$HOME/home_cinema && tar -xzf \$HOME/hc.tgz -C \$HOME/home_cinema && rm \$HOME/hc.tgz
chmod +x \$HOME/home_cinema/web/deploy/termux/*.sh
ls \$HOME/home_cinema/web" | termux

if [ "${1:-}" != "--update" ]; then
  step "Installation de Node.js dans Termux (quelques minutes)"
  echo "$ENV bash \$HOME/home_cinema/web/deploy/termux/install.sh" | termux

  step "Exemption d'économie de batterie pour Termux"
  adb shell dumpsys deviceidle whitelist +com.termux || true

  step "Activation de Termux:Boot (démarrage automatique)"
  adb shell am start -n com.termux.boot/.BootActivity >/dev/null && sleep 2 || echo "Termux:Boot absent : pas de démarrage automatique au boot."
  adb shell input keyevent KEYCODE_HOME
fi

step "Démarrage du pont"
echo "$ENV pkill -f homecinema-loop.sh; pkill -f 'node.*server.ts'; sleep 1; sh \$HOME/.termux/boot/homecinema.sh; sleep 3; tail -n 5 \$HOME/homecinema.log" | termux

IP=$(adb shell ip -4 -o addr show wlan0 | sed -E 's/.*inet ([0-9.]+).*/\1/')
step "C'est prêt : http://$IP:8080"
