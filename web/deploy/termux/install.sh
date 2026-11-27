#!/data/data/com.termux/files/usr/bin/bash
# Installation du pont Home cinéma dans Termux (téléphone Android).
# Les fichiers doivent déjà être dans ~/home_cinema (src/homecinema/config.ts + web/).
set -euo pipefail

export DEBIAN_FRONTEND=noninteractive
yes | pkg update -y -o Dpkg::Options::=--force-confnew
pkg install -y -o Dpkg::Options::=--force-confnew nodejs procps

node --version

# Démarrage automatique au boot (Termux:Boot) …
mkdir -p ~/.termux/boot
cp ~/home_cinema/web/deploy/termux/start.sh ~/.termux/boot/homecinema.sh
chmod 700 ~/.termux/boot/homecinema.sh

# … et à chaque ouverture de Termux (relance manuelle facile)
touch ~/.bashrc
grep -q 'homecinema.sh' ~/.bashrc || echo '~/.termux/boot/homecinema.sh' >> ~/.bashrc

echo "Installation terminée."
