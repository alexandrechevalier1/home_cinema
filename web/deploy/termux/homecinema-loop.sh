#!/data/data/com.termux/files/usr/bin/sh
# Fait tourner le pont et le relance s'il s'arrête (lancé par start.sh).
cd "$HOME/home_cinema/web" || exit 1
while true; do
  node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON server.ts
  echo "[pont arrêté, relance dans 5 s]"
  sleep 5
done
