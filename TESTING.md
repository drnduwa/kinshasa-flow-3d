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

## Réalisme (boutons à droite de la carte)

- **Jour·A / Nuit·A** : le jour et la nuit suivent le vrai soleil de Kinshasa (A = automatique). Appuyez pour forcer le jour ou la nuit.
- **Autos** : des voitures d'exemple roulent dans les rues, plus nombreuses et plus lentes là où le trafic est lent. Ce sont des décors, pas des mesures.
- Les bâtiments ont leur vraie hauteur (données Google Open Buildings 2023) et des façades de couleurs variées.
- **Sat.** apparaît seulement si `MAPTILER_KEY` est rempli dans Render (Environment). Compte gratuit sur maptiler.com, sans carte bancaire ; l'offre gratuite est réservée aux essais.
- **Google 3D** apparaît seulement si `GOOGLE_MAPS_KEY` est rempli. Il faut un projet Google Cloud avec la facturation ouverte et l'API « Map Tiles » activée. Les 1 000 premiers chargements par mois sont gratuits, ensuite 6 $ les 1 000.
  Si Google refuse, un message l'explique et la carte normale revient.

## Ce que ça coûte

Render : 0 €. L'offre Free donne 750 heures par mois ; un service endormi ne les consomme pas.
Le serveur public OSRM est gratuit pour des essais, mais ne doit pas servir à la vraie application.

Cloud Run (si un jour la facturation Google est rouverte) : allocation gratuite de 2 millions de requêtes par mois.
Pour le supprimer : `gcloud run services delete kinshasa-flow-3d-test --region us-central1`
