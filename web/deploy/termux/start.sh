#!/data/data/com.termux/files/usr/bin/sh
# Démarre le pont Home cinéma s'il ne tourne pas déjà.
# Appelé par Termux:Boot au démarrage du téléphone, et à chaque ouverture de Termux (~/.bashrc).

termux-wake-lock 2>/dev/null   # empêche Android d'endormir le processeur (notification « wake lock »)

pgrep -f 'homecinema-loop.sh' >/dev/null 2>&1 && exit 0

LOG="$HOME/homecinema.log"
[ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 1000000 ] && mv "$LOG" "$LOG.old"

nohup sh "$HOME/home_cinema/web/deploy/termux/homecinema-loop.sh" >> "$LOG" 2>&1 < /dev/null &
