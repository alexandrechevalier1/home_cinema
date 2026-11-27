# Home cinéma : version web

Le même écran que l'app mobile, dans un navigateur (téléphone, tablette, PC).
Il s'installe aussi sur l'écran d'accueil (« Ajouter à l'écran d'accueil »).

## Pourquoi un boîtier à la maison ?

Les appareils parlent UDP (SL-12, Wake-on-LAN), TCP (ampli Yamaha) et HTTP (Sony, Orange)
sur le réseau local `192.168.1.x`. Un navigateur ne sait pas faire d'UDP ni de TCP brut,
et un serveur dans le cloud ne voit pas le réseau de la maison. Le site passe donc par un
**pont** (`server.ts`) qui doit tourner sur une machine allumée en permanence **dans la maison** :

```
navigateur ──HTTP──▶ pont (server.ts, à la maison) ──UDP/TCP/HTTP──▶ SL-12, ampli, Blu-ray, décodeur
```

Le pont sert aussi les pages du site : il n'y a rien d'autre à héberger.

## Lancer

Il faut Node.js 22.18 ou plus récent (aucune dépendance à installer).

```bash
cd web
npm start                          # http://<ip-de-la-machine>:8080
HC_TOKEN=mon-code npm start        # avec code d'accès
```

| Variable   | Défaut    | Rôle |
|------------|-----------|------|
| `PORT`     | `8080`    | port HTTP |
| `HOST`     | `0.0.0.0` | interface d'écoute |
| `HC_TOKEN` | *(vide)*  | code d'accès demandé dans le navigateur. **Obligatoire si le site est joignable depuis Internet.** |

Les IP, codes de touches, stations et scénarios viennent de `../src/homecinema/config.ts`,
le même fichier que l'app mobile. Une modification sert donc aux deux.

Raccourcis : `…/#tv`, `#bluray`, `#cd` et `#radio` ouvrent directement la télécommande voulue,
sans lancer le scénario. `…/#maintenance` ouvre la page Maintenance (aussi accessible par la clé
à molette) : état de chaque appareil, projecteur, lift, écran, les 12 boutons du SL-12, ampli,
Blu-ray et décodeur pilotés un par un.

## Installer sur un vieux téléphone Android (Termux)

1. Sur le téléphone, installer **Termux** et **Termux:Boot**, tous deux en version GitHub
   (`termux-app_…+github-debug_arm64-v8a.apk` et `termux-boot-app_…+github.debug.apk`).
   Ne pas mélanger avec les versions F-Droid ou Play Store.
2. Brancher le téléphone en USB avec le débogage activé, puis depuis le PC :
   ```bash
   bash web/deploy/termux/deploy-adb.sh            # installation complète
   bash web/deploy/termux/deploy-adb.sh --update   # après une modification : recopie et relance
   ```
3. Le pont redémarre seul au démarrage du téléphone (Termux:Boot) et à chaque ouverture de Termux.
   Son journal est dans `~/homecinema.log` (côté Termux).

À régler à la main : une IP fixe pour le téléphone dans la box, et sur Samsung,
Paramètres → Batterie → Limites d'utilisation en arrière-plan : mettre Termux dans
« Applis jamais en veille ». Laisser le téléphone sur secteur.

## Installer sur un Raspberry Pi

```bash
# sur le Pi (Raspberry Pi OS 64 bits)
sudo apt install -y git
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - && sudo apt install -y nodejs
git clone <ton-dépôt> home_cinema        # ou copier home_cinema/src/homecinema/config.ts + home_cinema/web/
sudo cp home_cinema/web/deploy/homecinema.service /etc/systemd/system/
sudo nano /etc/systemd/system/homecinema.service   # User, chemin, HC_TOKEN
sudo systemctl daemon-reload && sudo systemctl enable --now homecinema
```

Donne-lui une IP fixe dans la Livebox (bail DHCP statique) pour retrouver le site à la même adresse.

## Y accéder depuis l'extérieur

- **Tailscale** (gratuit, recommandé) : installer Tailscale sur le Pi et sur chaque téléphone.
  Le site devient joignable en `http://<nom-du-pi>:8080` partout, sans rien exposer sur Internet.
- **Cloudflare Tunnel + Cloudflare Access** (gratuit, mais il faut un nom de domaine chez Cloudflare) :
  une vraie adresse `https://cinema.mondomaine.fr`, avec connexion par code reçu par e-mail.
  ```bash
  cloudflared tunnel login
  cloudflared tunnel create homecinema
  cloudflared tunnel route dns homecinema cinema.mondomaine.fr
  cloudflared tunnel run --url http://localhost:8080 homecinema
  ```
  Puis, dans Zero Trust → Access → Applications, ajouter `cinema.mondomaine.fr` avec une règle
  « e-mails autorisés ». Garder `HC_TOKEN` en plus.
- Ne pas ouvrir de port sur la Livebox : le site piloterait la maison depuis n'importe où, en HTTP non chiffré.

## Bon à savoir

- L'ampli n'accepte **qu'une** connexion YNCA à la fois. Le pont la partage entre tous les navigateurs
  et la ferme après 30 s d'inactivité. Pendant ce temps, l'app mobile ne peut pas commander l'ampli.
- Le journal, le volume et le scénario en cours sont partagés en direct entre tous les navigateurs ouverts.
- Les commandes sont limitées à une liste blanche (touches de config.ts, stations connues, entrées de l'ampli,
  boutons SL-12 de 1 à 12).
- `public/icons.woff2` ne contient que les icônes utilisées. Pour en ajouter une, retélécharger le sous-ensemble
  avec la liste complète, triée par ordre alphabétique :
  `https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@24,500,1,0&icon_names=add,album,…`
  (le fichier woff2 est à l'adresse indiquée dans le CSS renvoyé).
