# MANGACOVER

Jeu social multijoueur (3 à 10 joueurs) — un *Undercover* façon manga. Les Civils
reçoivent tous le même personnage ; le(s) Undercover en reçoivent un proche mais
différent. Chacun donne un indice sans nommer son perso, puis on vote pour éliminer
un suspect. Les Civils gagnent en démasquant tous les imposteurs ; les Undercover
gagnent s'ils atteignent la parité.

**Aucune dépendance** (Node pur), serveur autoritaire : les rôles secrets ne quittent
jamais le serveur, donc pas de triche possible côté navigateur. Temps réel via SSE.

## Lancer en local

```bash
node server.js
# puis ouvre http://localhost:8080
```

Sur le même réseau, les autres joueurs ouvrent `http://IP_DE_TA_MACHINE:8080`.

## Déployer (le plus simple : Render / Railway / Fly)

1. Mets ce dossier dans un repo Git.
2. Crée un service web Node. Commande de démarrage : `node server.js`.
3. La plateforme fournit la variable `PORT` (gérée automatiquement) et une URL
   HTTPS publique. Partage cette URL.

> Render (offre gratuite) : *New → Web Service*, runtime **Node**, *Start command*
> `node server.js`. C'est tout.

## Déployer sur ton VPS

```bash
# Node 18+ requis
npm install -g pm2          # optionnel mais recommandé
PORT=8080 pm2 start server.js --name mangacover
pm2 save
```

Mets-le derrière Nginx ou Caddy pour le domaine + HTTPS. Exemple Caddy :

```
jeu.mondomaine.fr {
    reverse_proxy localhost:8080
}
```

Important pour le temps réel (SSE) derrière un proxy : ne pas bufferiser la réponse.
Le serveur envoie déjà l'en-tête `X-Accel-Buffering: no` ; avec Nginx, ajoute aussi
`proxy_buffering off;` sur la `location`.

## Notes

- État en mémoire : un redémarrage du serveur efface les parties en cours
  (sans incidence pour des parties courtes).
- Si l'hôte se déconnecte, le rôle d'hôte passe automatiquement à un joueur encore
  connecté.
- Salons inactifs (personne de connecté) nettoyés après 30 min.
