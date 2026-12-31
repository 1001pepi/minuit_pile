# Minuit pile

Musique à tour de rôle, jeux et décompte pour le réveillon. Tout tourne sur le PC ; les invités ouvrent une page web depuis leur téléphone, sur le même Wi-Fi, et entrent leur nom.

## Le soir même

```bash
npm install     # la première fois
npm start
```

1. Sur le PC : ouvrir **http://localhost:2027/ecran**, puis cliquer sur « Démarrer la soirée » (ce clic autorise le son).
2. Les invités scannent le QR code affiché, ou tapent l'adresse écrite dessous.
3. Pour piloter depuis ton téléphone : onglet Classement, « Je suis l'hôte », avec le code donné dans le terminal ou dans « Commandes » sur le grand écran.

Garder le PC branché, mise en veille désactivée.

| Commande | Effet |
| --- | --- |
| `npm run demo` | Répétition : minuit dans 90 secondes, sur le port 2028, sans toucher à la vraie soirée |
| `npm run reset` | Efface joueurs, scores et musique (serveur arrêté) |
| `npm test` | Tests des règles |

**QR code Wi-Fi (facultatif).** Copier `config.example.json` en `config.json` et y mettre le nom et le mot de passe du Wi-Fi. Un second QR code apparaît sur le grand écran.

**Un téléphone n'accède pas à la page ?** Il est sans doute en 4G/5G, ou sur un Wi-Fi « invité » qui isole les appareils. Si le PC a plusieurs réseaux : `PUBLIC_URL=http://192.168.x.x:2027 npm start`.

## Règles

**Musique.** Chacun a la main à son tour, sans limite de temps. Le morceau choisi est joué jusqu'à la fin, et la main passe seulement après. Chacun peut préparer jusqu'à 3 morceaux d'avance : ils entrent dans la file d'attente et partent tout seuls, un par tour, dans l'ordre de passage de la main. Pendant son morceau, la personne qui a la main peut en chercher un autre : « Jouer à la place » le remplace aussitôt, « Ajouter à ma file » le garde pour son prochain tour. Plusieurs personnes peuvent ajouter le même morceau. On peut passer son tour, mettre son morceau en pause ou l'arrêter pour rendre la main. Après une minute de silence, un ancien choix est rejoué en attendant, et coupé dès que la personne choisit. Une personne déconnectée depuis 10 minutes et sans morceau prêt est sautée ; l'hôte peut passer son tour avant. Morceaux de 10 minutes maximum dans la recherche.

**Masquer un invité.** Sur le téléphone de l'hôte, onglet Classement, « Masquer » retire quelqu'un de l'affichage, du classement, du tour de musique et des jeux, sans rien effacer. L'hôte seul le voit encore, et « Afficher » le fait revenir avec ses points. « Supprimer » l'efface pour de bon.

**Nom et photo.** En touchant son nom, en haut de son téléphone, chacun peut à tout moment changer de nom et remplacer son animal par une photo : prise dans le téléphone, ou à partir du lien d'une image. Les photos restent sur le PC, dans `data/`. Points, tour de musique et partie en cours sont conservés.

**Quiz.** En rejoignant, chaque joueur choisit 3 domaines parmi 18. On fixe le nombre de questions de la partie (10 à 40, 15 par défaut). Elles sont partagées équitablement entre les domaines distincts choisis. Si le compte ne tombe pas juste, les domaines choisis par le plus de joueurs ont une question de plus. S'il y a plus de domaines que de questions, les moins demandés n'en ont aucune. Chaque question dure 15 secondes et on peut changer de réponse jusqu'au bout ; la rapidité compte à partir de la réponse finale. Quand tout le monde a répondu, il reste 3 secondes au plus. La bonne réponse reste ensuite affichée 3 secondes, puis la question suivante arrive. Les points de la partie restent affichés sous les questions.

**Blind test.** L'extrait passe sur le PC, la vidéo reste cachée jusqu'à la réponse. En 4 choix, une bonne réponse vaut de 500 à 1 000 points selon la rapidité. En mode « À écrire », le titre et l'artiste comptent chacun pour moitié. Pour les génériques (films, séries, animés), il faut trouver l'œuvre. Le mélange pioche dans toutes les catégories. Il faut avoir cliqué sur « Démarrer la soirée » avant. La musique de la soirée reprend ensuite où elle en était.

**Dessiné, deviné.** Le jeu tire un mot au hasard et le montre au dessinateur, qui peut le changer une fois. Une bonne réponse vaut de 200 à 1 000 points selon la rapidité, plus 100 pour le premier. Le dessinateur gagne la moyenne des points des autres joueurs : plus on trouve vite et nombreux, plus il gagne. Les petites fautes d'orthographe sont acceptées.

**Petit bac.** Une lettre, cinq catégories. Le premier qui a tout rempli peut dire stop : il reste alors 10 secondes aux autres. Une réponse unique vaut 10 points, une réponse partagée 5. Une réponse contestée par la majorité ne vaut rien.

**Le Dictionnaire.** Un mot rare s'affiche, chacun invente sa définition, puis tout le monde vote. 1 point pour qui trouve la vraie, 1 point par personne piégée. On ne peut pas voter pour la sienne. Qui connaît déjà les mots peut lancer la partie depuis le grand écran, sans jouer.

**Chrono.** Dans tous les jeux, un anneau se vide avec le temps : jaune, puis rouge clignotant à la fin. L'anneau vert annonce la suite.

**Classement.** Chaque partie terminée rapporte 10, 7, 5, 3, 2, puis 1 point selon le rang. En équipe : 10, 4, 2 points par membre. Une partie arrêtée ne rapporte rien.

**Minuit.** La dernière minute occupe tous les écrans. Une partie en cours se fige et reprend 45 secondes après minuit.

| Jeu | Joueurs | Format |
| --- | --- | --- |
| Quiz | 2+ | Solo, 2 ou 3 équipes |
| Blind test | 2+ | Solo, 2 ou 3 équipes |
| Dessiné, deviné | 3+ | Solo, chacun dessine à son tour |
| Petit bac | 2+ | Solo |
| L'Imposteur | 4+ | Tous ensemble, à voix haute |
| Le Bluff | 3+ | Tous ensemble |
| Le Dictionnaire | 3+ | Tous ensemble |
| Au plus proche | 2+ | Solo |

## Technique

Node.js, Express et Socket.IO côté serveur ; Preact + htm côté navigateur, sans étape de compilation. L'état vit en mémoire et est copié dans `data/soiree.json` : après un redémarrage, joueurs, scores et musique reviennent, mais la partie en cours est perdue.

- `content/quiz/*.txt` : les questions du quiz, un fichier par domaine (au moins 200 chacun)
- `content/blindtest.txt` : les morceaux du blind test, `style | artiste | titre | identifiant YouTube | début en secondes`. Styles : Cameroun, Rétro, Afrique, Pop, Films, Animés, Monde. Mettre `-` comme artiste pour un générique, et le nom de l'œuvre comme titre
- `content/dessin.txt` : les mots à dessiner, séparés par des virgules
- `content/estimations.json` et `content/bluff.json` : questions d'Au plus proche et du Bluff, par thème (Cameroun, Afrique, Culture générale). Chaque partie pioche dans les trois
- `content/dico.txt` : les mots du Dictionnaire, `mot | nature | vraie définition`
- `content/imposteur.json` : les paires de mots de L'Imposteur

Ces fichiers se modifient à la main ; relancer le serveur ensuite. Dans le quiz :

```
? Question | bonne réponse | fausse | fausse | fausse
@ Quelle est la capitale {} ?
du Gabon = Libreville; du Tchad = N'Djamena; du Togo = Lomé; du Ghana = Accra
```

Avec un modèle `@`, les fausses réponses viennent des autres réponses du groupe (il en faut au moins quatre différentes). Une ligne mal écrite est signalée au démarrage, avec son numéro.
- `server/music.js` : tour de rôle
- `server/photo.js` : photos des invités et téléchargement d'une image par son lien
- `server/youtube.js` : recherche, sans clé d'API
- `server/engine.js` : salon, phases, chronos, points
- `server/games/` : un fichier par jeu. Pour en ajouter un : ce fichier, une ligne dans `index.js`, une vue dans `public/js/games.js`
- `public/js/phone.js` et `public/js/ecran.js` : les deux interfaces
