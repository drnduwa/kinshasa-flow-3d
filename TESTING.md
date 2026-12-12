# Tester Kinshasa Flow 3D

Une version de test, à ouvrir sur votre téléphone. Rien n'est fusionné dans `main`.

## Mettre la version de test en ligne avec Render (gratuit, sans facturation Google)

Render héberge gratuitement la version de test. Les itinéraires viennent du serveur public de démonstration OSRM,
prévu pour des essais légers. Rien n'est fusionné dans `main`.

1. Créez un compte gratuit sur https://render.com en choisissant « GitHub » pour vous connecter.
2. Dans Render : **New** puis **Blueprint**. Autorisez Render à lire le dépôt `drnduwa/kinshasa-flow-3d`.
3. Choisissez la branche **phase-1**. Render lit le fichier `render.yaml` et propose le service
   `kinshasa-flow-3d-test` (offre Free). Cliquez sur **Apply** / **Deploy Blueprint**.
4. Attendez la fin de la construction (environ 5 à 10 minutes), puis ouvrez l'adresse
   `https://kinshasa-flow-3d-test….onrender.com` affichée en haut de la page du service, sur votre téléphone.

Bon à savoir sur l'offre gratuite :
- Après 15 minutes sans visite, le service s'endort. La visite suivante le réveille en environ une minute.
- Les trajets enregistrés sont effacés à chaque redémarrage (c'est une version de test).
- Chaque nouveau changement poussé sur `phase-1` est remis en ligne automatiquement.

Pour supprimer la version de test : page du service dans Render, **Settings**, puis **Delete Web Service**.

## Autre possibilité : Google Cloud Run (demande une facturation Google ouverte)

1. Ouvrez Google Cloud Shell : https://shell.cloud.google.com
   avec le compte Google du projet où tourne le serveur d'itinéraires actuel.
2. Collez cette commande et appuyez sur Entrée :

   ```
   git clone -b phase-1 https://github.com/drnduwa/kinshasa-flow-3d && cd kinshasa-flow-3d && bash deploy/cloudrun.sh
   ```

3. Si Cloud Shell demande d'autoriser gcloud, acceptez.
4. À la fin, la commande affiche « Adresse de test : https://… ». Ouvrez cette adresse sur votre téléphone.

## Quoi tester

- **Démo** : choisissez une destination (ex. « Échangeur de Limete »), puis « Démo (sans rouler) ».
  La voiture roule seule depuis le rond-point Mandela. Un embouteillage d'exemple apparaît vers le milieu du trajet,
  avec une alerte et, si un autre chemin est plus rapide, un itinéraire bis.
- **Conduite réelle** : « Démarrer » utilise votre GPS. Acceptez ou refusez le partage de position.
- **Mode 2D** : le bouton « 2D » enlève la 3D pour les téléphones lents.
- **Voix** : le bouton haut-parleur active les annonces en français.

Le badge « Trafic de démonstration » rappelle que les couleurs sont des exemples, pas des mesures.

## Langue et mode

- **LN / FR** en haut à droite : tout le texte de l'écran est en lingala (par défaut) ou en français. Les annonces vocales restent en français (les téléphones n'ont pas de voix lingala).
  Le lingala est un premier jet à faire relire par quelqu'un de Kinshasa (fichier `src/web/i18n.ts`).
- **Motuka / Wewa / Na makolo** (voiture, moto, à pied) au-dessus de la recherche.
  - Moto : même itinéraire que la voiture, mais le temps suppose que la moto se faufile dans les bouchons (au moins 18 km/h dans un bouchon, 10 km/h quand c'est bloqué).
  - À pied : temps de marche ; le trafic reste affiché pour information. Pour un vrai itinéraire piéton, ajoutez dans Render > Environment
    `OSRM_FOOT_URL` = `https://routing.openstreetmap.de/routed-foot` (serveur public gratuit, pour des essais). Sans lui, l'app prend la route des voitures au pas.
- Avant le départ, les itinéraires sont proposés côte à côte avec leur temps et leurs bouchons.

## Réalisme (boutons à droite de la carte)

- **Jour·A / Nuit·A** : le jour et la nuit suivent le vrai soleil de Kinshasa (A = automatique). Appuyez pour forcer le jour ou la nuit.
- **Mituka / Autos** (éteint au départ) : des voitures roulent seulement sur les rues dont le trafic est connu, dans leur voie et dans le bon sens, plus nombreuses et plus lentes là où c'est rouge. Elles s'arrêtent derrière vous.
- **Bato / Gens** (allumé) : passants, vendeuses et étals avec parasols sur les trottoirs des grandes rues, plus nombreux près des marchés, des lieux connus et des carrefours.
- **Mbula / Pluie·A** : la pluie tombe quand il pleut vraiment à Kinshasa (météo gratuite Open-Meteo, sans compte ; gratuite pour un usage non commercial). Appuyez pour la forcer ou l'enlever.
- Les rez-de-chaussée des grandes rues sont peints comme des boutiques, avec une enseigne ; la nuit ils s'allument.
- Les voitures d'exemple (Mituka) sont des taxis jaunes à bande bleue, des minibus, des wewa et des voitures.
- Chaque grande rue est colorée selon son trafic (vert, orange, rouge, rouge foncé), avec la légende à gauche.
- Les bâtiments ont leur vraie hauteur (données Google Open Buildings 2023) et des façades de couleurs variées.
- **Sat.** apparaît seulement si `MAPTILER_KEY` est rempli dans Render (Environment). Compte gratuit sur maptiler.com, sans carte bancaire ; l'offre gratuite est réservée aux essais.
- **Google 3D** apparaît seulement si `GOOGLE_MAPS_KEY` est rempli. Il faut un projet Google Cloud avec la facturation ouverte et l'API « Map Tiles » activée. Les 1 000 premiers chargements par mois sont gratuits, ensuite 6 $ les 1 000.
  Si Google refuse, un message l'explique et la carte normale revient.

## Ce que ça coûte

Render : 0 €. L'offre Free donne 750 heures par mois ; un service endormi ne les consomme pas.
Le serveur public OSRM est gratuit pour des essais, mais ne doit pas servir à la vraie application.

Cloud Run (si un jour la facturation Google est rouverte) : allocation gratuite de 2 millions de requêtes par mois.
Pour le supprimer : `gcloud run services delete kinshasa-flow-3d-test --region us-central1`

## Street reports, street search and the forecast (batch of 12 December)

- **Report button** (Lakisa / Signaler): accident, police, roadworks, big pothole, flood, other. Two taps. While the car moves faster than 10 km/h it asks you to stop or to confirm you are a passenger. A report pins to your position while navigating, otherwise to the centre of the map. Reports expire on their own (accident 2 h, police 90 min, flood 6 h, roadworks 7 days, pothole 30 days) and others can tap "Still there" or "Gone". Only the kind, the place and the time are stored.
- **Street traffic** (Trafic ya balabala / Trafic d'une rue) on the start card: type an avenue's name and press Search. It needs the env var `GEOCODER_URL=https://nominatim.openstreetmap.org` on Render; without it the sheet says search is not switched on. Nominatim is free for light use only (one search a second, no search-as-you-type), which is how the app uses it.
- **Forecast** (Sikoyo / +10 min / +1 h, top left): an estimate from Kinshasa's usual rush hours by day of the week, the street's state now and open reports. It is not learned from drivers yet. Accuracy improves once trips are shared: the server then keeps, per street and per 15-minute slot of the week, the usual speed, and the forecast starts from that instead of the city-wide curve. That needs a few weeks of trips on a street before its forecast is worth trusting.
- **Inside view** (Na kati / Dedans): the camera sits at the driver's eyes (car 1.25 m, moto 1.45 m, walking 1.65 m), with no vehicle drawn. Tap again for the view from above.
